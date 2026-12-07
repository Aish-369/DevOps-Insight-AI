import { assertEquals } from "@std/assert";
import { getWebhookReplayEligibility } from "../_shared/webhook-replay.ts";

const now = Date.parse("2026-12-06T13:00:00.000Z");
const eligible = {
  status: "failed",
  last_error: "DATABASE_WRITE_FAILED",
  attempts: 1,
  received_at: "2026-12-05T13:00:00.000Z",
  installation_id: 9001,
  dead: false,
};

Deno.test("failed delivery with a mapped installation is replayable", () => {
  assertEquals(getWebhookReplayEligibility(eligible, now), { ok: true });
});

Deno.test(
  "unmatched installation delivery becomes replayable after mapping exists",
  () => {
    assertEquals(
      getWebhookReplayEligibility(
        {
          ...eligible,
          status: "unmatched",
          last_error: "INSTALLATION_NOT_MAPPED",
        },
        now,
      ),
      { ok: true },
    );
  },
);

Deno.test("permanent unmatched delivery is not replayable", () => {
  assertEquals(
    getWebhookReplayEligibility(
      {
        ...eligible,
        status: "unmatched",
        last_error: "INVALID_SIGNATURE",
      },
      now,
    ),
    { ok: false, code: "DELIVERY_NOT_RETRYABLE" },
  );
});

Deno.test("processed and dead-lettered deliveries cannot be replayed", () => {
  assertEquals(
    getWebhookReplayEligibility(
      { ...eligible, status: "processed" },
      now,
    ),
    { ok: false, code: "DELIVERY_ALREADY_PROCESSED" },
  );
  assertEquals(
    getWebhookReplayEligibility({ ...eligible, dead: true }, now),
    { ok: false, code: "DELIVERY_DEAD_LETTERED" },
  );
});

Deno.test(
  "delivery outside GitHub's three-day redelivery window is rejected",
  () => {
    assertEquals(
      getWebhookReplayEligibility(
        {
          ...eligible,
          received_at: "2026-12-02T12:59:59.000Z",
        },
        now,
      ),
      { ok: false, code: "DELIVERY_EXPIRED" },
    );
  },
);

Deno.test("delivery attempt limit is enforced", () => {
  assertEquals(
    getWebhookReplayEligibility({ ...eligible, attempts: 8 }, now),
    { ok: false, code: "MAX_ATTEMPTS_REACHED" },
  );
});

Deno.test("missing installation mapping is rejected", () => {
  assertEquals(
    getWebhookReplayEligibility(
      { ...eligible, installation_id: null },
      now,
    ),
    { ok: false, code: "INSTALLATION_NOT_MAPPED" },
  );
});

Deno.test("invalid or future delivery timestamps are rejected", () => {
  assertEquals(
    getWebhookReplayEligibility(
      { ...eligible, received_at: "not-a-date" },
      now,
    ),
    { ok: false, code: "DELIVERY_EXPIRED" },
  );
  assertEquals(
    getWebhookReplayEligibility(
      {
        ...eligible,
        received_at: "2026-12-06T14:00:00.000Z",
      },
      now,
    ),
    { ok: false, code: "DELIVERY_EXPIRED" },
  );
});
