import { assertEquals } from "@std/assert";
import { getInstallationOwnershipDisposition } from "../_shared/github-installation-ownership.ts";

Deno.test("installation ownership accepts an unclaimed installation", () => {
  assertEquals(
    getInstallationOwnershipDisposition(null, "team-a"),
    "unclaimed",
  );
});

Deno.test("installation ownership permits reconnecting the same workspace", () => {
  assertEquals(
    getInstallationOwnershipDisposition("team-a", "team-a"),
    "same_team",
  );
});

Deno.test("installation ownership rejects a competing workspace", () => {
  assertEquals(
    getInstallationOwnershipDisposition("team-a", "team-b"),
    "different_team",
  );
});
