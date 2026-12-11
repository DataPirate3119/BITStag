import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/safe-redirect";

/**
 * Google sends people back here (through Supabase) with a one-time code.
 * Exchange it for a session, then continue. Accounts outside the allowed
 * domain are refused by the database trigger, which Supabase reports as an
 * error on this URL.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const next = safeNextPath(url.searchParams.get("next"));
  const loginWith = (reason: string) => {
    const dest = new URL("/login", url.origin);
    dest.searchParams.set("error", reason);
    return NextResponse.redirect(dest);
  };

  const providerError = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  if (providerError) {
    // The domain trigger's failure surfaces as a "Database error saving new user".
    return loginWith(/database error/i.test(providerError) ? "domain" : "signin");
  }

  const code = url.searchParams.get("code");
  if (!code) return loginWith("signin");

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return loginWith("signin");

  return NextResponse.redirect(new URL(next, url.origin));
}
