import { assertEquals } from "@std/assert";
import { assessDeploymentRisk } from "../_shared/deployment-risk.ts";

Deno.test("deployment risk requires a minimum history sample", () => {
  const result = assessDeploymentRisk({
    sampleSize: 4,
    failureCount: 0,
    flakyRunCount: 0,
    recentFailureCount: 0,
    changedFiles: [],
  });
  assertEquals(result.risk_level, "insufficient_data");
  assertEquals(result.historical_failure_rate, 0);
  assertEquals(result.limitation?.includes("five completed runs"), true);
});

Deno.test("deployment risk clamps invalid counters to the available sample", () => {
  const result = assessDeploymentRisk({
    sampleSize: 5,
    failureCount: 99,
    flakyRunCount: Number.NaN,
    recentFailureCount: 99,
    changedFiles: [],
  });
  assertEquals(result.historical_failure_rate, 1);
  assertEquals(result.risk_level, "high");
  assertEquals(
    result.risk_factors.some((item) => item.includes("99")),
    false,
  );
});

Deno.test("deployment risk identifies repeated workflow failures as high", () => {
  const result = assessDeploymentRisk({
    sampleSize: 10,
    failureCount: 4,
    flakyRunCount: 0,
    recentFailureCount: 3,
    changedFiles: [],
  });
  assertEquals(result.risk_level, "high");
  assertEquals(result.historical_failure_rate, 0.4);
});

Deno.test("deployment risk raises security and migration changes for review", () => {
  const result = assessDeploymentRisk({
    sampleSize: 12,
    failureCount: 2,
    flakyRunCount: 0,
    recentFailureCount: 1,
    changedFiles: [
      "supabase/migrations/20261214150000_schema.sql",
      "frontend/src/security/auth.ts",
    ],
  });
  assertEquals(result.risk_level, "high");
  assertEquals(result.changed_file_groups.includes("database_migration"), true);
  assertEquals(result.changed_file_groups.includes("security_access"), true);
  assertEquals(
    result.recommended_checks.some((item) => item.includes("RLS")),
    true,
  );
});

Deno.test("deployment risk reports medium for dependency changes or flaky history", () => {
  const result = assessDeploymentRisk({
    sampleSize: 10,
    failureCount: 1,
    flakyRunCount: 1,
    recentFailureCount: 1,
    changedFiles: ["frontend/package-lock.json"],
  });
  assertEquals(result.risk_level, "medium");
  assertEquals(result.changed_file_groups, ["dependency"]);
});

Deno.test("deployment risk only reports low with enough stable history", () => {
  const result = assessDeploymentRisk({
    sampleSize: 15,
    failureCount: 0,
    flakyRunCount: 0,
    recentFailureCount: 0,
    changedFiles: [],
  });
  assertEquals(result.risk_level, "low");
  assertEquals(result.historical_failure_rate, 0);
});

Deno.test("deployment risk recognizes CI and infrastructure changes", () => {
  const result = assessDeploymentRisk({
    sampleSize: 12,
    failureCount: 0,
    flakyRunCount: 0,
    recentFailureCount: 0,
    changedFiles: [
      ".github/workflows/deploy.yml",
      "infra/terraform/main.tf",
      "Dockerfile",
    ],
  });
  assertEquals(result.risk_level, "medium");
  assertEquals(result.changed_file_groups.includes("infrastructure_ci"), true);
  assertEquals(
    result.recommended_checks.some((item) => item.includes("workflow YAML")),
    true,
  );
});
