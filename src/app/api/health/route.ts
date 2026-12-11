import { NextResponse } from "next/server";
import { connection } from "next/server";
import { publicEnv } from "@/lib/env";
import { EXPECTED_SCHEMA_VERSION } from "@/lib/schema-version";

/**
 * Health check for the automatic post-deploy test. Reports whether the
 * database is reachable and has the schema this build expects. Returns only
 * version strings, never user data.
 */
export async function GET() {
  await connection();
  let database: string | null = null;
  let reachable = false;
  try {
    const res = await fetch(`${publicEnv.supabaseUrl()}/rest/v1/rpc/schema_version`, {
      method: "POST",
      headers: {
        apikey: publicEnv.supabaseAnonKey(),
        "content-type": "application/json",
      },
      body: "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    reachable = res.status < 500;
    if (res.ok) database = (await res.json()) as string | null;
  } catch {
    reachable = false;
  }
  const upToDate = database !== null && database >= EXPECTED_SCHEMA_VERSION;
  const body = {
    ok: reachable && upToDate,
    database_reachable: reachable,
    app_needs_schema: EXPECTED_SCHEMA_VERSION,
    database_schema: database,
    hint: !reachable
      ? "The database is not answering. Check the Supabase project and the Vercel environment variables."
      : upToDate
        ? undefined
        : "The database is behind this deploy. Run the 'Deploy database migrations' workflow for this environment.",
  };
  return NextResponse.json(body, { status: body.ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
