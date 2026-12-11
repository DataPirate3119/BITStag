"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/db-errors";
import { getSessionUser } from "@/lib/session";
import { VISIBILITY_FIELDS } from "@/lib/profile-fields";

export type ActionResult = { ok: true } | { ok: false; error: string };
export type FormState = { ok?: boolean; error?: string; fieldErrors?: Record<string, string> };

async function signedIn() {
  const user = await getSessionUser();
  if (!user) throw new Error("Not signed in");
  return { user, supabase: await createClient() };
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((v) => (v === "" ? null : v));

const basicsSchema = z.object({
  display_name: z.string().trim().min(1, "Add your name.").max(80, "Keep it under 80 characters."),
  branch_code: z.string().regex(/^[A-D][0-9A-Z]$/, "Pick your branch."),
  hostel_id: z
    .string()
    .regex(/^[a-z_]*$/)
    .transform((v) => (v === "" ? null : v)),
  room_number: optionalText(10),
  hometown: optionalText(80),
  cgpa: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 10), "CGPA is between 0 and 10."),
  birthday: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), "Pick a date.")
    .transform((v) => (v === "" ? null : v)),
});

export async function updateBasics(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = basicsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
    return { fieldErrors };
  }
  const { user, supabase } = await signedIn();
  const { error } = await supabase.from("profiles").update(parsed.data).eq("id", user.id);
  if (error) return { error: friendlyDbError(error) };
  refresh();
  return { ok: true };
}

const visibilitySchema = z.object({
  field: z.enum(VISIBILITY_FIELDS),
  value: z.enum(["public", "linked"]),
});

export async function setVisibility(field: string, value: string): Promise<ActionResult> {
  const parsed = visibilitySchema.safeParse({ field, value });
  if (!parsed.success) return { ok: false, error: "Unknown setting." };
  const { user, supabase } = await signedIn();
  const { error } = await supabase
    .from("profile_visibility")
    .update({ [parsed.data.field]: parsed.data.value })
    .eq("user_id", user.id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  refresh();
  return { ok: true };
}

export async function toggleOpenTo(chipId: string, on: boolean): Promise<ActionResult> {
  if (!/^[a-z_]+$/.test(chipId)) return { ok: false, error: "Unknown chip." };
  const { user, supabase } = await signedIn();
  const { error } = on
    ? await supabase.from("profile_open_to").insert({ user_id: user.id, chip_id: chipId })
    : await supabase.from("profile_open_to").delete().eq("user_id", user.id).eq("chip_id", chipId);
  if (error) {
    return { ok: false, error: error.code === "23514" ? "Pick up to 5." : friendlyDbError(error) };
  }
  refresh();
  return { ok: true };
}

export async function savePrompts(_prev: FormState, form: FormData): Promise<FormState> {
  const lines = [1, 2, 3].map((n) => String(form.get(`prompt${n}`) ?? "").trim());
  const fieldErrors: Record<string, string> = {};
  lines.forEach((l, i) => {
    if (l.length > 80) fieldErrors[`prompt${i + 1}`] = "Keep it under 80 characters.";
  });
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const { user, supabase } = await signedIn();
  const keep = lines.map((body, i) => ({ user_id: user.id, position: i + 1, body })).filter((r) => r.body !== "");
  const drop = lines.map((body, i) => ({ body, position: i + 1 })).filter((r) => r.body === "").map((r) => r.position);
  if (drop.length) {
    const { error } = await supabase.from("profile_prompts").delete().eq("user_id", user.id).in("position", drop);
    if (error) return { error: friendlyDbError(error) };
  }
  if (keep.length) {
    const { error } = await supabase.from("profile_prompts").upsert(keep, { onConflict: "user_id,position" });
    if (error) return { error: friendlyDbError(error) };
  }
  refresh();
  return { ok: true };
}

const tagSchema = z.object({
  kind: z.enum(["hobby", "sport"]),
  tag: z.string().trim().min(1, "Type something first.").max(40, "Keep it under 40 characters."),
});

export async function addTag(kind: string, tag: string): Promise<ActionResult> {
  const parsed = tagSchema.safeParse({ kind, tag });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { user, supabase } = await signedIn();
  const { error } = await supabase.from("profile_tags").insert({ user_id: user.id, ...parsed.data });
  if (error) return { ok: false, error: friendlyDbError(error) };
  refresh();
  return { ok: true };
}

export async function removeTag(id: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Unknown tag." };
  const { user, supabase } = await signedIn();
  const { error } = await supabase.from("profile_tags").delete().eq("id", id).eq("user_id", user.id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  refresh();
  return { ok: true };
}

export async function addAffiliation(boardId: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(boardId).success) return { ok: false, error: "Pick a club or department." };
  const { user, supabase } = await signedIn();
  const { error } = await supabase.from("profile_affiliations").insert({ user_id: user.id, board_id: boardId });
  if (error) return { ok: false, error: friendlyDbError(error) };
  refresh();
  return { ok: true };
}

export async function removeAffiliation(boardId: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(boardId).success) return { ok: false, error: "Unknown club." };
  const { user, supabase } = await signedIn();
  const { error } = await supabase
    .from("profile_affiliations")
    .delete()
    .eq("user_id", user.id)
    .eq("board_id", boardId)
    .eq("source", "manual");
  if (error) return { ok: false, error: friendlyDbError(error) };
  refresh();
  return { ok: true };
}

/** Called after the browser uploaded a resized photo to avatars/<user id>/... */
export async function setPhoto(path: string): Promise<ActionResult> {
  const { user, supabase } = await signedIn();
  if (!new RegExp(`^${user.id}/[a-z0-9-]+\\.webp$`).test(path)) return { ok: false, error: "Upload failed. Try again." };
  const { data: before } = await supabase.from("profiles").select("photo_path").eq("id", user.id).single();
  const { error } = await supabase.from("profiles").update({ photo_path: path }).eq("id", user.id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  if (before?.photo_path && before.photo_path !== path) {
    await supabase.storage.from("avatars").remove([before.photo_path]);
  }
  refresh();
  return { ok: true };
}

export async function removePhoto(): Promise<ActionResult> {
  const { user, supabase } = await signedIn();
  const { data: before } = await supabase.from("profiles").select("photo_path").eq("id", user.id).single();
  const { error } = await supabase.from("profiles").update({ photo_path: null }).eq("id", user.id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  if (before?.photo_path) await supabase.storage.from("avatars").remove([before.photo_path]);
  refresh();
  return { ok: true };
}

export async function dismissNudge(key: string): Promise<ActionResult> {
  if (!/^[a-z_]{1,40}$/.test(key)) return { ok: false, error: "Unknown." };
  const { user, supabase } = await signedIn();
  const { error } = await supabase
    .from("profile_nudges")
    .upsert({ user_id: user.id, nudge_key: key, dismissed_at: new Date().toISOString() }, { onConflict: "user_id,nudge_key" });
  if (error) return { ok: false, error: friendlyDbError(error) };
  refresh();
  return { ok: true };
}
