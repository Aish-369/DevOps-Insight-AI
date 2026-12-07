import { assertEquals } from "@std/assert";
import { getInstallationOwnershipDisposition } from "../_shared/github-installation-ownership.ts";

Deno.test("a newly inserted installation is unclaimed before persistence", () => {
  assertEquals(
    getInstallationOwnershipDisposition(null, "team-a"),
    "unclaimed",
  );
});

Deno.test("an installation already linked to the requested team can be refreshed", () => {
  assertEquals(
    getInstallationOwnershipDisposition("team-a", "team-a"),
    "same_team",
  );
});

Deno.test("an installation linked to another team cannot be reassigned", () => {
  assertEquals(
    getInstallationOwnershipDisposition("team-a", "team-b"),
    "different_team",
  );
});
