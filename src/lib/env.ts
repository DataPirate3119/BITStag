/**
 * Environment variables.
 *
 * Only NEXT_PUBLIC_* values reach the browser, and the Supabase anon key is the
 * only secret-looking value allowed there (it is safe by design: RLS protects
 * the data). The service-role key must never be imported from client code.
 */
function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing environment variable ${name}. See .env.example and docs/setup.md.`);
  }
  return value;
}

export const publicEnv = {
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL),
  supabaseAnonKey: () => required("NEXT_PUBLIC_SUPABASE_ANON_KEY", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  appEnv: () => (process.env.NEXT_PUBLIC_APP_ENV ?? "development") as "development" | "staging" | "production",
};
