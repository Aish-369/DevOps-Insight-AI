export type DeploymentRiskLevel =
  | "low"
  | "medium"
  | "high"
  | "insufficient_data";

export interface DeploymentRiskInput {
  sampleSize: number;
  failureCount: number;
  flakyRunCount: number;
  recentFailureCount: number;
  changedFiles: string[];
}

export interface DeploymentRiskResult {
  risk_level: DeploymentRiskLevel;
  historical_failure_rate: number | null;
  risk_factors: string[];
  changed_file_groups: string[];
  recommended_checks: string[];
  limitation: string | null;
}

function classifyChangedFile(path: string): string[] {
  const value = path.toLowerCase();
  const groups: string[] = [];
  if (
    /(^|\/)(supabase\/migrations|prisma\/migrations|db\/migrations|migrations)(\/|$)/
      .test(
        value,
      ) || /(^|\/)[^/]+\.sql$/.test(value)
  ) groups.push("database_migration");
  if (
    /(^|\/)(auth|security|permissions?|policies|rls)(\/|$)/.test(value) ||
    /auth|security|permission|policy|rls/.test(value)
  ) groups.push("security_access");
  if (
    /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|requirements\.txt|pyproject\.toml|poetry\.lock|go\.mod|go\.sum)$/
      .test(value)
  ) groups.push("dependency");
  if (
    value.startsWith(".github/workflows/") ||
    /(^|\/)(dockerfile|docker-compose\.ya?ml|render\.yaml|vercel\.json)$/
      .test(value) ||
    /(^|\/)(terraform|k8s|kubernetes|helm|infra)(\/|$)/.test(value)
  ) groups.push("infrastructure_ci");
  return groups;
}

export function assessDeploymentRisk(
  input: DeploymentRiskInput,
): DeploymentRiskResult {
  const asNonNegativeInteger = (value: number): number =>
    Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  const sampleSize = asNonNegativeInteger(input.sampleSize);
  const failureCount = Math.min(
    sampleSize,
    asNonNegativeInteger(input.failureCount),
  );
  const flakyRunCount = Math.min(
    sampleSize,
    asNonNegativeInteger(input.flakyRunCount),
  );
  const recentFailureCount = Math.min(
    Math.min(10, sampleSize),
    asNonNegativeInteger(input.recentFailureCount),
  );
  const historicalFailureRate = sampleSize > 0
    ? failureCount / sampleSize
    : null;

  const groups = [
    ...new Set(
      input.changedFiles.flatMap(classifyChangedFile),
    ),
  ].sort();
  const factors: string[] = [];
  const checks = new Set<string>();

  if (sampleSize > 0 && historicalFailureRate !== null) {
    factors.push(
      `Historical workflow failure rate: ${
        (historicalFailureRate * 100).toFixed(1)
      }% (${failureCount}/${sampleSize} completed runs).`,
    );
  } else {
    factors.push(
      "No completed workflow history is available for this workflow.",
    );
  }
  if (recentFailureCount > 0) {
    factors.push(
      `${recentFailureCount} failed run(s) occurred in the most recent 10 completed runs.`,
    );
  }
  if (flakyRunCount > 0) {
    factors.push(`${flakyRunCount} historical run(s) are marked flaky.`);
  }
  if (groups.includes("database_migration")) {
    factors.push(
      "The compared commit changes database migration or SQL files.",
    );
    checks.add(
      "Review migration ordering, forward-only behavior and data compatibility.",
    );
  }
  if (groups.includes("security_access")) {
    factors.push(
      "The compared commit changes authentication, authorization or security-sensitive files.",
    );
    checks.add(
      "Run authentication, RLS, RBAC and cross-workspace denial tests.",
    );
  }
  if (groups.includes("dependency")) {
    factors.push(
      "The compared commit changes dependency manifests or lockfiles.",
    );
    checks.add(
      "Perform a clean locked install, build and dependency security audit.",
    );
  }
  if (groups.includes("infrastructure_ci")) {
    factors.push(
      "The compared commit changes deployment, infrastructure or CI configuration.",
    );
    checks.add(
      "Validate workflow YAML, container builds and infrastructure plans.",
    );
  }

  let riskLevel: DeploymentRiskLevel;
  let limitation: string | null = null;
  if (sampleSize < 5) {
    riskLevel = "insufficient_data";
    limitation =
      "At least five completed runs are required before this predictor assigns a risk level.";
  } else if (
    (historicalFailureRate ?? 0) >= 0.3 ||
    recentFailureCount >= 3 ||
    flakyRunCount >= 3 ||
    (groups.includes("security_access") &&
      (historicalFailureRate ?? 0) >= 0.15)
  ) {
    riskLevel = "high";
  } else if (
    (historicalFailureRate ?? 0) >= 0.15 ||
    flakyRunCount > 0 ||
    groups.length > 0
  ) {
    riskLevel = "medium";
  } else if (
    sampleSize >= 10 &&
    (historicalFailureRate ?? 1) < 0.1 &&
    flakyRunCount === 0
  ) {
    riskLevel = "low";
  } else {
    riskLevel = "insufficient_data";
    limitation =
      "The available history is not strong enough to support a reliable risk classification.";
  }

  if (checks.size === 0) {
    checks.add(
      "Run the deployment smoke tests and verify application health after release.",
    );
  }
  if (riskLevel === "high") {
    checks.add("Require a human release review before production deployment.");
  }

  return {
    risk_level: riskLevel,
    historical_failure_rate: historicalFailureRate,
    risk_factors: factors,
    changed_file_groups: groups,
    recommended_checks: [...checks],
    limitation,
  };
}
