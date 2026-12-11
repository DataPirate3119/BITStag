"use server";

import { refresh } from "next/cache";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

/** Opt in to (or out of) the fest "I'm here" badge. */
export async function setFestHere(on: boolean): Promise<{ ok: boolean; error?: string }> {
  const me = await requireOnboarded();
  const supabase = await createClient();
  const { error } = on
    ? await supabase.from("fest_badges").insert({ user_id: me.id })
    : await supabase.from("fest_badges").delete().eq("user_id", me.id);
  if (error && error.code !== "23505") return { ok: false, error: "The fest isn't on right now." };
  refresh();
  return { ok: true };
}
