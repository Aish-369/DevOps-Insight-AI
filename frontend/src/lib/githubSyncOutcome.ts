export type GithubSyncOutcome =
  | { complete: true; repositoryCount: number }
  | { complete: false; reason: "not-complete" | "partial" | "invalid-count" };

export function getGithubSyncOutcome(result: unknown): GithubSyncOutcome {
  if (!result || typeof result !== "object" || !("ok" in result) ||
    result.ok !== true) {
    return { complete: false, reason: "not-complete" };
  }
  if ("partial" in result && result.partial === true) {
    return { complete: false, reason: "partial" };
  }
  if (
    !("repository_count" in result) ||
    !Number.isSafeInteger(result.repository_count) ||
    (result.repository_count as number) < 0
  ) {
    return { complete: false, reason: "invalid-count" };
  }
  return {
    complete: true,
    repositoryCount: result.repository_count as number,
  };
}
