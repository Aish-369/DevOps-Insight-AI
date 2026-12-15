const configPath = new URL("../supabase/config.toml", import.meta.url);
const config = await Deno.readTextFile(configPath);

for (const functionName of ["assess-deployment-risk", "verify-fix"]) {
  const marker = "[functions." + functionName + "]";
  const start = config.indexOf(marker);
  if (start < 0) {
    throw new Error("Function " + functionName + " is missing from supabase/config.toml.");
  }

  const tail = config.slice(start + marker.length);
  const nextSection = tail.search(/^\[/m);
  const section = nextSection < 0 ? tail : tail.slice(0, nextSection);

  if (!/^\s*verify_jwt\s*=\s*false\s*$/m.test(section)) {
    throw new Error("Function " + functionName + " must disable gateway JWT verification and authenticate in its handler.");
  }
}

console.log("New Edge Function auth configuration passed.");
