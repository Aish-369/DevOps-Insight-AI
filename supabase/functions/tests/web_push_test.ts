import { assertEquals } from "@std/assert";
import {
  createVapidAuthorization,
  encryptPayload,
} from "../_shared/web-push.ts";

const encoder = new TextEncoder();

function toArrayBuffer(value: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(new ArrayBuffer(value.byteLength));
  copy.set(value);
  return copy.buffer;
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

function encodeBase64Url(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(
    /=+$/g,
    "",
  );
}

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function hmac(
  keyBytes: Uint8Array,
  data: Uint8Array,
): Promise<Uint8Array> {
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
  prk: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let previous: Uint8Array<ArrayBufferLike> = new Uint8Array();
  let size = 0;
  for (let counter = 1; size < length; counter += 1) {
    previous = await hmac(
      prk,
      concatBytes(previous, info, new Uint8Array([counter])),
    );
    chunks.push(previous);
    size += previous.length;
  }
  return concatBytes(...chunks).slice(0, length);
}

Deno.test("Web Push RFC 8291 payload encryption decrypts to the original message", async () => {
  const clientKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const clientPublicBytes = new Uint8Array(
    await crypto.subtle.exportKey("raw", clientKeys.publicKey),
  );
  const authSecret = crypto.getRandomValues(new Uint8Array(16));
  const message = {
    title: "Workflow failed",
    body: "Build #42 needs attention",
  };
  const payload = encoder.encode(JSON.stringify(message));

  const encrypted = await encryptPayload(
    {
      p256dh: encodeBase64Url(clientPublicBytes),
      auth: encodeBase64Url(authSecret),
    },
    payload,
  );

  assertEquals(Array.from(encrypted.slice(16, 20)), [0, 0, 16, 0]);
  const salt = encrypted.slice(0, 16);
  const serverKeyLength = encrypted[20];
  assertEquals(serverKeyLength, 65);
  const serverPublicBytes = encrypted.slice(21, 21 + serverKeyLength);
  const ciphertext = encrypted.slice(21 + serverKeyLength);
  const serverPublicKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(serverPublicBytes),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: serverPublicKey },
      clientKeys.privateKey,
      256,
    ),
  );
  const authPrk = await hmac(authSecret, sharedSecret);
  const inputKeyMaterial = await hkdfExpand(
    authPrk,
    concatBytes(
      encoder.encode("WebPush: info\0"),
      clientPublicBytes,
      serverPublicBytes,
    ),
    32,
  );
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
  const aesKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(cek),
    "AES-GCM",
    false,
    ["decrypt"],
  );
  const decrypted = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(nonce), tagLength: 128 },
      aesKey,
      toArrayBuffer(ciphertext),
    ),
  );
  assertEquals(decrypted[decrypted.length - 1], 2);
  assertEquals(
    new TextDecoder().decode(decrypted.slice(0, -1)),
    JSON.stringify(message),
  );
});

Deno.test("VAPID authorization creates a verifiable ES256 token for the push origin", async () => {
  const keys = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const privateJwk = await crypto.subtle.exportKey("jwk", keys.privateKey);
  const publicBytes = new Uint8Array(
    await crypto.subtle.exportKey("raw", keys.publicKey),
  );
  const previousPublic = Deno.env.get("VAPID_PUBLIC_KEY");
  const previousPrivate = Deno.env.get("VAPID_PRIVATE_KEY");
  const previousSubject = Deno.env.get("VAPID_SUBJECT");
  Deno.env.set("VAPID_PUBLIC_KEY", encodeBase64Url(publicBytes));
  Deno.env.set("VAPID_PRIVATE_KEY", privateJwk.d ?? "");
  Deno.env.set("VAPID_SUBJECT", "mailto:security@example.com");

  try {
    const endpoint = new URL("https://fcm.googleapis.com/fcm/send/test");
    const result = await createVapidAuthorization(endpoint);
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(result.authorization);
    if (!match) throw new Error("VAPID Authorization header is malformed.");

    const [header, claims, signature] = match[1].split(".");
    const tokenClaims = JSON.parse(
      new TextDecoder().decode(decodeBase64Url(claims)),
    ) as Record<string, unknown>;
    assertEquals(tokenClaims.aud, endpoint.origin);
    assertEquals(tokenClaims.sub, "mailto:security@example.com");

    const verifyKey = await crypto.subtle.importKey(
      "jwk",
      {
        kty: "EC",
        crv: "P-256",
        x: privateJwk.x,
        y: privateJwk.y,
        ext: true,
      },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      verifyKey,
      toArrayBuffer(decodeBase64Url(signature)),
      toArrayBuffer(encoder.encode(header + "." + claims)),
    );
    assertEquals(valid, true);
    assertEquals(match[2], result.publicKey);
  } finally {
    if (previousPublic === undefined) Deno.env.delete("VAPID_PUBLIC_KEY");
    else Deno.env.set("VAPID_PUBLIC_KEY", previousPublic);
    if (previousPrivate === undefined) Deno.env.delete("VAPID_PRIVATE_KEY");
    else Deno.env.set("VAPID_PRIVATE_KEY", previousPrivate);
    if (previousSubject === undefined) Deno.env.delete("VAPID_SUBJECT");
    else Deno.env.set("VAPID_SUBJECT", previousSubject);
  }
});
