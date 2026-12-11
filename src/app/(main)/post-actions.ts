"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { CAPTION_MAX, postPathOk } from "@/lib/posts";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const Visibility = z.enum(["public", "linked"]);
const Caption = z.string().max(CAPTION_MAX);

/** Called after the browser uploaded the resized photo to posts/<user id>/... */
export async function createPost(input: { path: string; caption: string; visibility: string }): Promise<Result<string>> {
  const me = await requireOnboarded();
  const vis = Visibility.safeParse(input.visibility);
  const cap = Caption.safeParse(input.caption ?? "");
  const supabase = await createClient();
  if (!postPathOk(me.id, input.path)) return { ok: false, error: "Couldn't share that. Try again." };
  if (!vis.success || !cap.success) {
    await supabase.storage.from("posts").remove([input.path]);
    return { ok: false, error: cap.success ? "Couldn't share that. Try again." : `Keep the caption under ${CAPTION_MAX} characters.` };
  }
  const { data, error } = await supabase
    .from("posts")
    .insert({ author_id: me.id, image_path: input.path, caption: cap.data, visibility: vis.data })
    .select("id")
    .single();
  if (error) {
    await supabase.storage.from("posts").remove([input.path]);
    if (error.hint === "post_daily_limit") return { ok: false, error: "You can share 10 posts a day. Try again tomorrow." };
    return { ok: false, error: "Couldn't share that. Try again." };
  }
  refresh();
  return { ok: true, data: data.id as string };
}

export async function updatePost(input: { id: string; caption: string; visibility: string }): Promise<Result> {
  const me = await requireOnboarded();
  const id = z.uuid().safeParse(input.id);
  const vis = Visibility.safeParse(input.visibility);
  const cap = Caption.safeParse(input.caption ?? "");
  if (!id.success || !vis.success) return { ok: false, error: "Couldn't save. Try again." };
  if (!cap.success) return { ok: false, error: `Keep the caption under ${CAPTION_MAX} characters.` };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("posts")
    .update({ caption: cap.data, visibility: vis.data })
    .eq("id", id.data)
    .eq("author_id", me.id)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "Couldn't save. Try again." };
  refresh();
  return { ok: true };
}

export async function deletePost(postId: string): Promise<Result> {
  const me = await requireOnboarded();
  const id = z.uuid().safeParse(postId);
  if (!id.success) return { ok: false, error: "Couldn't delete. Try again." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("posts")
    .delete()
    .eq("id", id.data)
    .eq("author_id", me.id)
    .select("image_path");
  if (error || !data?.length) return { ok: false, error: "Couldn't delete. Try again." };
  await supabase.storage.from("posts").remove(data.map((r) => r.image_path as string));
  refresh();
  return { ok: true };
}
