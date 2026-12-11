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

export const getMyProfile = cache(async (): Promise<MyProfile | null> => {
  const user = await getSessionUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select(
      "id, display_name, student_id, id_verification, branch_code, hostel_id, room_number, cgpa, hometown, birthday, photo_path, onboarded_at, status",
    )
    .eq("id", user.id)
    .maybeSingle();
  return (data as MyProfile | null) ?? null;
});

/** For pages inside the app: signed in and onboarded, or sent to the right place. */
export async function requireOnboarded(): Promise<MyProfile> {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (!profile.onboarded_at) redirect("/onboarding");
  return profile;
}

export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}
