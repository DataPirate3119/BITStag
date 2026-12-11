import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { MyProfile } from "@/lib/session";
import type { VisibilityMap } from "@/lib/profile-fields";

export type EditorData = Awaited<ReturnType<typeof loadEditorData>>;

/** Everything the profile editor needs, for the signed-in user only (RLS enforces that). */
export async function loadEditorData(profile: MyProfile) {
  const supabase = await createClient();
  const [vis, tags, openTo, prompts, affiliations, branches, hostels, chips, boards, photo] = await Promise.all([
    supabase.from("profile_visibility").select("*").eq("user_id", profile.id).single(),
    supabase.from("profile_tags").select("id, kind, tag").eq("user_id", profile.id).order("created_at"),
    supabase.from("profile_open_to").select("chip_id").eq("user_id", profile.id),
    supabase.from("profile_prompts").select("position, body").eq("user_id", profile.id).order("position"),
    supabase.from("profile_affiliations").select("board_id, source, boards(name, short_name, type)").eq("user_id", profile.id),
    supabase.from("branches").select("code, name").order("sort_order"),
    supabase.from("hostels").select("id, name").order("name"),
    supabase.from("open_to_chips").select("id, label").order("sort_order"),
    supabase.from("boards").select("id, name, short_name, type").order("name"),
    profile.photo_path
      ? supabase.storage.from("avatars").createSignedUrl(profile.photo_path, 60 * 60)
      : Promise.resolve({ data: null }),
  ]);

  type BoardRef = { name: string; short_name: string | null; type: "club" | "department" };
  return {
    visibility: vis.data as VisibilityMap & { user_id: string },
    tags: (tags.data ?? []) as { id: string; kind: "hobby" | "sport"; tag: string }[],
    openTo: (openTo.data ?? []).map((r) => r.chip_id as string),
    prompts: (prompts.data ?? []) as { position: number; body: string }[],
    affiliations: (affiliations.data ?? []).map((a) => ({
      boardId: a.board_id as string,
      source: a.source as "manual" | "membership",
      board: a.boards as unknown as BoardRef,
    })),
    branches: (branches.data ?? []) as { code: string; name: string }[],
    hostels: (hostels.data ?? []) as { id: string; name: string }[],
    chips: (chips.data ?? []) as { id: string; label: string }[],
    boards: (boards.data ?? []) as ({ id: string } & BoardRef)[],
    photoUrl: (photo.data as { signedUrl?: string } | null)?.signedUrl ?? null,
  };
}
