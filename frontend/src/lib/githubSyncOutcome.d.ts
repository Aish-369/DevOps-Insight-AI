export type GithubSyncOutcome =
  | { complete: true; repositoryCount: number }
  | { complete: false; reason: "not-complete" | "partial" | "invalid-count" };

export function getGithubSyncOutcome(result: unknown): GithubSyncOutcome;
