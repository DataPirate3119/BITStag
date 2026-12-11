"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { WANTED_CATEGORIES } from "@/lib/social";

type Result = { ok: true } | { ok: false; error: string };

const GENERIC = "That didn't work. Try again.";
const OFF = "This isn't switched on right now.";
const uuid = z.uuid();

const HINTS: Record<string, string> = {
  wanted_language: "Please keep it friendly. Your post has a word we don't allow.",
  wanted_active_limit: "You can have 2 live Wanted posts at a time. Remove one first.",
  wanted_daily_limit: "You can post 5 Wanted posts a day. Try again tomorrow.",
  wanted_interest_limit: "You can say you're interested 30 times a day. Try again tomorrow.",
};

function fail(error: { code?: string; hint?: string | null } | null): Result {
  if (error?.hint && HINTS[error.hint]) return { ok: false, error: HINTS[error.hint] };
  if (error?.code === "42501") return { ok: false, error: OFF };
  return { ok: false, error: GENERIC };
}

/** Check in at a campus place for 2 hours (replaces any current check-in). */
export async function checkIn(place: string, openToMeet: boolean): Promise<Result> {
  if (!/^[a-z0-9_]{1,40}$/.test(place)) return { ok: false, error: "Pick a place." };
  const me = await requireOnboarded();
  const supabase = await createClient();
  const values = { place_id: place, open_to_meet: openToMeet === true };
  const { data, error } = await supabase.from("checkins").update(values).eq("user_id", me.id).select("user_id");
  if (error) return fail(error);
  if (!data || data.length === 0) {
    const { error: insertError } = await supabase.from("checkins").insert({ user_id: me.id, ...values });
    if (insertError) return fail(insertError);
  }
  refresh();
  return { ok: true };
}

export async function clearCheckin(): Promise<Result> {
  const me = await requireOnboarded();
  const supabase = await createClient();
  const { error } = await supabase.from("checkins").delete().eq("user_id", me.id);
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

const wantedSchema = z.object({
  category: z.enum(WANTED_CATEGORIES.map((c) => c.id) as [string, ...string[]]),
  body: z.string().trim().min(1, "Write what you're looking for.").max(140, "Keep it under 140 characters."),
  hours: z.union([z.literal(2), z.literal(24)]),
});

export async function postWanted(input: { category: string; body: string; hours: number }): Promise<Result> {
  const parsed = wantedSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? GENERIC };
  const me = await requireOnboarded();
  const supabase = await createClient();
  const { error } = await supabase.from("wanted_posts").insert({
    author_id: me.id,
    category: parsed.data.category,
    body: parsed.data.body,
    duration_hours: parsed.data.hours,
  });
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

export async function deleteWanted(id: string): Promise<Result> {
  if (!uuid.safeParse(id).success) return { ok: false, error: GENERIC };
  const me = await requireOnboarded();
  const supabase = await createClient();
  const { error } = await supabase.from("wanted_posts").delete().eq("id", id).eq("author_id", me.id);
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

/** "I'm interested" (on) or withdraw a pending interest (off). */
export async function setWantedInterest(post: string, on: boolean): Promise<Result> {
  if (!uuid.safeParse(post).success) return { ok: false, error: GENERIC };
  const me = await requireOnboarded();
  const supabase = await createClient();
  const { error } = on
    ? await supabase.from("wanted_interests").insert({ post_id: post, user_id: me.id })
    : await supabase.from("wanted_interests").delete().eq("post_id", post).eq("user_id", me.id);
  if (error) return error.code === "23505" ? { ok: true } : fail(error);
  refresh();
  return { ok: true };
}

export async function decideWantedInterest(post: string, user: string, accept: boolean): Promise<Result> {
  if (!uuid.safeParse(post).success || !uuid.safeParse(user).success) return { ok: false, error: GENERIC };
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("decide_wanted_interest", { p_post: post, p_user: user, p_accept: accept === true });
  if (error) return fail(error);
  if (!(data as { ok?: boolean } | null)?.ok) return { ok: false, error: "That post or request isn't open any more." };
  refresh();
  return { ok: true };
}
