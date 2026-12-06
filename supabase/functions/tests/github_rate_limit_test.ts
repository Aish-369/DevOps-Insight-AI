import { assert, assertEquals } from "@std/assert";
import { getGithubRateLimitRetryAfterSeconds } from "../_shared/github.ts";
import { fetchWithRetry } from "../_shared/http.ts";

Deno.test("primary GitHub rate limit uses x-ratelimit-reset", () => {
  const resetAt = Math.ceil(Date.now() / 1_000) + 60;
  const response = new Response("{}", {
    status: 403,
    headers: {
      "x-ratelimit-remaining": "0",
      "x-ratelimit-reset": String(resetAt),
    },
  });

  const retryAfter = getGithubRateLimitRetryAfterSeconds(response);
  assert(retryAfter !== null && retryAfter >= 59 && retryAfter <= 60);
});

Deno.test("secondary GitHub rate limit honors Retry-After seconds", () => {
  const response = new Response("{}", {
    status: 403,
    headers: { "retry-after": "30", "x-ratelimit-remaining": "4999" },
  });
  assertEquals(getGithubRateLimitRetryAfterSeconds(response), 30);
});

Deno.test("GitHub rate limit accepts HTTP-date Retry-After", () => {
  const retryDate = new Date(Date.now() + 60_000).toUTCString();
  const response = new Response("{}", {
    status: 429,
    headers: { "retry-after": retryDate },
  });
  const retryAfter = getGithubRateLimitRetryAfterSeconds(response);
  assert(retryAfter !== null && retryAfter >= 59 && retryAfter <= 60);
});

Deno.test("ordinary GitHub 403 is not misclassified as a rate limit", () => {
  const response = new Response("{}", {
    status: 403,
    headers: { "x-ratelimit-remaining": "4999" },
  });
  assertEquals(getGithubRateLimitRetryAfterSeconds(response), null);
});

Deno.test("primary rate limit does not burn retries before reset window", async () => {
  const resetAt = Math.ceil(Date.now() / 1_000) + 60;
  let calls = 0;
  const response = await fetchWithRetry(
    "https://api.github.com/repos/example/project",
    {},
    { maxRetries: 2 },
    () => {
      calls += 1;
      return Promise.resolve(
        new Response("{}", {
          status: 403,
          headers: {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(resetAt),
          },
        }),
      );
    },
  );

  assertEquals(response.status, 403);
  assertEquals(calls, 1);
});
