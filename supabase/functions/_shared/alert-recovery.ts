export interface PriorWorkflowRun {
  github_run_id: number;
  conclusion: string | null;
}

export interface WorkflowRunAttempt {
  run_attempt: number;
  conclusion: string | null;
}

export interface FailureAlertDelivery {
  channel_id: string;
  status: string;
}

/**
 * Identify the failure runs that a successful completion can legitimately
 * recover. A same-run retry is represented in workflow_run_attempts; a
 * separate rerun is represented by the latest prior workflow_runs snapshot.
 */
export function getRecoveryFailureRunIds(
  currentRunId: number,
  previousRun: PriorWorkflowRun | null,
  previousAttempts: readonly WorkflowRunAttempt[],
): number[] {
  const ids = new Set<number>();
  if (previousRun?.conclusion === "failure") {
    ids.add(previousRun.github_run_id);
  }
  if (previousAttempts.some((attempt) => attempt.conclusion === "failure")) {
    ids.add(currentRunId);
  }
  return [...ids];
}

/**
 * Only destinations that actually received a failure notification should
 * receive its recovery. Pending, failed, or ambiguous deliveries do not count.
 */
export function getDeliveredFailureChannelIds(
  deliveries: readonly FailureAlertDelivery[],
): string[] {
  return [...new Set(
    deliveries.filter((delivery) => delivery.status === "sent")
      .map((delivery) => delivery.channel_id),
  )];
}
