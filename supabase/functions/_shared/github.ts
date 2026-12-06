function encodeDerLength(length: number): Uint8Array {
  if (length < 0x80) return new Uint8Array([length]);
  const octets: number[] = [];
  let remaining = length;
  while (remaining > 0) {
    octets.unshift(remaining & 0xff);
    remaining >>>= 8;
  }
  return new Uint8Array([0x80 | octets.length, ...octets]);
}

function wrapDer(tag: number, value: Uint8Array): Uint8Array {
  const length = encodeDerLength(value.length);
  const result = new Uint8Array(1 + length.length + value.length);
  result[0] = tag;
  result.set(length, 1);
  result.set(value, 1 + length.length);
  return result;
}

function concatBytes(...values: Uint8Array[]): Uint8Array {
  const length = values.reduce((total, value) => total + value.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const value of values) {
    result.set(value, offset);
    offset += value.length;
  }
  return result;
}

function bytesToPem(label: string, bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const base64 = btoa(binary);
  const lines = base64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${
    lines.join("\n")
  }\n-----END ${label}-----`;
}

/**
 * GitHub App downloads use PKCS#1 PEM ("RSA PRIVATE KEY") by default.
 * jose.importPKCS8 expects PKCS#8 ("PRIVATE KEY"), so wrap the RSA key in
 * a PKCS#8 PrivateKeyInfo structure without changing key material.
 */
export function normalizeGithubPrivateKeyPem(pem: string): string {
  const normalized = pem.replaceAll("\\n", "\n").trim();
  if (/^-----BEGIN PRIVATE KEY-----/.test(normalized)) return normalized;

  const match = normalized.match(
    /^-----BEGIN RSA PRIVATE KEY-----\s*([A-Za-z0-9+/=\s]+)\s*-----END RSA PRIVATE KEY-----$/,
  );
  if (!match) {
    throw new Error(
      "GitHub App private key must be a PKCS#1 RSA or PKCS#8 PEM key.",
    );
  }

  const base64 = match[1].replace(/\s+/g, "");
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    throw new Error("GitHub App private key PEM is not valid base64.");
  }
  const pkcs1 = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (pkcs1.length < 64) {
    throw new Error("GitHub App private key is incomplete.");
  }

  // AlgorithmIdentifier for rsaEncryption (1.2.840.113549.1.1.1) + NULL.
  const algorithmIdentifier = new Uint8Array([
    0x30,
    0x0d,
    0x06,
    0x09,
    0x2a,
    0x86,
    0x48,
    0x86,
    0xf7,
    0x0d,
    0x01,
    0x01,
    0x01,
    0x05,
    0x00,
  ]);
  const version = new Uint8Array([0x02, 0x01, 0x00]);
  const privateKeyInfo = wrapDer(
    0x30,
    concatBytes(version, algorithmIdentifier, wrapDer(0x04, pkcs1)),
  );
  return bytesToPem("PRIVATE KEY", privateKeyInfo);
}

import { importPKCS8, SignJWT } from "jose";
import { fetchWithRetry, fetchWithTimeout, HttpError } from "./http.ts";

const API_BASE = "https://api.github.com";
const API_VERSION = "2022-11-28";

/** Return the upstream wait window for GitHub primary/secondary rate limits. */
export function getGithubRateLimitRetryAfterSeconds(
  response: Response,
): number | null {
  const isRateLimited = response.status === 429 ||
    (response.status === 403 &&
      (response.headers.has("retry-after") ||
        response.headers.get("x-ratelimit-remaining") === "0"));
  if (!isRateLimited) return null;

  const retryAfter = response.headers.get("retry-after");
  if (retryAfter !== null) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.max(1, Math.ceil(seconds));
    const retryDate = Date.parse(retryAfter);
    if (Number.isFinite(retryDate)) {
      return Math.max(1, Math.ceil((retryDate - Date.now()) / 1_000));
    }
  }

  const resetHeader = response.headers.get("x-ratelimit-reset");
  const resetEpoch = resetHeader === null ? Number.NaN : Number(resetHeader);
  if (
    response.status === 403 &&
    response.headers.get("x-ratelimit-remaining") === "0" &&
    Number.isFinite(resetEpoch) &&
    resetEpoch > 0
  ) {
    return Math.max(1, Math.ceil(resetEpoch - Date.now() / 1_000));
  }
  return null;
}

function requiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) {
    throw new HttpError(
      503,
      "GITHUB_APP_NOT_CONFIGURED",
      "GitHub App integration is not configured.",
    );
  }
  return value;
}

export async function createGithubAppJwt(): Promise<string> {
  const appId = requiredEnv("GITHUB_APP_ID");
  const privateKeyPem = normalizeGithubPrivateKeyPem(
    requiredEnv("GITHUB_APP_PRIVATE_KEY"),
  );
  const privateKey = await importPKCS8(privateKeyPem, "RS256");
  const issuedAt = Math.floor(Date.now() / 1000) - 60;

  return await new SignJWT({})
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(appId)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + 9 * 60)
    .sign(privateKey);
}

export async function githubAppRequest<T>(
  path: string,
  method = "GET",
  body?: Record<string, unknown>,
): Promise<T> {
  const appJwt = await createGithubAppJwt();
  const requestInit: RequestInit = {
    method,
    headers: {
      authorization: "Bearer " + appJwt,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      "x-github-api-version": API_VERSION,
    },
    body: body ? JSON.stringify(body) : undefined,
  };
  const response = method.toUpperCase() === "GET"
    ? await fetchWithRetry(API_BASE + path, requestInit, {
      timeoutMs: 15_000,
      maxRetries: 2,
    })
    : await fetchWithTimeout(API_BASE + path, requestInit, 15_000);

  if (!response.ok) {
    const retryAfterSeconds = getGithubRateLimitRetryAfterSeconds(response);
    if (retryAfterSeconds !== null) {
      console.warn("GitHub App API rate limit reached", {
        path,
        retryAfterSeconds,
      });
      throw new HttpError(
        503,
        "GITHUB_RATE_LIMITED",
        `GitHub API rate limit reached. Retry in approximately ${retryAfterSeconds} seconds.`,
        retryAfterSeconds,
      );
    }
    console.error("GitHub App API request failed", {
      path,
      status: response.status,
    });
    throw new HttpError(
      502,
      "GITHUB_APP_API_FAILED",
      "GitHub could not verify the installation.",
    );
  }

  return await response.json() as T;
}

export async function createInstallationToken(
  installationId: number,
): Promise<string> {
  const result = await githubAppRequest<{ token?: string }>(
    "/app/installations/" + installationId + "/access_tokens",
    "POST",
    {},
  );
  if (!result.token) {
    throw new HttpError(
      502,
      "GITHUB_TOKEN_MISSING",
      "GitHub did not issue an installation token.",
    );
  }
  return result.token;
}

export async function githubInstallationRequest<T>(
  installationToken: string,
  path: string,
): Promise<{ data: T; nextPage: boolean }> {
  const response = await fetchWithRetry(API_BASE + path, {
    headers: {
      authorization: "Bearer " + installationToken,
      accept: "application/vnd.github+json",
      "x-github-api-version": API_VERSION,
    },
  }, {
    timeoutMs: 15_000,
    maxRetries: 2,
  });

  if (!response.ok) {
    const retryAfterSeconds = getGithubRateLimitRetryAfterSeconds(response);
    if (retryAfterSeconds !== null) {
      console.warn("GitHub installation API rate limit reached", {
        path,
        retryAfterSeconds,
      });
      throw new HttpError(
        503,
        "GITHUB_RATE_LIMITED",
        `GitHub API rate limit reached. Retry in approximately ${retryAfterSeconds} seconds.`,
        retryAfterSeconds,
      );
    }
    console.error("GitHub installation API request failed", {
      path,
      status: response.status,
    });
    throw new HttpError(
      502,
      "GITHUB_INSTALLATION_API_FAILED",
      "GitHub repository data could not be loaded.",
    );
  }

  const linkHeader = response.headers.get("link") ?? "";
  return {
    data: await response.json() as T,
    nextPage: /rel="next"/i.test(linkHeader),
  };
}

type GithubAppWebhookDelivery = {
  id: number;
  guid: string;
  delivered_at: string | null;
  status: string;
  status_code: number | null;
};

function nextGithubPageUrl(linkHeader: string): string | null {
  const nextLink = linkHeader.split(",").find((part) =>
    /rel="next"/i.test(part)
  );
  const match = nextLink?.match(/<([^>]+)>/);
  return match?.[1] ?? null;
}

/**
 * Locate all recent attempts for one GitHub delivery GUID. GitHub lists
 * deliveries newest-first; scan until the original delivery timestamp is
 * crossed so a later successful redelivery cannot be missed.
 */
export async function findGithubAppWebhookDeliveryId(
  deliveryGuid: string,
  receivedAt: string,
): Promise<number> {
  const receivedAtMs = Date.parse(receivedAt);
  if (!Number.isFinite(receivedAtMs)) {
    throw new HttpError(
      400,
      "WEBHOOK_RECEIVED_AT_INVALID",
      "Webhook timestamp is invalid.",
    );
  }

  const appJwt = await createGithubAppJwt();
  const headers = {
    authorization: "Bearer " + appJwt,
    accept: "application/vnd.github+json",
    "x-github-api-version": API_VERSION,
  };
  const cutoff = receivedAtMs - 5 * 60 * 1000;
  const matches: GithubAppWebhookDelivery[] = [];
  let nextUrl: string | null = API_BASE + "/app/hook/deliveries?per_page=100";
  let reachedTimeBoundary = false;

  for (let page = 0; page < 100 && nextUrl; page += 1) {
    const response = await fetchWithRetry(nextUrl, { headers }, {
      timeoutMs: 15_000,
      maxRetries: 2,
    });

    if (!response.ok) {
      const retryAfterSeconds = getGithubRateLimitRetryAfterSeconds(response);
      if (retryAfterSeconds !== null) {
        throw new HttpError(
          503,
          "GITHUB_RATE_LIMITED",
          `GitHub API rate limit reached. Retry in approximately ${retryAfterSeconds} seconds.`,
          retryAfterSeconds,
        );
      }
      console.error("GitHub webhook delivery lookup failed", {
        status: response.status,
        page: page + 1,
      });
      throw new HttpError(
        502,
        "GITHUB_DELIVERY_LOOKUP_FAILED",
        "GitHub webhook delivery history could not be loaded.",
      );
    }

    const pageData = await response.json() as unknown;
    if (!Array.isArray(pageData)) {
      throw new HttpError(
        502,
        "GITHUB_DELIVERY_RESPONSE_INVALID",
        "GitHub returned an invalid webhook delivery list.",
      );
    }

    const deliveries = pageData as GithubAppWebhookDelivery[];
    for (const delivery of deliveries) {
      if (delivery.guid.toLowerCase() === deliveryGuid.toLowerCase()) {
        matches.push(delivery);
      }
    }

    const oldestDelivery = deliveries[deliveries.length - 1];
    if (oldestDelivery?.delivered_at) {
      const oldestTimestamp = Date.parse(oldestDelivery.delivered_at);
      if (Number.isFinite(oldestTimestamp) && oldestTimestamp < cutoff) {
        reachedTimeBoundary = true;
        break;
      }
    }

    nextUrl = nextGithubPageUrl(response.headers.get("link") ?? "");
    if (!nextUrl) reachedTimeBoundary = true;
  }

  if (!reachedTimeBoundary) {
    throw new HttpError(
      503,
      "GITHUB_DELIVERY_LOOKUP_LIMIT",
      "GitHub delivery history is too large to search safely in one request.",
    );
  }

  if (matches.length === 0) {
    throw new HttpError(
      404,
      "GITHUB_DELIVERY_NOT_FOUND",
      "The delivery was not found in GitHub's recent delivery history.",
    );
  }

  if (
    matches.some((delivery) =>
      String(delivery.status ?? "").toLowerCase() === "ok" ||
      (Number(delivery.status_code) >= 200 &&
        Number(delivery.status_code) < 300)
    )
  ) {
    throw new HttpError(
      409,
      "GITHUB_DELIVERY_ALREADY_SUCCEEDED",
      "GitHub already recorded a successful delivery attempt; replay was not requested.",
    );
  }

  matches.sort((left, right) => {
    const leftTimestamp = left.delivered_at ? Date.parse(left.delivered_at) : 0;
    const rightTimestamp = right.delivered_at
      ? Date.parse(right.delivered_at)
      : 0;
    return rightTimestamp - leftTimestamp;
  });
  const latestMatch = matches[0];
  if (!latestMatch) {
    throw new HttpError(
      404,
      "GITHUB_DELIVERY_NOT_FOUND",
      "The delivery was not found in GitHub's recent delivery history.",
    );
  }
  return latestMatch.id;
}

/**
 * Request one GitHub redelivery. This POST is deliberately not retried:
 * repeating it after a network timeout could create duplicate redelivery jobs.
 */
export async function redeliverGithubAppWebhookDelivery(
  githubDeliveryId: number,
): Promise<void> {
  if (!Number.isSafeInteger(githubDeliveryId) || githubDeliveryId <= 0) {
    throw new HttpError(
      400,
      "GITHUB_DELIVERY_ID_INVALID",
      "GitHub delivery ID is invalid.",
    );
  }

  const appJwt = await createGithubAppJwt();
  const response = await fetchWithTimeout(
    API_BASE + "/app/hook/deliveries/" + githubDeliveryId + "/attempts",
    {
      method: "POST",
      headers: {
        authorization: "Bearer " + appJwt,
        accept: "application/vnd.github+json",
        "x-github-api-version": API_VERSION,
      },
    },
    15_000,
  );

  if (response.status !== 202) {
    const retryAfterSeconds = getGithubRateLimitRetryAfterSeconds(response);
    if (retryAfterSeconds !== null) {
      throw new HttpError(
        503,
        "GITHUB_RATE_LIMITED",
        `GitHub API rate limit reached. Retry in approximately ${retryAfterSeconds} seconds.`,
        retryAfterSeconds,
      );
    }
    console.error("GitHub webhook redelivery request failed", {
      status: response.status,
      githubDeliveryId,
    });
    throw new HttpError(
      502,
      "GITHUB_REDELIVERY_REQUEST_FAILED",
      "GitHub did not accept the webhook redelivery request.",
    );
  }
}
