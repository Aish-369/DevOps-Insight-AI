import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = path.dirname(fileURLToPath(import.meta.url));

async function importTs(relativePath) {
  const source = await readFile(path.resolve(here, relativePath), "utf8");

  const js = ts.transpile(source, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
  });

  return import(
    `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
  );
}

const { getSafeInternalPath } = await importTs(
  "../src/lib/getSafeInternalPath.ts"
);

const origin = "https://dev-ops-insight-ai.vercel.app";
const fallback = "/dashboard";

const validCases = [
  ["/dashboard", "/dashboard"],
  ["/repositories", "/repositories"],
  ["/settings/account?tab=security", "/settings/account?tab=security"],
  ["/teams", "/teams"],
  ["/activity", "/activity"],
];

for (const [input, expected] of validCases) {
  assert.equal(
    getSafeInternalPath(input, origin),
    expected,
    `Expected valid route: ${input}`
  );
}

const invalidCases = [
  "//attacker.example/path",
  "https://attacker.example/dashboard",
  "/unknown-route",
  "/dashboard/../unknown",
  "/%2F%2Fattacker.example",
  "",
  null,
  undefined,
  "\\\\attacker.example\\path",
];

for (const input of invalidCases) {
  assert.equal(
    getSafeInternalPath(input, origin),
    fallback,
    `Unsafe redirect was not rejected: ${input}`
  );
}

const githubCallback =
  "/integrations/github/callback?installation_id=12345" +
  "&setup_action=install&state=" +
  "a".repeat(64);

assert.equal(
  getSafeInternalPath(githubCallback, origin),
  githubCallback
);

console.log("Authentication redirect boundary tests passed.");
console.log(`${validCases.length + invalidCases.length + 1} checks completed.`);
