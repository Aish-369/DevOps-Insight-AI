import type { SupabaseClient } from "@supabase/supabase-js";
import { redactSecrets, sha256Hex } from "./security.ts";

export interface TroubleshootingMemoryInput {
  admin: SupabaseClient;
  teamId: string;
  repositoryId: number;
  analysisId: string;
  runId: number;
  category: string;
  rootCause: string;
  safeFixSteps: string[];
  verifiedEvidence: string[];
}

export interface TroubleshootingMemoryEntry {
  id: string;
  category: string;
  root_cause: string;
  fix_steps: string[];
  evidence: string[];
  trust_level: "observed" | "verified" | "rejected";
  occurrence_count: number;
  first_seen_at: string;
  last_seen_at: string;
}

export interface TroubleshootingMemoryResult {
  fingerprint: string | null;
  current_memory: TroubleshootingMemoryEntry | null;
  similar_incidents: TroubleshootingMemoryEntry[];
  limitation: string | null;
}

function stripAnsi(value: string): string {
  let result = "";
  let inEscapeSequence = false;
  for (const character of value) {
    if (!inEscapeSequence && character.charCodeAt(0) === 27) {
      inEscapeSequence = true;
      continue;
    }
    if (inEscapeSequence) {
      if (/[A-Za-z]/.test(character)) inEscapeSequence = false;
      continue;
    }
    result += character;
  }
  return result;
}

function normalizeEvidence(value: string): string {
  return stripAnsi(value)
    .replace(/\r\n?/g, "\n")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export async function createErrorFingerprint(
  category: string,
  evidence: string[],
): Promise<string | null> {
  const normalized = [
    ...new Set(
      evidence.map(normalizeEvidence).filter((item) => item.length >= 8),
    ),
  ].sort();
  if (normalized.length === 0) return null;
  return await sha256Hex(
    [category.trim().toLowerCase(), ...normalized].join("\n"),
  );
}

/**
 * Stores only evidence-backed, safety-screened suggestions. Entries remain
 * "observed" until a separate real validation flow proves a fix.
 */
export async function updateTroubleshootingMemory(
  input: TroubleshootingMemoryInput,
): Promise<TroubleshootingMemoryResult> {
  try {
    const safeRootCause = redactSecrets(input.rootCause).slice(0, 2_000);
    const safeFixSteps = input.safeFixSteps.slice(0, 10).map(redactSecrets);
    const safeEvidence = input.verifiedEvidence.slice(0, 10).map(redactSecrets);
    const fingerprint = await createErrorFingerprint(
      input.category,
      safeEvidence,
    );
    if (!fingerprint) {
      return {
        fingerprint: null,
        current_memory: null,
        similar_incidents: [],
        limitation:
          "No verified source-log evidence was available; this incident was not added to troubleshooting memory.",
      };
    }

    const { error: recordError } = await input.admin.rpc(
      "record_troubleshooting_memory",
      {
        p_team_id: input.teamId,
        p_github_repo_id: input.repositoryId,
        p_error_fingerprint: fingerprint,
        p_category: input.category.slice(0, 80),
        p_root_cause: safeRootCause,
        p_fix_steps: safeFixSteps,
        p_evidence: safeEvidence,
        p_source_analysis_id: input.analysisId,
        p_source_run_id: input.runId,
      },
    );

    if (recordError) {
      console.warn("Troubleshooting memory write failed", {
        error_name: recordError.name,
      });
      return {
        fingerprint,
        current_memory: null,
        similar_incidents: [],
        limitation:
          "Troubleshooting memory could not be updated for this analysis.",
      };
    }

    const columns =
      "id,last_seen_run_id,category,root_cause,fix_steps,evidence,trust_level,occurrence_count,first_seen_at,last_seen_at";
    const [current, similar] = await Promise.all([
      input.admin.from("troubleshooting_memory").select(columns)
        .eq("team_id", input.teamId)
        .eq("github_repo_id", input.repositoryId)
        .eq("error_fingerprint", fingerprint)
        .maybeSingle(),
      input.admin.from("troubleshooting_memory").select(columns)
        .eq("team_id", input.teamId)
        .eq("github_repo_id", input.repositoryId)
        .eq("category", input.category.slice(0, 80))
        .neq("error_fingerprint", fingerprint)
        .order("last_seen_at", { ascending: false })
        .limit(5),
    ]);

    if (current.error || similar.error) {
      console.warn("Troubleshooting memory retrieval failed", {
        error_name: current.error?.name ?? similar.error?.name ?? "UNKNOWN",
      });
      return {
        fingerprint,
        current_memory: null,
        similar_incidents: [],
        limitation:
          "The incident was recorded, but related memory could not be loaded.",
      };
    }

    const entries = (similar.data ?? []) as TroubleshootingMemoryEntry[];
    entries.sort((left, right) => {
      const trustRank = (value: string) =>
        value === "verified" ? 0 : value === "observed" ? 1 : 2;
      return trustRank(left.trust_level) - trustRank(right.trust_level) ||
        right.occurrence_count - left.occurrence_count;
    });

    return {
      fingerprint,
      current_memory: current.data as TroubleshootingMemoryEntry | null,
      similar_incidents: entries,
      limitation:
        current.data?.trust_level === "verified" ||
          entries.some((entry) => entry.trust_level === "verified")
          ? null
          : "This incident is stored as an observed pattern, not a verified fix. Review historical evidence before reusing any suggestion.",
    };
  } catch (error) {
    console.warn("Troubleshooting memory operation failed", {
      error_name: error instanceof Error ? error.name : "UnknownError",
    });
    return {
      fingerprint: null,
      current_memory: null,
      similar_incidents: [],
      limitation:
        "Troubleshooting memory is temporarily unavailable; the failure analysis was retained.",
    };
  }
}
