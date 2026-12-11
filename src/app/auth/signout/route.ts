import { NextResponse, type NextRequest } from "next/server";
import { getMyProfile } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

/**
 * Breaks the sign-in loop for an account that has no usable profile: signs
 * out and shows the reason on /login. Anyone with a working profile is sent
 * home instead, so a link to this URL cannot sign people out.
 */
export async function GET(request: NextRequest) {
  const profile = await getMyProfile().catch(() => null);
  if (profile) return NextResponse.redirect(new URL("/", request.nextUrl.origin));
  const supabase = await createClient();
  await supabase.auth.signOut();
  const dest = new URL("/login", request.nextUrl.origin);
  dest.searchParams.set("error", "account");
  return NextResponse.redirect(dest);
}
