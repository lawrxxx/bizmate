process.loadEnvFile(".env.local");
for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "STELLAR_RPC_URL"]) {
  if (!process.env[k]?.startsWith("http://localhost")) throw new Error(`Integration tests only run against local services. Check ${k}`);
}
