import { assertEquals } from "@std/assert";
import { writeAuditBestEffort } from "../_shared/audit.ts";

Deno.test("audit table outage does not reject a completed primary operation", async () => {
  const logs: Array<
    { message: string; details: { eventType: string; code?: string } }
  > = [];
  let insertAttempts = 0;

  await writeAuditBestEffort(
    () => {
      insertAttempts += 1;
      return Promise.resolve({ error: { code: "42P01" } });
    },
    "github.installation.connected",
    (message, details) => logs.push({ message, details }),
  );

  assertEquals(insertAttempts, 1);
  assertEquals(logs, [{
    message: "Audit event write failed",
    details: { eventType: "github.installation.connected", code: "42P01" },
  }]);
});

Deno.test("unexpected audit transport failure is also non-blocking", async () => {
  let logged = false;
  await writeAuditBestEffort(
    () => Promise.reject(new Error("audit service unavailable")),
    "github.installation.connected",
    () => {
      logged = true;
    },
  );
  assertEquals(logged, true);
});
