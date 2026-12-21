const FAILURE_MESSAGES = [
  "Shit...! A bug just hit. Time to hit back harder.",
  "Oof. The pipeline stumbled. Let's get it back on track.",
  "Hmm... something broke. Good thing we know how to debug.",
] as const;

const RECOVERY_MESSAGES = [
  "Damn, that's a comeback. We're back in business.",
  "Green again. That's how we bounce back.",
  "Plot twist: recovered. Nice work, team.",
] as const;

/** Stable per run so retries never change the wording for the same alert. */
export function getAlertMissionCopy(kind: string, runId: number): string {
  const messages = kind === "failure"
    ? FAILURE_MESSAGES
    : kind === "recovered"
    ? RECOVERY_MESSAGES
    : ["Mission update: check the workflow details below."];

  const safeRunId = Number.isSafeInteger(runId) && runId >= 0 ? runId : 0;
  return messages[safeRunId % messages.length];
}
