import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workflowPath = resolve(repositoryRoot, ".github/workflows/scheduled-alert-dispatch.yml");
const workflow = readFileSync(workflowPath, "utf8");
const payloadMatch = workflow.match(/^\s*payload='([^']+)'$/m);

if (!payloadMatch) {
  throw new Error("Scheduled alert workflow must define a single-quoted JSON payload.");
}

let payload;
try {
  payload = JSON.parse(payloadMatch[1]);
} catch (error) {
  throw new Error("Scheduled alert workflow payload is invalid JSON.", { cause: error });
}

if (
  payload === null ||
  typeof payload !== "object" ||
  Array.isArray(payload) ||
  payload.mode !== "all" ||
  Object.keys(payload).length !== 1
) {
  throw new Error("Scheduled alert workflow payload must contain only mode=all.");
}

if (
  !workflow.includes("vars.DEVOPS_INSIGHT_ALERT_SCHEDULER_ENABLED == 'true'") ||
  !workflow.includes("vars.DEVOPS_INSIGHT_ALERT_BACKLOG_REVIEWED == 'true'")
) {
  throw new Error("Scheduled alert dispatch must remain disabled until explicitly enabled after backlog review.");
}

if (!workflow.includes('--data-binary "$payload"')) {
  throw new Error("Scheduler request must send the validated payload using --data-binary.");
}

console.log("Scheduled alert payload contract passed.");
