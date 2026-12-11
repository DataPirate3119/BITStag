"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export type Result = { ok: true } | { ok: false; error: string };

const uuid = z.uuid();
const noteSchema = z.string().trim().max(300).optional().catch(undefined);
const note = { parse: (v?: string) => noteSchema.parse(v) };
const FAILED = "That didn't work. Your admin session may have expired: reload and confirm your code again.";

async function call(fn: string, args: Record<string, unknown>): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: FAILED };
  const ok = typeof data === "boolean" ? data : Boolean((data as { ok?: boolean } | null)?.ok);
  if (!ok) {
    const code = (data as { error?: string } | null)?.error;
    return { ok: false, error: code === "bad_format" ? "That Student ID format isn't valid." : FAILED };
  }
  refresh();
  return { ok: true };
}

export async function resolveReport(id: string, status: "actioned" | "dismissed", text?: string) {
  if (!uuid.safeParse(id).success || !["actioned", "dismissed"].includes(status)) return { ok: false, error: FAILED };
  return call("admin_resolve_report", { p_report: id, p_status: status, p_note: note.parse(text) ?? null });
}

export async function setUserStatus(id: string, status: "active" | "suspended", text?: string) {
  if (!uuid.safeParse(id).success || !["active", "suspended"].includes(status)) return { ok: false, error: FAILED };
  return call("admin_set_user_status", { p_user: id, p_status: status, p_note: note.parse(text) ?? null });
}

const CONTENT_KINDS = [
  "post", "message", "wanted_post", "announcement", "board_event",
  "board_chat_message", "pinned_link", "intro_request", "profile_prompt",
] as const;

export async function deleteContent(kind: string, target: string, text?: string) {
  const k = z.enum(CONTENT_KINDS).safeParse(kind);
  const t = z.string().trim().min(1).max(100).safeParse(target);
  if (!k.success || !t.success) return { ok: false, error: FAILED } as Result;
  return call("admin_delete_content", { p_kind: k.data, p_target: t.data, p_note: note.parse(text) ?? null });
}

export async function reassignStudentId(id: string, studentId: string, text?: string) {
  if (!uuid.safeParse(id).success) return { ok: false, error: FAILED } as Result;
  const sid = z.string().trim().min(5).max(20).safeParse(studentId);
  if (!sid.success) return { ok: false, error: "Enter a Student ID." } as Result;
  return call("admin_reassign_student_id", { p_user: id, p_student_id: sid.data, p_note: note.parse(text) ?? null });
}

export async function resolveVerification(id: string, approve: boolean) {
  if (!uuid.safeParse(id).success) return { ok: false, error: FAILED } as Result;
  return call("admin_resolve_verification", { p_review: id, p_approve: approve === true, p_note: null });
}

export async function setRole(id: string, role: "admin" | "moderator", grant: boolean) {
  if (!uuid.safeParse(id).success || !["admin", "moderator"].includes(role)) return { ok: false, error: FAILED } as Result;
  return call("admin_set_role", { p_user: id, p_role: role, p_grant: grant === true });
}

export async function setFlag(key: string, enabled: boolean) {
  if (!/^[a-z_]{1,40}$/.test(key)) return { ok: false, error: FAILED } as Result;
  return call("admin_set_flag", { p_key: key, p_enabled: enabled === true });
}
