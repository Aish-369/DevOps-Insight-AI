import { assertEquals, assertRejects } from "@std/assert";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "../_shared/http.ts";
import { updateWebhookEvent } from "../github-webhook/handler.ts";

function fakeAdmin(error: { code: string } | null): SupabaseClient {
  return {
    from(table: string) {
      assertEquals(table, "webhook_events");
      return {
        update(values: Record<string, unknown>) {
          assertEquals(values.status, "processed");
          return {
            eq(column: string, value: string) {
              assertEquals(column, "delivery_id");
              assertEquals(value, "delivery-1");
              return Promise.resolve({ error });
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;
}

Deno.test("webhook status persistence succeeds when the database update succeeds", async () => {
  await updateWebhookEvent(
    fakeAdmin(null),
    "delivery-1",
    { status: "processed" },
    "WEBHOOK_STATUS_SAVE_FAILED",
  );
});

Deno.test("webhook status persistence fails closed when the database update fails", async () => {
  await assertRejects(
    () =>
      updateWebhookEvent(
        fakeAdmin({ code: "08006" }),
        "delivery-1",
        { status: "processed" },
        "WEBHOOK_STATUS_SAVE_FAILED",
      ),
    HttpError,
    "Webhook delivery status could not be saved.",
  );
});
