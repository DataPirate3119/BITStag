"use server";

import { refresh } from "next/cache";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

/** Show or hide one of my badges on my profile. */
export async function setBadgeShown(badge: string, shown: boolean): Promise<{ ok: boolean; error?: string }> {
  if (!/^[a-z_]{1,40}$/.test(badge)) return { ok: false, error: "That didn't work." };
  const me = await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("user_badges")
    .update({ shown: shown === true })
    .eq("user_id", me.id)
    .eq("badge_id", badge)
    .select("badge_id");
  if (error || !data?.length) return { ok: false, error: "That didn't work. Try again." };
  refresh();
  return { ok: true };
}
