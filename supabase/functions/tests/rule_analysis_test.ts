import { assertEquals } from "@std/assert";
import { analyzeLogsWithRules } from "../_shared/rule-analysis.ts";

Deno.test("rule analysis identifies npm dependency resolution failures with exact evidence", () => {
  const analysis = analyzeLogsWithRules(
    "Installing packages\nnpm ERR! code ERESOLVE\nBuild failed",
  );
  assertEquals(analysis.category, "dependency-conflict");
  assertEquals(analysis.evidence, [
    "npm ERR! code ERESOLVE",
    "Build failed",
  ]);
  assertEquals(analysis.confidence, "medium");
  assertEquals(analysis.fix_steps.length, 2);
});

Deno.test("rule analysis identifies TypeScript compiler diagnostics", () => {
  const analysis = analyzeLogsWithRules(
    "Checking types\nsrc/app.ts(12,4): error TS2322: Type mismatch",
  );
  assertEquals(analysis.category, "typescript");
  assertEquals(
    analysis.evidence,
    ["src/app.ts(12,4): error TS2322: Type mismatch"],
  );
});

Deno.test("rule analysis identifies missing modules", () => {
  const analysis = analyzeLogsWithRules(
    "Build started\nError: Cannot find module 'missing-package'",
  );
  assertEquals(analysis.category, "missing-module");
  assertEquals(analysis.evidence.length, 1);
});

Deno.test("rule analysis identifies lint failures", () => {
  const analysis = analyzeLogsWithRules(
    "Lint started\nESLint src/app.ts error",
  );
  assertEquals(analysis.category, "lint");
  assertEquals(analysis.evidence, ["ESLint src/app.ts error"]);
});

Deno.test("rule analysis identifies test assertion failures", () => {
  const analysis = analyzeLogsWithRules(
    "Running tests\nAssertionError: expected true to equal false",
  );
  assertEquals(analysis.category, "test-failure");
  assertEquals(
    analysis.evidence,
    ["AssertionError: expected true to equal false"],
  );
});

Deno.test("rule analysis identifies permission failures", () => {
  const analysis = analyzeLogsWithRules(
    "Deploying artifact\nEACCES: permission denied, open '/app/file'",
  );
  assertEquals(analysis.category, "permissions");
  assertEquals(
    analysis.evidence,
    ["EACCES: permission denied, open '/app/file'"],
  );
});

Deno.test("rule analysis identifies network failures", () => {
  const analysis = analyzeLogsWithRules(
    "Connecting to service\nError: ETIMEDOUT",
  );
  assertEquals(analysis.category, "network");
  assertEquals(analysis.evidence, ["Error: ETIMEDOUT"]);
});

Deno.test("rule analysis identifies Docker build failures", () => {
  const analysis = analyzeLogsWithRules(
    'Building image\nfailed to solve: process "/bin/sh" did not complete',
  );
  assertEquals(analysis.category, "docker-build");
  assertEquals(
    analysis.evidence,
    ['failed to solve: process "/bin/sh" did not complete'],
  );
});

Deno.test("rule analysis does not invent a cause when no known signature exists", () => {
  const analysis = analyzeLogsWithRules(
    "Starting workflow\nStep failed\nProcess completed with exit code 1",
  );
  assertEquals(analysis.category, "unknown");
  assertEquals(analysis.evidence, []);
  assertEquals(analysis.confidence, "low");
  assertEquals(analysis.fix_steps.length, 2);
});

Deno.test("rule analysis limits evidence to one bounded source line", () => {
  const longLine = "npm ERR! code ERESOLVE " + "x".repeat(800);
  const analysis = analyzeLogsWithRules(longLine);
  assertEquals(analysis.evidence.length, 1);
  assertEquals(analysis.evidence[0].length, 500);
});

Deno.test("rule analysis identifies Python missing-module failures", () => {
  const analysis = analyzeLogsWithRules(
    "Traceback\nModuleNotFoundError: No module named 'requests'",
  );
  assertEquals(analysis.category, "python-import");
  assertEquals(analysis.evidence, [
    "ModuleNotFoundError: No module named 'requests'",
  ]);
});

Deno.test(
  "rule analysis identifies .NET compiler diagnostics with file and line evidence",
  () => {
    const line =
      "src/App.cs(18,9): error CS0103: The name 'missing' does not exist";
    const analysis = analyzeLogsWithRules(line);
    assertEquals(analysis.category, "dotnet-build");
    assertEquals(analysis.evidence, [line]);
  },
);

Deno.test("rule analysis identifies Rust compiler error codes", () => {
  const analysis = analyzeLogsWithRules("error[E0308]: mismatched types");
  assertEquals(analysis.category, "rust-build");
  assertEquals(analysis.evidence, ["error[E0308]: mismatched types"]);
});

Deno.test("rule analysis identifies Go unresolved symbols", () => {
  const analysis = analyzeLogsWithRules(
    "main.go:12:2: undefined: missingFunction",
  );
  assertEquals(analysis.category, "go-build");
  assertEquals(analysis.evidence, [
    "main.go:12:2: undefined: missingFunction",
  ]);
});

Deno.test(
  "rule analysis identifies GitHub Actions workflow configuration errors",
  () => {
    const analysis = analyzeLogsWithRules(
      "Invalid workflow file: .github/workflows/ci.yml#L12",
    );
    assertEquals(analysis.category, "github-actions-config");
    assertEquals(analysis.evidence, [
      "Invalid workflow file: .github/workflows/ci.yml#L12",
    ]);
  },
);

Deno.test(
  "rule analysis identifies missing workflow secrets without exposing secret values",
  () => {
    const analysis = analyzeLogsWithRules(
      "Error: Input required and not supplied: DEPLOY_TOKEN",
    );
    assertEquals(analysis.category, "missing-configuration");
    assertEquals(analysis.evidence, [
      "Error: Input required and not supplied: DEPLOY_TOKEN",
    ]);
  },
);

Deno.test(
  "rule analysis retains corroborating signatures while keeping the earliest cause primary",
  () => {
    const first = "src/app.ts: error TS2322: Type mismatch";
    const second =
      "FATAL ERROR: Reached heap limit - JavaScript heap out of memory";
    const third = "write /tmp/cache: no space left on device";
    const analysis = analyzeLogsWithRules([
      "Build started",
      first,
      second,
      third,
      second,
    ].join("\n"));

    assertEquals(analysis.category, "typescript");
    assertEquals(analysis.evidence, [first, second, third]);
    assertEquals(analysis.confidence, "medium");
    assertEquals(
      analysis.fix_steps.some((step) => /TypeScript/i.test(step)),
      true,
    );
  },
);

Deno.test(
  "rule analysis caps corroborating evidence and deduplicates repeated signatures",
  () => {
    const logs = [
      "error TS2322: first type mismatch",
      "error TS2339: second type mismatch",
      "error TS2345: third type mismatch",
      "error TS2304: fourth type mismatch",
      "error TS2769: fifth type mismatch",
      "error TS7006: sixth type mismatch",
      "error TS7005: seventh type mismatch",
    ].join("\n");
    const analysis = analyzeLogsWithRules(logs);
    assertEquals(analysis.category, "typescript");
    assertEquals(analysis.evidence.length, 5);
    assertEquals(new Set(analysis.evidence).size, 5);
  },
);

Deno.test(
  "rule analysis selects the earliest causal signature in source-log order",
  () => {
    const analysis = analyzeLogsWithRules([
      "Checking source",
      "src/app.ts: error TS2322: Type mismatch",
      "npm audit report",
      "semver  6.0.0 - 6.3.1",
      "Severity: moderate",
      "node-semver has Regular Expression Denial of Service (ReDoS) - GHSA-rfgr-cjwv-66j6",
    ].join("\n"));
    assertEquals(analysis.category, "typescript");
    assertEquals(analysis.evidence, [
      "src/app.ts: error TS2322: Type mismatch",
      "node-semver has Regular Expression Denial of Service (ReDoS) - GHSA-rfgr-cjwv-66j6",
    ]);
  },
);

Deno.test("rule analysis identifies JavaScript and JVM memory exhaustion", () => {
  for (
    const line of [
      "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory",
      "java.lang.OutOfMemoryError: Java heap space",
      "OOMKilled",
    ]
  ) {
    const analysis = analyzeLogsWithRules(line);
    assertEquals(analysis.category, "resource-exhaustion");
    assertEquals(analysis.evidence, [line]);
    assertEquals(analysis.confidence, "medium");
  }
});

Deno.test(
  "resource exhaustion guidance prioritizes bounded diagnosis over blind memory increases",
  () => {
    const analysis = analyzeLogsWithRules(
      "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory",
    );
    assertEquals(
      analysis.fix_steps.some((step) =>
        /reduce unnecessary parallel/i.test(step)
      ),
      true,
    );
    assertEquals(
      analysis.fix_steps.some((step) =>
        /increase memory|disable limits/i.test(step)
      ),
      false,
    );
  },
);

Deno.test(
  "rule analysis identifies hosted runner interruption without claiming a code defect",
  () => {
    const line = "The hosted runner has unexpectedly lost communication.";
    const analysis = analyzeLogsWithRules(line);
    assertEquals(analysis.category, "runner-interruption");
    assertEquals(analysis.evidence, [line]);
    assertEquals(analysis.confidence, "medium");
  },
);

Deno.test("rule analysis identifies runner disk exhaustion", () => {
  const analysis = analyzeLogsWithRules(
    "write /tmp/cache: no space left on device",
  );
  assertEquals(analysis.category, "disk-space");
  assertEquals(analysis.evidence, [
    "write /tmp/cache: no space left on device",
  ]);
});

Deno.test("rule analysis identifies npm audit security advisories with exact evidence", () => {
  const advisory =
    "node-semver has Regular Expression Denial of Service (ReDoS) in range parsing - https://github.com/advisories/GHSA-rfgr-cjwv-66j6";
  const analysis = analyzeLogsWithRules(
    "npm audit report\nsemver  6.0.0 - 6.3.1\nSeverity: moderate\n" +
      advisory +
      "\nfix available via npm audit fix",
  );
  assertEquals(analysis.category, "dependency-vulnerability");
  assertEquals(analysis.evidence, [advisory]);
  assertEquals(analysis.confidence, "medium");
  assertEquals(analysis.fix_steps.length, 2);
  assertEquals(
    analysis.fix_steps.some((step) => step.includes("npm audit fix --force")),
    false,
  );
  assertEquals(
    analysis.fix_steps.some((step) => step.includes("do not use --force")),
    true,
  );
});

Deno.test("source-code regex snippets do not trigger dependency vulnerability diagnosis", () => {
  const logs = [
    "Check formatting",
    "18 | -    pattern: /\\bGHSA-[a-z0-9-]+\\b|\\bCVE-\\d{4}-\\d+\\b|npm audit.*(?:vulnerabilit|security advisory)/i,",
    "error: Formatting issues found in 1 file",
  ].join("\n");

  const analysis = analyzeLogsWithRules(logs);
  assertEquals(analysis.category, "unknown");
  assertEquals(analysis.confidence, "low");
  assertEquals(analysis.evidence, []);
});

Deno.test("npm audit report advisory is classified as a dependency vulnerability", () => {
  const logs = [
    "npm audit report",
    "semver  6.0.0 - 6.3.1",
    "Severity: moderate",
    "node-semver has Regular Expression Denial of Service (ReDoS) in range parsing - https://github.com/advisories/GHSA-rfgr-cjwv-66j6",
    "fix available via npm audit fix",
  ].join("\n");

  const analysis = analyzeLogsWithRules(logs);
  assertEquals(analysis.category, "dependency-vulnerability");
  assertEquals(analysis.confidence, "medium");
  assertEquals(analysis.evidence.length, 1);
});
