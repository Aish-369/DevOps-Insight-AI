import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workflowPath = resolve(
  repositoryRoot,
  ".github/workflows/scheduled-alert-dispatch.yml",
);
const dispatcherPath = resolve(
  repositoryRoot,
  "supabase/functions/dispatch-alerts/index.ts",
);
const workflow = readFileSync(workflowPath, "utf8");
const dispatcher = readFileSync(dispatcherPath, "utf8");
const payloadMatch = workflow.match(/^\s*payload='([^']+)'$/m);

if (!payloadMatch) {
  throw new Error(
    "Scheduled alert workflow must define a single-quoted JSON payload.",
  );
}

let payload;
try {
  payload = JSON.parse(payloadMatch[1]);
} catch (error) {
  throw new Error("Scheduled alert workflow payload is invalid JSON.", {
    cause: error,
  });
}

if (
  payload === null ||
  typeof payload !== "object" ||
  Array.isArray(payload) ||
  payload.mode !== "all" ||
  Object.keys(payload).length !== 1
) {
  throw new Error(
    "Scheduled alert workflow payload must contain only mode=all.",
  );
}

if (!workflow.includes('cron: "*/5 * * * *"')) {
  throw new Error("Scheduled alert dispatch must run every five minutes.");
}

if (
  /if:\s*\$\{\{[^\n]*DEVOPS_INSIGHT_ALERT_(SCHEDULER_ENABLED|BACKLOG_REVIEWED)/m
    .test(workflow)
) {
  throw new Error(
    "Reviewed alert scheduler must not remain blocked behind legacy review flags.",
  );
}

if (
  !workflow.includes('test "${#ALERT_SCHEDULER_SECRET}" -ge 32') ||
  !workflow.includes("must contain at least 32 characters")
) {
  throw new Error(
    "Scheduler workflow must reject secrets shorter than the dispatcher's 32-character minimum.",
  );
}

if (
  !dispatcher.includes('expected.length >= 32') ||
  !dispatcher.includes('constantTimeEqual(expected, provided)')
) {
  throw new Error(
    "Dispatcher must enforce a 32-character secret and constant-time comparison.",
  );
}

for (
  const guard of [
    "ALERT_EXPIRED_STALE",
    "SUPERSEDED_BY_RECOVERY",
    "RECOVERY_WITHOUT_DELIVERED_FAILURE",
  ]
) {
  if (!dispatcher.includes(guard)) {
    throw new Error(
      `Scheduled alert dispatch is missing required safety guard: ${guard}`,
    );
  }
}

if (!workflow.includes('--data-binary "$payload"')) {
  throw new Error(
    "Scheduler request must send the validated payload using --data-binary.",
  );
}

console.log("Scheduled alert dispatch configuration and safety guards passed.");
