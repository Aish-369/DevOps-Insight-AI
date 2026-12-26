export interface FailureAnalysis {
  category: string;
  cause: string;
  fix_steps: string[];
  evidence: string[];
  confidence: "high" | "medium" | "low";
}

interface DiagnosticRule {
  pattern: RegExp;
  category: string;
  cause: string;
  fixSteps: string[];
}

const DEPENDENCY_AUDIT_RULE: DiagnosticRule = {
  // Require real npm audit report context before interpreting advisory IDs.
  // This prevents source-code snippets (for example, regex literals printed by
  // deno fmt) from being mistaken for installed vulnerable dependencies.
  pattern:
    /\b(?:GHSA-[a-z0-9-]+|CVE-\d{4}-\d+)\b|node-semver has .*ReDoS|found \d+ .*severity vulnerabilit/i,
  category: "dependency-vulnerability",
  cause:
    "The dependency audit identified a known security advisory affecting an installed package. This is a dependency security risk, not a compilation failure.",
  fixSteps: [
    "Review the advisory and affected dependency path, then apply the compatible remediation with npm audit fix (do not use --force).",
    "Inspect the lockfile diff, rerun npm audit and the full test/build checks, and confirm the vulnerable version is no longer installed.",
  ],
};

function findDependencyAuditEvidence(logs: string): string | null {
  const hasAuditReport = /^\s*#?\s*npm audit report\s*$/im.test(logs) ||
    /^\s*npm ERR! audit\b/im.test(logs);
  if (!hasAuditReport) return null;
  return findEvidenceMatch(logs, DEPENDENCY_AUDIT_RULE.pattern)?.line ?? null;
}

const RULES: DiagnosticRule[] = [
  {
    pattern: /npm ERR! code ERESOLVE|unable to resolve dependency tree/i,
    category: "dependency-conflict",
    cause:
      "The package manager could not resolve compatible dependency versions.",
    fixSteps: [
      "Review the conflicting package versions in package.json and the lockfile.",
      "Reproduce with the repository's documented Node.js and npm versions before changing dependencies.",
    ],
  },
  {
    pattern: /Cannot find module|Module not found|ERR_MODULE_NOT_FOUND/i,
    category: "missing-module",
    cause: "The build or test process could not resolve a required module.",
    fixSteps: [
      "Confirm the module is declared in the correct dependencies section.",
      "Check import path casing and ensure the lockfile is in sync.",
    ],
  },
  {
    pattern: /error TS\d+:/i,
    category: "typescript",
    cause: "The TypeScript compiler reported a type or compilation error.",
    fixSteps: [
      "Open the first TypeScript diagnostic and inspect the referenced file and line.",
      "Correct the type or source issue, then rerun the same typecheck command.",
    ],
  },
  {
    pattern: /ESLint .*error|\berror\s+[\w-]+\s+.+\s+at\s+.+:\d+:\d+/i,
    category: "lint",
    cause: "The lint step reported a code-quality or rule violation.",
    fixSteps: [
      "Review the exact lint diagnostic and fix the source issue rather than disabling the rule globally.",
      "Rerun the repository's lint command.",
    ],
  },
  {
    pattern: /AssertionError|\b(failed|failing)\s+tests?\b|Tests? failed/i,
    category: "test-failure",
    cause: "A test assertion or test case failed.",
    fixSteps: [
      "Inspect the first failing test and its expected-versus-actual output.",
      "Reproduce the failure locally before changing implementation or test expectations.",
    ],
  },
  {
    pattern: /EACCES|permission denied|Operation not permitted/i,
    category: "permissions",
    cause: "The process was denied permission to access a resource.",
    fixSteps: [
      "Check the affected path's ownership and least-privilege permissions.",
      "Avoid running the workflow with elevated privileges unless the repository explicitly requires it.",
    ],
  },
  {
    pattern:
      /\bETIMEDOUT\b|\bECONNREFUSED\b|\bENOTFOUND\b|network timeout|socket hang up/i,
    category: "network",
    cause: "A network request failed or could not reach its destination.",
    fixSteps: [
      "Verify the target service URL and availability from the workflow environment.",
      "Check whether the failure is transient and use bounded retries only for safe idempotent requests.",
    ],
  },
  {
    pattern: /failed to solve|Dockerfile parse error|docker build failed/i,
    category: "docker-build",
    cause: "The container image build failed.",
    fixSteps: [
      "Inspect the first Docker build error and the corresponding Dockerfile instruction.",
      "Reproduce the build with the same build context and arguments before changing the image.",
    ],
  },
  {
    pattern: /ModuleNotFoundError|ImportError:|No module named/i,
    category: "python-import",
    cause: "Python could not import a required module.",
    fixSteps: [
      "Check the exact interpreter and virtual environment used by the failing workflow step.",
      "Add the missing package to the project's dependency manifest and install from the locked dependency set.",
    ],
  },
  {
    pattern:
      /SyntaxError:|IndentationError:|NameError:|Traceback \(most recent call last\)/i,
    category: "python-runtime",
    cause: "A Python source or runtime exception stopped the workflow.",
    fixSteps: [
      "Use the traceback's final exception and first project-owned file/line as the starting point.",
      "Reproduce with the same Python version and command, then add a regression test for the failing path.",
    ],
  },
  {
    pattern: /error CS\d{4}:|error MSB\d{4}:|Build FAILED/i,
    category: "dotnet-build",
    cause: ".NET compilation or MSBuild reported a build error.",
    fixSteps: [
      "Open the CS/MSB diagnostic and inspect the exact project file and line reported by the compiler.",
      "Check target framework, SDK version and package references, then rerun the failing dotnet command.",
    ],
  },
  {
    pattern: /error\[E\d{4}\]|could not compile .* due to previous error/i,
    category: "rust-build",
    cause: "The Rust compiler reported a source or type error.",
    fixSteps: [
      "Inspect the rustc error code and source span shown immediately above the final build failure.",
      "Apply the compiler's suggested type or ownership correction and rerun cargo test or cargo check.",
    ],
  },
  {
    pattern:
      /undefined: [\w.]+|cannot find module providing package|go: updates to go\.mod needed/i,
    category: "go-build",
    cause:
      "The Go compiler or module resolver could not resolve a symbol or dependency.",
    fixSteps: [
      "Check the package import path, module name and the exact symbol named in the compiler output.",
      "Run go mod tidy and the same go test/go build command using the workflow's Go version.",
    ],
  },
  {
    pattern:
      /error: cannot find symbol|Could not find or load main class|Execution failed for task|BUILD FAILURE/i,
    category: "java-build",
    cause:
      "The Java compiler or build tool could not compile or execute the project.",
    fixSteps: [
      "Inspect the first javac/Gradle/Maven diagnostic and its source file or task name.",
      "Verify the JDK version, dependency declarations and build configuration before rerunning the same task.",
    ],
  },
  {
    pattern:
      /Invalid workflow file|Unexpected value ['"][\w-]+['"]|Unrecognized named-value/i,
    category: "github-actions-config",
    cause:
      "GitHub Actions could not parse or evaluate the workflow configuration.",
    fixSteps: [
      "Open the workflow YAML file and inspect the line or expression identified by GitHub.",
      "Validate the workflow syntax, expression context and action input names before pushing again.",
    ],
  },
  {
    pattern:
      /secret .* not found|Required input .* not supplied|Input required and not supplied|environment variable .* (?:missing|not set)/i,
    category: "missing-configuration",
    cause:
      "A required secret, action input or environment variable is unavailable to the workflow.",
    fixSteps: [
      "Identify the exact missing secret/input name from the evidence and add it in the repository or environment settings.",
      "Check the workflow environment, secret scope and fork/PR restrictions; never print secret values in logs.",
    ],
  },
  {
    pattern:
      /JavaScript heap out of memory|FATAL ERROR: Reached heap limit|Allocation failed - JavaScript heap out of memory|java\.lang\.OutOfMemoryError|OOMKilled|out of memory: Killed process/i,
    category: "resource-exhaustion",
    cause:
      "The workflow process or runner exhausted available memory while building or testing.",
    fixSteps: [
      "Identify the failing process and peak-memory step; reduce unnecessary parallel jobs, workers or build concurrency first.",
      "Reproduce with the same runtime and workload, then tune bounded memory settings only when runner capacity and workload evidence justify it.",
    ],
  },
  {
    pattern:
      /The hosted runner has unexpectedly lost communication|Runner lost communication|The runner has received a shutdown signal|System\.IO\.IOException: The runner has received a shutdown signal/i,
    category: "runner-interruption",
    cause:
      "The hosted runner stopped communicating or received a shutdown signal before the workflow completed.",
    fixSteps: [
      "Check the GitHub Actions service status and runner/job timeline to distinguish a platform interruption from a workload failure.",
      "Retry only if the affected workflow steps are idempotent; preserve the original logs and compare the retry before changing source code.",
    ],
  },
  {
    pattern: /No space left on device|ENOSPC/i,
    category: "disk-space",
    cause:
      "The runner ran out of available disk space while executing the workflow.",
    fixSteps: [
      "Identify which build/cache/artifact directory consumed the runner storage.",
      "Remove unnecessary intermediate files or reduce artifact/cache retention, then rerun the job.",
    ],
  },
];

interface EvidenceMatch {
  line: string;
  lineIndex: number;
}

function findEvidenceMatch(
  logs: string,
  pattern: RegExp,
): EvidenceMatch | null {
  const lines = logs.split(/\r?\n/);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    pattern.lastIndex = 0;
    if (pattern.test(line)) {
      return { line: line.trim().slice(0, 500), lineIndex };
    }
  }
  return null;
}

/**
 * Deterministic, zero-provider-cost CI diagnostics. This is deliberately not
 * described as an LLM result: it only reports a cause when a known signature
 * is present in the redacted source logs.
 */
export function analyzeLogsWithRules(logs: string): FailureAnalysis {
  // Evaluate every known signature, then choose the earliest matching source
  // line. Rule declaration order is only a deterministic tie-breaker when
  // multiple signatures match the same line; it must not override log order.
  const candidates: Array<{
    lineIndex: number;
    rule: DiagnosticRule;
    evidence: string;
  }> = [];
  const dependencyEvidence = findDependencyAuditEvidence(logs);
  if (dependencyEvidence) {
    const match = findEvidenceMatch(logs, DEPENDENCY_AUDIT_RULE.pattern);
    if (match) {
      candidates.push({
        lineIndex: match.lineIndex,
        rule: DEPENDENCY_AUDIT_RULE,
        evidence: dependencyEvidence,
      });
    }
  }

  for (const rule of RULES) {
    const match = findEvidenceMatch(logs, rule.pattern);
    if (match) {
      candidates.push({
        lineIndex: match.lineIndex,
        rule,
        evidence: match.line,
      });
    }
  }

  candidates.sort((left, right) => left.lineIndex - right.lineIndex);
  const selected = candidates[0];
  if (selected) {
    // Keep the earliest signature as the primary diagnosis, but preserve a
    // small set of distinct corroborating log lines for downstream review.
    // Multiple signatures do not automatically increase confidence.
    const seenLines = new Set<number>();
    const corroboratingEvidence = candidates
      .filter((candidate) => {
        if (seenLines.has(candidate.lineIndex)) return false;
        seenLines.add(candidate.lineIndex);
        return true;
      })
      .slice(0, 5)
      .map((candidate) => candidate.evidence);

    return {
      category: selected.rule.category,
      cause: selected.rule.cause,
      fix_steps: [...selected.rule.fixSteps],
      evidence: corroboratingEvidence,
      confidence: "medium",
    };
  }

  return {
    category: "unknown",
    cause:
      "No known failure signature was detected. The logs need manual review; no root cause can be asserted safely.",
    fix_steps: [
      "Open the failed job in GitHub Actions and inspect the earliest error preceding the final failure summary.",
      "Review the surrounding log context and rerun only after identifying a safe, testable correction.",
    ],
    evidence: [],
    confidence: "low",
  };
}
