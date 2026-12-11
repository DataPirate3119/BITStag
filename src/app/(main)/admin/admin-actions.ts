"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { istLocalToIso } from "@/lib/boards";
import { festColourProblem } from "@/lib/fest";
import { chunks, parseStudentList } from "@/lib/student-list";
import { createClient } from "@/lib/supabase/server";

export type Result = { ok: true } | { ok: false; error: string };

const uuid = z.uuid();
const noteSchema = z.string().trim().max(300).optional().catch(undefined);
const note = { parse: (v?: string) => noteSchema.parse(v) };
const FAILED =
  "That didn't work. Your admin session may have expired: reload and confirm your code again.";

async function call(
  fn: string,
  args: Record<string, unknown>,
): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: FAILED };
  const ok =
    typeof data === "boolean"
      ? data
      : Boolean((data as { ok?: boolean } | null)?.ok);
  if (!ok) {
    const code = (data as { error?: string } | null)?.error;
    return {
      ok: false,
      error:
        code === "bad_format" ? "That Student ID format isn't valid." : FAILED,
    };
  }
  refresh();
  return { ok: true };
}

export async function resolveReport(
  id: string,
  status: "actioned" | "dismissed",
  text?: string,
) {
  if (
    !uuid.safeParse(id).success ||
    !["actioned", "dismissed"].includes(status)
  )
    return { ok: false, error: FAILED };
  return call("admin_resolve_report", {
    p_report: id,
    p_status: status,
    p_note: note.parse(text) ?? null,
  });
}

export async function setUserStatus(
  id: string,
  status: "active" | "suspended",
  text?: string,
) {
  if (!uuid.safeParse(id).success || !["active", "suspended"].includes(status))
    return { ok: false, error: FAILED };
  return call("admin_set_user_status", {
    p_user: id,
    p_status: status,
    p_note: note.parse(text) ?? null,
  });
}

const CONTENT_KINDS = [
  "post",
  "message",
  "wanted_post",
  "announcement",
  "board_event",
  "board_chat_message",
  "pinned_link",
  "intro_request",
  "profile_prompt",
] as const;

export async function deleteContent(
  kind: string,
  target: string,
  text?: string,
) {
  const k = z.enum(CONTENT_KINDS).safeParse(kind);
  const t = z.string().trim().min(1).max(100).safeParse(target);
  if (!k.success || !t.success) return { ok: false, error: FAILED } as Result;
  return call("admin_delete_content", {
    p_kind: k.data,
    p_target: t.data,
    p_note: note.parse(text) ?? null,
  });
}

export async function reassignStudentId(
  id: string,
  studentId: string,
  text?: string,
) {
  if (!uuid.safeParse(id).success)
    return { ok: false, error: FAILED } as Result;
  const sid = z.string().trim().min(5).max(20).safeParse(studentId);
  if (!sid.success)
    return { ok: false, error: "Enter a Student ID." } as Result;
  return call("admin_reassign_student_id", {
    p_user: id,
    p_student_id: sid.data,
    p_note: note.parse(text) ?? null,
  });
}

export async function resolveVerification(id: string, approve: boolean) {
  if (!uuid.safeParse(id).success)
    return { ok: false, error: FAILED } as Result;
  return call("admin_resolve_verification", {
    p_review: id,
    p_approve: approve === true,
    p_note: null,
  });
}

export async function setRole(
  id: string,
  role: "admin" | "moderator",
  grant: boolean,
) {
  if (!uuid.safeParse(id).success || !["admin", "moderator"].includes(role))
    return { ok: false, error: FAILED } as Result;
  return call("admin_set_role", {
    p_user: id,
    p_role: role,
    p_grant: grant === true,
  });
}

export async function setFlag(key: string, enabled: boolean) {
  if (!/^[a-z_]{1,40}$/.test(key))
    return { ok: false, error: FAILED } as Result;
  return call("admin_set_flag", { p_key: key, p_enabled: enabled === true });
}

export type ImportSummary =
  | {
      ok: true;
      received: number;
      saved: number;
      skipped: number;
      onList: number;
      autoVerified: number;
      stillOpen: number;
    }
  | { ok: false; error: string };

/**
 * Upload the institute student list (CSV). Rows go to the private table in
 * chunks; afterwards open ID checks are re-run, so matching people are
 * verified automatically. Only counts come back.
 */
export async function importStudentList(
  _prev: ImportSummary | null,
  form: FormData,
): Promise<ImportSummary> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0)
    return { ok: false, error: "Choose the CSV file first." };
  if (file.size > 900_000)
    return {
      ok: false,
      error: "That file is too big. The full list is about 400 KB.",
    };
  const parsed = parseStudentList(await file.text());
  if (!parsed.ok) {
    return {
      ok: false,
      error:
        parsed.error === "empty"
          ? "That file has no rows."
          : "The file needs a header row with student_id (or BITS ID), name and email columns.",
    };
  }
  const supabase = await createClient();
  let saved = 0;
  let onList = 0;
  let autoVerified = 0;
  let stillOpen = 0;
  for (const part of chunks(parsed.rows, 1500)) {
    const { data, error } = await supabase.rpc("admin_import_students", {
      p_rows: part,
    });
    const r = data as {
      ok: boolean;
      saved?: number;
      on_list?: number;
      auto_verified?: number;
      still_open?: number;
    } | null;
    if (error || !r?.ok) return { ok: false, error: FAILED };
    saved += r.saved ?? 0;
    onList = r.on_list ?? onList;
    autoVerified += r.auto_verified ?? 0;
    stillOpen = r.still_open ?? stillOpen;
  }
  refresh();
  return {
    ok: true,
    received: parsed.rows.length,
    saved,
    skipped: parsed.rows.length - saved,
    onList,
    autoVerified,
    stillOpen,
  };
}

const FEST_ERR: Record<string, string> = {
  window: "The end must be after the start, and a fest can last up to 14 days.",
  too_long: "Keep the tagline under 120 characters, the banner under 140 and the badge under 30.",
  colour: "Colours must look like #b8461f.",
};

export async function saveFest(input: {
  starts: string;
  ends: string;
  tagline: string;
  banner: string;
  badge: string;
  primary: string;
  accent: string;
  notify: boolean;
}): Promise<Result> {
  const starts = istLocalToIso(input.starts);
  const ends = istLocalToIso(input.ends);
  if (!starts || !ends) return { ok: false, error: "Pick a start and an end time." };
  const primary = input.primary.trim().toLowerCase() || null;
  const accent = input.accent.trim().toLowerCase() || null;
  const problem = festColourProblem("The main colour", primary) ?? festColourProblem("The accent colour", accent);
  if (problem) return { ok: false, error: problem };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_set_fest", {
    p_starts: starts,
    p_ends: ends,
    p_tagline: input.tagline.slice(0, 200),
    p_banner: input.banner.slice(0, 200),
    p_badge_label: input.badge.slice(0, 60),
    p_primary: primary,
    p_accent: accent,
    p_notify: input.notify === true,
  });
  if (error) return { ok: false, error: FAILED };
  const r = data as { ok?: boolean; error?: string } | null;
  if (!r?.ok) return { ok: false, error: FEST_ERR[r?.error ?? ""] ?? FAILED };
  refresh();
  return { ok: true };
}

export async function buildRecapPreview(): Promise<Result> {
  return call("admin_build_recaps", {});
}
