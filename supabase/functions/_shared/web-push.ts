import type { SupabaseClient } from "@supabase/supabase-js";

const encoder = new TextEncoder();

type Bytes = Uint8Array<ArrayBufferLike>;

function toArrayBuffer(value: Bytes): ArrayBuffer {
  const copy = new Uint8Array(new ArrayBuffer(value.byteLength));
  copy.set(value);
  return copy.buffer;
}
const MAX_PAYLOAD_BYTES = 3_000;
const TTL_SECONDS = 60 * 60 * 12;

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function encodeBase64Url(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(
    /=+$/g,
    "",
  );
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(
    parts.reduce((total, part) => total + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

async function hmac(keyBytes: Bytes, data: Bytes): Promise<Bytes> {
  const key = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(keyBytes),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", key, toArrayBuffer(data)),
  );
}

async function hkdfExpand(
  prk: Bytes,
  info: Bytes,
  length: number,
): Promise<Bytes> {
  const output: Uint8Array[] = [];
  let previous: Bytes = new Uint8Array();
  let produced = 0;
  for (let counter = 1; produced < length; counter += 1) {
    previous = await hmac(
      prk,
      concatBytes(previous, info, new Uint8Array([counter])),
    );
    output.push(previous);
    produced += previous.length;
  }
  return concatBytes(...output).slice(0, length);
}

export async function encryptPayload(
  subscription: { p256dh: string; auth: string },
  payload: Uint8Array,
): Promise<Uint8Array> {
  const clientPublicBytes = decodeBase64Url(subscription.p256dh);
  const authSecret = decodeBase64Url(subscription.auth);
  if (clientPublicBytes.length !== 65 || authSecret.length !== 16) {
    throw new Error("Invalid Web Push subscription key material.");
  }

  const clientPublicKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(clientPublicBytes),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const serverKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: clientPublicKey },
      serverKeys.privateKey,
      256,
    ),
  );
  const serverPublicBytes = new Uint8Array(
    await crypto.subtle.exportKey("raw", serverKeys.publicKey),
  );

  const authPrk = await hmac(authSecret, sharedSecret);
  const keyInfo = concatBytes(
    encoder.encode("WebPush: info\0"),
    clientPublicBytes,
    serverPublicBytes,
  );
  const inputKeyMaterial = await hkdfExpand(authPrk, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const contentPrk = await hmac(salt, inputKeyMaterial);
  const cek = await hkdfExpand(
    contentPrk,
    encoder.encode("Content-Encoding: aes128gcm\0"),
    16,
  );
  const nonce = await hkdfExpand(
    contentPrk,
    encoder.encode("Content-Encoding: nonce\0"),
    12,
  );

  // RFC 8291 final-record delimiter (0x02) follows the application payload.
  const plaintext = concatBytes(payload, new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(cek),
    "AES-GCM",
    false,
    ["encrypt"],
  );
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(nonce), tagLength: 128 },
      aesKey,
      toArrayBuffer(plaintext),
    ),
  );

  const recordSize = new Uint8Array([0, 0, 16, 0]); // 4096-byte record
  const keyLength = new Uint8Array([serverPublicBytes.length]);
  return concatBytes(
    salt,
    recordSize,
    keyLength,
    serverPublicBytes,
    ciphertext,
  );
}

export async function createVapidAuthorization(
  endpoint: URL,
): Promise<{ authorization: string; publicKey: string }> {
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY")?.trim() ?? "";
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY")?.trim() ?? "";
  const subject = Deno.env.get("VAPID_SUBJECT")?.trim() ?? "";
  if (!publicKey || !privateKey || !subject) {
    throw new Error("VAPID configuration is incomplete.");
  }

  const publicBytes = decodeBase64Url(publicKey);
  const privateBytes = decodeBase64Url(privateKey);
  if (publicBytes.length !== 65 || privateBytes.length !== 32) {
    throw new Error("VAPID key material has an invalid length.");
  }
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: encodeBase64Url(publicBytes.slice(1, 33)),
      y: encodeBase64Url(publicBytes.slice(33, 65)),
      d: encodeBase64Url(privateBytes),
      ext: true,
      key_ops: ["sign"],
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const encodePart = (value: unknown) =>
    encodeBase64Url(encoder.encode(JSON.stringify(value)));
  const header = encodePart({ typ: "JWT", alg: "ES256" });
  const claims = encodePart({
    aud: endpoint.origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
    sub: subject,
  });
  const unsigned = header + "." + claims;
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      toArrayBuffer(encoder.encode(unsigned)),
    ),
  );
  const token = unsigned + "." + encodeBase64Url(signature);
  return {
    authorization: "vapid t=" + token + ", k=" + publicKey,
    publicKey,
  };
}

/**
 * Best-effort background delivery for a team alert. Email delivery remains the
 * primary channel; push failures never change or retry the email delivery state.
 */
export async function sendTeamPushNotifications(
  admin: SupabaseClient,
  teamId: string,
  payload: { title: string; body: string; url?: string; tag: string },
): Promise<{ attempted: number; delivered: number; removed: number }> {
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY")?.trim() ?? "";
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY")?.trim() ?? "";
  const subject = Deno.env.get("VAPID_SUBJECT")?.trim() ?? "";
  if (!publicKey || !privateKey || !subject) {
    return { attempted: 0, delivered: 0, removed: 0 };
  }

  const payloadBytes = encoder.encode(JSON.stringify(payload));
  if (payloadBytes.length > MAX_PAYLOAD_BYTES) {
    throw new Error("Web Push payload exceeds the safe size limit.");
  }

  const { data: subscriptions, error } = await admin
    .from("web_push_subscriptions")
    .select("id,endpoint,p256dh,auth")
    .eq("team_id", teamId)
    .limit(500);
  if (error) throw new Error("Web Push subscriptions could not be loaded.");

  let delivered = 0;
  let removed = 0;
  for (const subscription of subscriptions ?? []) {
    try {
      const endpoint = new URL(subscription.endpoint);
      const pushHost = endpoint.hostname.toLowerCase();
      const supportedPushHost = pushHost === "fcm.googleapis.com" ||
        pushHost === "updates.push.services.mozilla.com" ||
        pushHost.endsWith(".notify.windows.com") ||
        pushHost === "notify.windows.com" ||
        pushHost === "web.push.apple.com";
      if (endpoint.protocol !== "https:" || !supportedPushHost) {
        throw new Error("Unsupported Web Push endpoint.");
      }
      const vapid = await createVapidAuthorization(endpoint);
      const encrypted = await encryptPayload(subscription, payloadBytes);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8_000);
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: vapid.authorization,
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            TTL: String(TTL_SECONDS),
            Urgency: "normal",
          },
          body: new Blob([toArrayBuffer(encrypted)]),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (response.status === 404 || response.status === 410) {
        const { error: deleteError } = await admin
          .from("web_push_subscriptions")
          .delete()
          .eq("id", subscription.id)
          .eq("team_id", teamId);
        if (!deleteError) removed += 1;
      } else if (response.ok) {
        delivered += 1;
      } else {
        console.warn("Web Push provider rejected a delivery", {
          status: response.status,
          subscription_id: subscription.id,
        });
      }
    } catch (pushError) {
      console.warn("Web Push delivery failed", {
        subscription_id: subscription.id,
        error_name: pushError instanceof Error
          ? pushError.name
          : "UnknownError",
      });
    }
  }

  return { attempted: (subscriptions ?? []).length, delivered, removed };
}
