import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Visibility = "public" | "linked";

export type MyProfile = {
  id: string;
  display_name: string;
  student_id: string | null;
  id_verification: "self_asserted" | "verified" | "pending_review" | "mismatch";
  branch_code: string | null;
  hostel_id: string | null;
  room_number: string | null;
  cgpa: number | null;
  hometown: string | null;
  birthday: string | null;
  photo_path: string | null;
  onboarded_at: string | null;
  status: "active" | "pending_review" | "suspended";
};

/** The signed-in user's id and email, verified from the JWT. Null when signed out. */
export const getSessionUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  return { id: claims.sub as string, email: (claims.email as string | undefined) ?? null };
});

const PROFILE_COLUMNS =
  "id, display_name, student_id, id_verification, branch_code, hostel_id, room_number, cgpa, hometown, birthday, photo_path, onboarded_at, status";

/**
 * The signed-in user's own profile. Null when signed out, or when the account
 * has no profile and one cannot be created (not an allowed domain).
 * Throws on a database error, so a failed read shows an error page instead of
 * sending the user round the sign-in redirects.
 */
export const getMyProfile = cache(async (): Promise<MyProfile | null> => {
  const user = await getSessionUser();
  if (!user) return null;
  const supabase = await createClient();
  const read = () => supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", user.id).maybeSingle();
  let { data, error } = await read();
  if (error) failed("profile read", error);
  if (!data) {
    // Accounts made before the database was set up have no profile row yet.
    const { data: repaired, error: rpcError } = await supabase.rpc("ensure_my_profile");
    if (rpcError) failed("profile repair", rpcError);
    if (repaired !== true) return null;
    ({ data, error } = await read());
    if (error) failed("profile re-read", error);
  }
  return (data as MyProfile | null) ?? null;
});

/** Log the real database error (it reaches the server logs only), then throw. */
function failed(step: string, error: { message?: string; code?: string; details?: string; hint?: string }): never {
  console.error(`[session] ${step} failed`, {
    message: error.message,
    code: error.code,
    details: error.details,
    hint: error.hint,
  });
  throw new Error("Could not load your profile");
}

/**
 * Where to go when there is no usable profile. Signed out: /login. Signed in
 * without a profile: sign out first, because a signed-in visit to /login is
 * sent home again, which would loop.
 */
export async function noProfileRedirect() {
  return (await getSessionUser()) ? "/auth/signout?error=account" : "/login";
}

/** For pages inside the app: signed in and onboarded, or sent to the right place. */
export async function requireOnboarded(): Promise<MyProfile> {
  const profile = await getMyProfile();
  if (!profile) redirect(await noProfileRedirect());
  if (!profile.onboarded_at) redirect("/onboarding");
  return profile;
}

export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}
