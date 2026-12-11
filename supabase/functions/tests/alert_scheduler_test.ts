import { assertEquals } from "@std/assert";
import {
  getDueWorkspacePageDecision,
  getUniqueDueTeamIds,
  isScheduledDispatchHealthy,
} from "../_shared/alert-scheduler.ts";

Deno.test("scheduler collects unique workspace IDs across alert rows", () => {
  assertEquals(
    getUniqueDueTeamIds([
      { team_id: "team-a" },
      { team_id: "team-b" },
      { team_id: "team-a" },
    ]),
    ["team-a", "team-b"],
  );
});

Deno.test("scheduler continues when a page is full", () => {
  assertEquals(getDueWorkspacePageDecision(1, 1000), "continue");
});

Deno.test("scheduler completes only after a short page", () => {
  assertEquals(getDueWorkspacePageDecision(2, 37), "complete");
  assertEquals(getDueWorkspacePageDecision(1, 0), "complete");
});

Deno.test("scheduler fails closed rather than truncating a full final page", () => {
  assertEquals(
    getDueWorkspacePageDecision(50, 1000),
    "page_limit",
  );
});

Deno.test("scheduler reports partial delivery failures as unhealthy", () => {
  assertEquals(isScheduledDispatchHealthy(0, 0), true);
  assertEquals(isScheduledDispatchHealthy(1, 0), false);
  assertEquals(isScheduledDispatchHealthy(0, 1), false);
});
