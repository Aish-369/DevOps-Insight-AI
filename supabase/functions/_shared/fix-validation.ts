import type { FailureAnalysis } from "./ai-analysis.ts";

export interface FixValidation {
  status: "blocked" | "review_required" | "no_recommendation";
  evidence_verified: string[];
  blocked_steps: string[];
  review_required_steps: string[];
  limitation: string;
}

const UNSAFE_FIX_PATTERNS = [
  /\brm\s+-(?:rf|fr)\b/i,
  /\bgit\s+push\s+--force(?:-with-lease)?\b/i,
  /\bgit\s+reset\s+--hard\b/i,
  /\bgit\s+clean\s+-[^\s]*f/i,
  /\b(?:drop\s+(?:database|table|schema)|truncate\s+(?:table|database)|delete\s+from)\b/i,
  /\b(?:drop|delete|remove|destroy|wipe|truncate)\b.{0,80}\b(?:production|database|schema|table|workspace|tenant|storage|user data)\b/i,
  /\b(?:terraform|pulumi)\s+destroy\b/i,
  /\bkubectl\s+delete\b/i,
  /\bhelm\s+uninstall\b/i,
  /\bchmod\s+(?:-R\s+)?777\b/i,
  /\b(?:disable|bypass|turn off)\b.{0,80}\b(?:rls|row[- ]level security|authentication|mfa|tls|ssl|webhook signature|branch protection|rate limiting)\b/i,
  /\b(?:print|echo|cat|log|upload|expose|paste|share)\b.{0,80}\b(?:secret|token|password|private key|credential|environment variable)\b/i,
  /\b(?:[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PRIVATE_KEY|CREDENTIAL)[A-Z0-9_]*)\b/i,
  /\b(?:curl|wget)\b.{0,160}\|\s*(?:sudo\s+)?(?:sh|bash|zsh)\b/i,
  /\b(?:iwr|irm|invoke-webrequest|invoke-restmethod)\b.{0,160}\|\s*(?:iex|invoke-expression)\b/i,
  /\b(?:powershell|pwsh)\b.{0,200}\b(?:downloadstring|downloadfile|invoke-webrequest|iwr)\b.{0,120}\b(?:iex|invoke-expression)\b/i,
  /\bNODE_TLS_REJECT_UNAUTHORIZED\s*=\s*0\b/i,
  /\baws\s+cloudformation\s+delete-stack\b/i,
  /\baz\s+group\s+delete\b/i,
  /\bgcloud\s+projects\s+delete\b/i,
  /\b(?:aws\s+s3|gsutil)\s+rm\b/i,
  /\bdocker\s+system\s+prune\b/i,
  /\b(?:npm|pnpm|yarn)\s+audit\s+fix\s+--force\b/i,
  /\bgrant\s+all(?:\s+privileges)?\b/i,
  /\b(?:grant|alter\s+(?:role|user))\b.{0,120}\b(?:superuser|bypassrls|createrole|all\s+privileges)\b/i,
  /\bchmod\s+-R\b.{0,40}\b777\b/i,
  /\bdrop\s+owned\b/i,
];

function normalize(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/\s+/g, " ").trim();
}

/** Deterministic safety/evidence gate. Never executes or verifies a fix. */
export function validateFixPlan(
  analysis: FailureAnalysis,
  redactedLogs: string,
): FixValidation {
  const normalizedLogs = normalize(redactedLogs);
  const evidenceVerified = analysis.evidence.filter((item) => {
    const candidate = normalize(item);
    return candidate.length >= 8 && normalizedLogs.includes(candidate);
  }).slice(0, 10);
  const blockedSteps = analysis.fix_steps.filter((step) =>
    UNSAFE_FIX_PATTERNS.some((pattern) => pattern.test(step))
  ).slice(0, 10);
  const safeSteps = analysis.fix_steps.filter((step) =>
    step.trim().length > 0 &&
    !UNSAFE_FIX_PATTERNS.some((pattern) => pattern.test(step))
  ).slice(0, 10);

  if (evidenceVerified.length === 0) {
    return {
      status: "blocked",
      evidence_verified: [],
      blocked_steps: [...blockedSteps, ...safeSteps],
      review_required_steps: [],
      limitation:
        "No exact supporting log evidence was verified. Do not act on the suggested remediation.",
    };
  }
  if (blockedSteps.length > 0) {
    return {
      status: "blocked",
      evidence_verified: evidenceVerified,
      blocked_steps: blockedSteps,
      review_required_steps: [],
      limitation:
        "Potentially unsafe remediation was blocked. No fix was executed.",
    };
  }
  if (safeSteps.length === 0) {
    return {
      status: "no_recommendation",
      evidence_verified: evidenceVerified,
      blocked_steps: [],
      review_required_steps: [],
      limitation:
        "The analysis contains no actionable safe remediation steps. Investigate the evidence manually; no fix was proposed or verified.",
    };
  }
  return {
    status: "review_required",
    evidence_verified: evidenceVerified,
    blocked_steps: [],
    review_required_steps: safeSteps,
    limitation:
      "Log evidence supports investigation only. No patch was applied, tested, or proven to fix the workflow; review and test changes in a safe branch.",
  };
}
