import { assertEquals } from "@std/assert";
import { persistAlertDelivery } from "../_shared/alert-delivery.ts";

Deno.test("alert delivery is sent only after the queue row is persisted", async () => {
  let unknownWrites = 0;
  const outcome = await persistAlertDelivery(
    () => Promise.resolve({ data: { id: "alert-1" }, error: null }),
    () => {
      unknownWrites += 1;
      return Promise.resolve({ error: null });
    },
  );

  assertEquals(outcome, "sent");
  assertEquals(unknownWrites, 0);
});

Deno.test("zero-row alert persistence becomes delivery_unknown, never sent", async () => {
  let unknownWrites = 0;
  const outcome = await persistAlertDelivery(
    () => Promise.resolve({ data: null, error: null }),
    () => {
      unknownWrites += 1;
      return Promise.resolve({ error: null });
    },
  );

  assertEquals(outcome, "delivery_unknown");
  assertEquals(unknownWrites, 1);
});

Deno.test("alert persistence errors also trigger unknown-outcome reconciliation", async () => {
  let unknownWrites = 0;
  const outcome = await persistAlertDelivery(
    () => Promise.resolve({ data: null, error: { code: "08006" } }),
    () => {
      unknownWrites += 1;
      return Promise.resolve({ error: null });
    },
  );

  assertEquals(outcome, "delivery_unknown");
  assertEquals(unknownWrites, 1);
});

Deno.test("thrown alert persistence is reconciled as delivery_unknown", async () => {
  let unknownWrites = 0;
  const outcome = await persistAlertDelivery(
    () => Promise.reject(new Error("database transport failed")),
    () => {
      unknownWrites += 1;
      return Promise.resolve({ error: null });
    },
  );

  assertEquals(outcome, "delivery_unknown");
  assertEquals(unknownWrites, 1);
});

Deno.test("failure to persist unknown outcome is reported without claiming sent", async () => {
  let logged = false;
  const outcome = await persistAlertDelivery(
    () => Promise.resolve({ data: null, error: null }),
    () => Promise.reject(new Error("database unavailable")),
    () => {
      logged = true;
    },
  );

  assertEquals(outcome, "delivery_unknown");
  assertEquals(logged, true);
});
