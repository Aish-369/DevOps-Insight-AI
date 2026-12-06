import { assertEquals, assertRejects } from "@std/assert";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "../_shared/http.ts";
import { updateWebhookEvent } from "../github-webhook/handler.ts";

type Result = {
  data: { delivery_id: string } | null;
  error: { code: string } | null;
};

function fakeAdmin(result: Result): SupabaseClient {
  const query = {
    update(values: Record<string, unknown>) {
      assertEquals(values.status, "processed");
      return query;
    },
    eq(column: string, value: string) {
      assertEquals(column, "delivery_id");
      assertEquals(value, "delivery-1");
      return query;
    },
    select(columns: string) {
      assertEquals(columns, "delivery_id");
      return query;
    },
    maybeSingle() {
      return Promise.resolve(result);
    },
  };
  return {
    from(table: string) {
      assertEquals(table, "webhook_events");
      return query;
    },
  } as unknown as SupabaseClient;
}

Deno.test("webhook status persistence succeeds only when the row is updated", async () => {
  await updateWebhookEvent(
    fakeAdmin({ data: { delivery_id: "delivery-1" }, error: null }),
    "delivery-1",
    { status: "processed" },
    "WEBHOOK_STATUS_SAVE_FAILED",
  );
});

Deno.test("webhook status persistence fails closed on a database error", async () => {
  await assertRejects(
    () =>
      updateWebhookEvent(
        fakeAdmin({ data: null, error: { code: "08006" } }),
        "delivery-1",
        { status: "processed" },
        "WEBHOOK_STATUS_SAVE_FAILED",
      ),
    HttpError,
    "Webhook delivery status could not be saved.",
  );
});

Deno.test("webhook status persistence fails closed when zero rows are updated", async () => {
  await assertRejects(
    () =>
      updateWebhookEvent(
        fakeAdmin({ data: null, error: null }),
        "delivery-1",
        { status: "processed" },
        "WEBHOOK_STATUS_SAVE_FAILED",
      ),
    HttpError,
    "Webhook delivery status could not be saved.",
  );
});
