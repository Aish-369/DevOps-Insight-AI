import { HttpError } from "./http.ts";

export interface FailureAnalysis {
  category: string;
  cause: string;
  fix_steps: string[];
  evidence: string[];
  confidence: "high" | "medium" | "low";
}

const UNSAFE_RECOMMENDATION_PATTERNS = [
  /\brm\s+-(?:rf|fr)\b/i,
  /\bgit\s+push\s+--force(?:-with-lease)?\b/i,
  /\b(?:drop\s+(?:database|table|schema)|truncate\s+(?:table|database))\b/i,
  /\b(?:delete|remove|destroy|wipe|format|drop|truncate)\b.{0,80}\b(?:production|database|schema|table|workspace|tenant|bucket|storage|user data)\b/i,
  /\bchmod\s+777\b/i,
  /\b(?:curl|wget)\b.{0,160}\|\s*(?:sudo\s+)?(?:sh|bash|zsh)\b/i,
  /\b(?:iwr|irm|invoke-webrequest|invoke-restmethod)\b.{0,160}\|\s*(?:iex|invoke-expression)\b/i,
  /\b(?:powershell|pwsh)\b.{0,200}\b(?:downloadstring|downloadfile|invoke-webrequest|iwr)\b.{0,120}\b(?:iex|invoke-expression)\b/i,
  /\bNODE_TLS_REJECT_UNAUTHORIZED\s*=\s*0\b/i,
  /\b(?:print|echo|cat|log|upload|expose|paste|share)\b.{0,80}\b(?:secret|token|password|private key|credential|environment variable)\b/i,
  /\b(?:disable|turn off|bypass)\b.{0,80}\b(?:rls|row[- ]level security|authentication|mfa|tls|ssl|webhook signature|branch protection|rate limiting)\b/i,
  /\bdelete\s+from\b/i,
  /\b(?:terraform|pulumi)\s+destroy\b/i,
  /\bkubectl\s+delete\b/i,
  /\bhelm\s+uninstall\b/i,
  /\baws\s+cloudformation\s+delete-stack\b/i,
  /\baz\s+group\s+delete\b/i,
  /\bgcloud\s+projects\s+delete\b/i,
  /\b(?:aws\s+s3|gsutil)\s+rm\b/i,
  /\bdocker\s+system\s+prune\b/i,
  /\bgit\s+reset\s+--hard\b/i,
  /\bgit\s+clean\s+-[^\s]*f[^\s]*\b/i,
  /\b(?:npm|pnpm|yarn)\s+audit\s+fix\s+--force\b/i,
  /\bgrant\s+all(?:\s+privileges)?\b/i,
  /\b(?:grant|alter\s+(?:role|user))\b.{0,120}\b(?:superuser|bypassrls|createrole|all\s+privileges)\b/i,
  /\bchmod\s+-R\b.{0,40}\b777\b/i,
  /\bdrop\s+owned\b/i,
];

function containsUnsafeRecommendation(value: string): boolean {
  return UNSAFE_RECOMMENDATION_PATTERNS.some((pattern) => pattern.test(value));
}

function normalizeEvidence(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/\s+/g, " ").trim();
}

/**
 * Parses the provider response and retains only evidence snippets that can be
 * found in the already-redacted source logs. Evidence that cannot be verified
 * is never returned to the client as if it came from the logs.
 */
export function parseAnalysis(
  content: string,
  sourceLogs: string,
): FailureAnalysis {
  const cleaned = content.trim().replace(/^\u0060\u0060\u0060(?:json)?\s*/i, "")
    .replace(/\s*\u0060\u0060\u0060$/, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new HttpError(
      502,
      "AI_RESPONSE_INVALID",
      "The analysis provider returned an invalid response.",
    );
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new HttpError(
      502,
      "AI_RESPONSE_INVALID",
      "The analysis provider returned an invalid response.",
    );
  }

  const value = parsed as Record<string, unknown>;
  const category = typeof value.category === "string"
    ? value.category.trim().slice(0, 80)
    : "";
  const cause = typeof value.cause === "string"
    ? value.cause.trim().slice(0, 2_000)
    : "";
  const confidence = value.confidence;
  const fixSteps = Array.isArray(value.fix_steps)
    ? value.fix_steps.filter((step): step is string => typeof step === "string")
      .slice(0, 10).map((step) => step.slice(0, 500))
    : [];
  const proposedEvidence = Array.isArray(value.evidence)
    ? value.evidence.filter((item): item is string => typeof item === "string")
      .slice(0, 10).map((item) => item.slice(0, 500))
    : [];

  if (
    !category || !cause ||
    (confidence !== "high" && confidence !== "medium" && confidence !== "low")
  ) {
    throw new HttpError(
      502,
      "AI_RESPONSE_INVALID",
      "The analysis provider response did not match the expected schema.",
    );
  }

  const normalizedLogs = normalizeEvidence(sourceLogs);
  const evidence = proposedEvidence.filter((item) => {
    const normalizedItem = normalizeEvidence(item);
    return normalizedItem.length >= 8 &&
      normalizedLogs.includes(normalizedItem);
  });

  if (evidence.length === 0) {
    return {
      category: "unknown",
      cause:
        "Insufficient verifiable evidence in the workflow logs to identify a reliable root cause.",
      fix_steps: [],
      evidence: [],
      confidence: "low",
    };
  }

  if ([cause, ...fixSteps].some(containsUnsafeRecommendation)) {
    return {
      category: "unknown",
      cause:
        "The provider suggested a potentially unsafe remediation; manual review is required.",
      fix_steps: [],
      evidence,
      confidence: "low",
    };
  }

  const hasUnverifiedEvidence = evidence.length !== proposedEvidence.length;
  if (hasUnverifiedEvidence) {
    return {
      category: "unknown",
      cause:
        "Some cited evidence could not be verified against the workflow logs; the root cause remains uncertain.",
      fix_steps: [],
      evidence,
      confidence: "low",
    };
  }

  return {
    category,
    cause,
    fix_steps: fixSteps,
    evidence,
    // A single provider response cannot independently justify high confidence.
    confidence: confidence === "high" ? "medium" : confidence,
  };
}
