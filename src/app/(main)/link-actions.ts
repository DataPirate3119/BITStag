"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { friendlyDbError } from "@/lib/db-errors";
import { REDEEM_ERRORS, WING_ERRORS, cleanCode, HOW_WE_MET_TAGS } from "@/lib/linking";
import { getSessionUser } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function client() {
  const user = await getSessionUser();
  if (!user) throw new Error("Not signed in");
  return { user, supabase: await createClient() };
}

const uuid = z.uuid();
const code = z.string().transform(cleanCode).pipe(z.string().regex(/^\d{6}$/));

type RpcResult = { ok: boolean; error?: string; link_id?: string; wing_id?: string; already?: boolean };

// ---------------------------------------------------------------------------
// My code
// ---------------------------------------------------------------------------
export async function rotateMyCode(): Promise<Result<{ code: string }>> {
  const { supabase } = await client();
  const { data, error } = await supabase.rpc("rotate_my_code");
  if (error || !data) return { ok: false, error: "Could not refresh your code. Try again." };
  return { ok: true, code: (data as { code: string }).code };
}

export async function setRotateOnLink(on: boolean): Promise<Result> {
  const { user, supabase } = await client();
  const { error } = await supabase.from("profiles").update({ rotate_code_on_link: on === true }).eq("id", user.id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  refresh();
  return { ok: true };
}

export async function setLinksHidden(on: boolean): Promise<Result> {
  const { user, supabase } = await client();
  const { error } = await supabase.from("profiles").update({ links_hidden: on === true }).eq("id", user.id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  refresh();
  return { ok: true };
}

export async function setReceiveIntros(on: boolean): Promise<Result> {
  const { user, supabase } = await client();
  const { error } = await supabase.from("profiles").update({ receive_intros: on === true }).eq("id", user.id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Linking
// ---------------------------------------------------------------------------
export async function redeemCode(target: string, rawCode: string, via: "code" | "qr"): Promise<Result<{ linkId: string }>> {
  const t = uuid.safeParse(target);
  if (!t.success) return { ok: false, error: REDEEM_ERRORS.unavailable };
  const c = code.safeParse(rawCode);
  if (!c.success) return { ok: false, error: "Enter the 6-digit code." };
  const { supabase } = await client();
  const { data, error } = await supabase.rpc("redeem_code", {
    p_target: t.data,
    p_code: c.data,
    p_via: via === "qr" ? "qr" : "code",
  });
  if (error || !data) return { ok: false, error: "Could not link right now. Try again." };
  const r = data as RpcResult;
  if (!r.ok) return { ok: false, error: REDEEM_ERRORS[r.error ?? ""] ?? REDEEM_ERRORS.invalid };
  return { ok: true, linkId: r.link_id! };
}

export async function unlinkUser(target: string): Promise<Result> {
  const t = uuid.safeParse(target);
  if (!t.success) return { ok: false, error: "Could not unlink." };
  const { supabase } = await client();
  const { error } = await supabase.rpc("unlink", { p_user: t.data });
  if (error) return { ok: false, error: "Could not unlink. Try again." };
  refresh();
  return { ok: true };
}

export async function blockUser(target: string): Promise<Result> {
  const t = uuid.safeParse(target);
  if (!t.success) return { ok: false, error: "Could not block." };
  const { supabase } = await client();
  const { data, error } = await supabase.rpc("block_user", { p_user: t.data });
  if (error || data !== true) return { ok: false, error: "Could not block. Try again." };
  return { ok: true };
}

export async function unblockUser(target: string): Promise<Result> {
  const t = uuid.safeParse(target);
  if (!t.success) return { ok: false, error: "Could not unblock." };
  const { supabase } = await client();
  const { error } = await supabase.rpc("unblock_user", { p_user: t.data });
  if (error) return { ok: false, error: "Could not unblock. Try again." };
  refresh();
  return { ok: true };
}

const noteSchema = z.object({
  linkId: uuid,
  body: z
    .string()
    .trim()
    .max(100, "Keep it under 100 characters.")
    .transform((v) => (v === "" ? null : v)),
  tag: z
    .enum(HOW_WE_MET_TAGS.map((t) => t.id) as [string, ...string[]])
    .nullable()
    .catch(null),
});

export async function saveNote(input: { linkId: string; body: string; tag: string | null }): Promise<Result> {
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the note." };
  const { user, supabase } = await client();
  const { linkId, body, tag } = parsed.data;
  if (body === null && tag === null) {
    const { error } = await supabase.from("link_notes").delete().eq("link_id", linkId).eq("author_id", user.id);
    if (error) return { ok: false, error: friendlyDbError(error) };
  } else {
    const { error } = await supabase
      .from("link_notes")
      .upsert({ link_id: linkId, author_id: user.id, body, tag, updated_at: new Date().toISOString() });
    if (error) return { ok: false, error: friendlyDbError(error) };
  }
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Wings
// ---------------------------------------------------------------------------
export async function createWing(name: string): Promise<Result<{ wingId: string }>> {
  const n = z.string().trim().min(1).max(40).safeParse(name);
  if (!n.success) return { ok: false, error: WING_ERRORS.bad_name };
  const { supabase } = await client();
  const { data, error } = await supabase.rpc("create_wing", { p_name: n.data });
  if (error || !data) return { ok: false, error: "Could not create the wing. Try again." };
  const r = data as RpcResult;
  if (!r.ok) return { ok: false, error: WING_ERRORS[r.error ?? ""] ?? "Could not create the wing." };
  refresh();
  return { ok: true, wingId: r.wing_id! };
}

export async function joinWing(wingId: string, rawCode: string): Promise<Result> {
  const w = uuid.safeParse(wingId);
  if (!w.success) return { ok: false, error: "Pick a wing." };
  const c = code.safeParse(rawCode);
  if (!c.success) return { ok: false, error: "Enter the 6-digit Wingtag." };
  const { supabase } = await client();
  const { data, error } = await supabase.rpc("join_wing", { p_wing: w.data, p_code: c.data });
  if (error || !data) return { ok: false, error: "Could not join right now. Try again." };
  const r = data as RpcResult;
  if (!r.ok) return { ok: false, error: WING_ERRORS[r.error ?? ""] ?? WING_ERRORS.invalid };
  refresh();
  return { ok: true };
}

export async function rotateWingtag(): Promise<Result<{ code: string }>> {
  const { supabase } = await client();
  const { data, error } = await supabase.rpc("rotate_wingtag");
  if (error || !data) return { ok: false, error: "Could not refresh the Wingtag. Try again." };
  return { ok: true, code: (data as { code: string }).code };
}

export async function leaveWing(): Promise<Result> {
  const { supabase } = await client();
  const { error } = await supabase.rpc("leave_wing");
  if (error) return { ok: false, error: "Could not leave the wing. Try again." };
  refresh();
  return { ok: true };
}
