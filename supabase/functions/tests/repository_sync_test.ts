import { assertEquals } from "@std/assert";
import {
  chunkRepositoryRows,
  getExpectedRepositoryCount,
  getForeignRepositoryIds,
  getRepositoryMappingPageDecision,
  getRepositoryPageDecision,
  getStaleRepositoryIds,
  isRepositoryInventoryComplete,
} from "../_shared/repository-sync.ts";

Deno.test("repository ownership detects cross-workspace mappings without changing them", () => {
  assertEquals(
    getForeignRepositoryIds([
      { github_repo_id: 20, team_id: "team-a" },
      { github_repo_id: 10, team_id: "team-b" },
      { github_repo_id: 11, team_id: "team-b" },
      { github_repo_id: 10, team_id: "team-b" },
    ], "team-a"),
    [10, 11],
  );
});

Deno.test("repository ownership allows existing mappings for the same workspace", () => {
  assertEquals(
    getForeignRepositoryIds([
      { github_repo_id: 20, team_id: "team-a" },
      { github_repo_id: 21, team_id: "team-a" },
    ], "team-a"),
    [],
  );
});

Deno.test("complete repository sync identifies only previously active repositories omitted by GitHub", () => {
  assertEquals(
    getStaleRepositoryIds([
      { github_repo_id: 10, team_id: "team-a", active: true },
      { github_repo_id: 11, team_id: "team-a", active: true },
      { github_repo_id: 12, team_id: "team-a", active: false },
      { github_repo_id: 13, team_id: "team-a", active: true },
    ], [10, 13]),
    [11],
  );
});

Deno.test("empty complete inventory marks every active mapping stale", () => {
  assertEquals(
    getStaleRepositoryIds([
      { github_repo_id: 10, team_id: "team-a", active: true },
      { github_repo_id: 11, team_id: "team-a", active: true },
    ], []),
    [10, 11],
  );
});

Deno.test("partial inventory callers can avoid stale reconciliation", () => {
  // The caller must skip getStaleRepositoryIds when GitHub's inventory is partial.
  assertEquals(
    getStaleRepositoryIds([
      { github_repo_id: 10, team_id: "team-a", active: true },
    ], [10]),
    [],
  );
});

Deno.test("missing total count with another page never marks the inventory complete", () => {
  assertEquals(
    getExpectedRepositoryCount(undefined, 100, 100, true),
    Number.MAX_SAFE_INTEGER,
  );
});

Deno.test("missing total count without another page uses the fully collected count", () => {
  assertEquals(
    getExpectedRepositoryCount(undefined, 100, 37, false),
    137,
  );
});

Deno.test("valid GitHub total count remains authoritative", () => {
  assertEquals(
    getExpectedRepositoryCount(237, 100, 100, true),
    237,
  );
});

Deno.test(
  "pagination follows next links even when total_count is already reached",
  () => {
    assertEquals(getRepositoryPageDecision(1, 100, true), "continue");
  },
);

Deno.test("empty page with a next link is incomplete, never a complete inventory", () => {
  assertEquals(getRepositoryPageDecision(2, 0, true), "empty_with_next_page");
});

Deno.test("repository inventory completes only when GitHub has no next page", () => {
  assertEquals(getRepositoryPageDecision(3, 37, false), "complete");
  assertEquals(getRepositoryPageDecision(50, 100, true), "page_limit");
});

Deno.test("repository sync batches large inventories below PostgREST row limits", () => {
  assertEquals(
    chunkRepositoryRows([1, 2, 3, 4, 5], 2),
    [[1, 2], [3, 4], [5]],
  );
  assertEquals(chunkRepositoryRows([], 2), []);
});

Deno.test("repository mapping reconciliation continues through full pages", () => {
  assertEquals(getRepositoryMappingPageDecision(1, 1000), "continue");
  assertEquals(getRepositoryMappingPageDecision(2, 24), "complete");
  assertEquals(getRepositoryMappingPageDecision(50, 1000), "page_limit");
});

Deno.test("repository inventory rejects duplicates and mid-sync count changes", () => {
  assertEquals(isRepositoryInventoryComplete(200, 200, 200), true);
  assertEquals(isRepositoryInventoryComplete(200, 199, 200), false);
  assertEquals(isRepositoryInventoryComplete(201, 200, 200), false);
});
