import { assertEquals, assertThrows } from "@std/assert";
import {
  ALERT_MAX_AGE_MS,
  getAlertExpiryCutoff,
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

Deno.test("alert expiry cutoff is exactly 24 hours by default", () => {
  const now = Date.parse("2026-12-21T12:00:00.000Z");
  assertEquals(ALERT_MAX_AGE_MS, 24 * 60 * 60 * 1000);
  assertEquals(
    getAlertExpiryCutoff(now),
    "2026-12-20T12:00:00.000Z",
  );
});

Deno.test("alert expiry cutoff supports deterministic custom windows", () => {
  const now = Date.parse("2026-12-21T12:00:00.000Z");
  assertEquals(
    getAlertExpiryCutoff(now, 60_000),
    "2026-12-21T11:59:00.000Z",
  );
});

Deno.test("alert expiry rejects invalid clock or age values", () => {
  assertThrows(() => getAlertExpiryCutoff(Number.NaN));
  assertThrows(() => getAlertExpiryCutoff(1_000, 0));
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
