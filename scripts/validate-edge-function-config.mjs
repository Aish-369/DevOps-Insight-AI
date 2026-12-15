const configPath = new URL("../supabase/config.toml", import.meta.url);
const config = await Deno.readTextFile(configPath);

for (const functionName of ["assess-deployment-risk", "verify-fix"]) {
  const section = new RegExp(
    String.raw`\\[functions\\.${functionName}\\]\\s*\\r?\\n\\s*verify_jwt\\s*=\\s*false(?:\\s|$)`,
  );
  if (!section.test(config)) {
    throw new Error(`Function ${functionName} must disable gateway JWT verification and authenticate in its handler.`);
  }
}

console.log("New Edge Function auth configuration passed.");
