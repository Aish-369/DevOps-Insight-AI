import { assertEquals } from "@std/assert";
import {
  getForeignRepositoryIds,
  getStaleRepositoryIds,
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
