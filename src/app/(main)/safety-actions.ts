"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getSessionUser } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const REPORT_KINDS = ["user", "message", "profile_prompt", "post", "board", "announcement", "board_event", "pinned_link", "board_chat_message", "intro_request", "wanted_post"] as const;

const reportSchema = z.object({
  kind: z.enum(REPORT_KINDS),
  target: z.string().trim().min(1).max(100),
  reason: z.string().trim().min(1, "Pick a reason.").max(60),
  details: z.string().trim().max(400, "Keep it under 400 characters."),
});

export async function fileReport(input: {
  kind: (typeof REPORT_KINDS)[number];
  target: string;
  reason: string;
  details: string;
}): Promise<Result> {
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the report." };
  const { kind, target, reason, details } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("file_report", {
    p_kind: kind,
    p_target: target,
    p_reason: details ? `${reason}: ${details}` : reason,
    p_impersonation: reason === "Pretending to be someone else",
  });
  if (error || !data) return { ok: false, error: "Could not send the report. Try again." };
  const r = data as { ok: boolean; error?: string };
  if (!r.ok) {
    return {
      ok: false,
      error:
        r.error === "too_many"
          ? "You've sent a lot of reports today. Try again tomorrow, or email support if it's urgent."
          : "Could not send the report.",
    };
  }
  return { ok: true };
}

type Client = Awaited<ReturnType<typeof createClient>>;

/** Every file under a folder, including subfolders, page by page. */
async function listAll(supabase: Client, bucket: string, folder: string, depth = 0): Promise<string[]> {
  const out: string[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data } = await supabase.storage.from(bucket).list(folder, { limit: 100, offset });
    if (!data || data.length === 0) break;
    for (const f of data) {
      const path = `${folder}/${f.name}`;
      // Folders come back without an id.
      if (f.id === null && depth < 3) out.push(...(await listAll(supabase, bucket, path, depth + 1)));
      else if (f.id !== null) out.push(path);
    }
    if (data.length < 100) break;
  }
  return out;
}

export type DeleteResult = { ok: false; error: string; boards?: { id: string; name: string }[] };

/**
 * Delete the signed-in account. Photos are removed from storage first (the
 * owner can delete their own folder), then the database removes everything
 * else in one go.
 */
export async function deleteMyAccount(confirm: string, leaveBoards: boolean): Promise<DeleteResult> {
  if (confirm.trim().toUpperCase() !== "DELETE") return { ok: false, error: "Type DELETE to confirm." };
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const supabase = await createClient();

  const { data: sole } = await supabase.rpc("my_sole_boards");
  const boards = (sole ?? []) as { id: string; name: string }[];
  if (boards.length > 0 && !leaveBoards) {
    return { ok: false, error: "sole_coordinator", boards };
  }

  // Storage access ends with the account, so photos go first. Every check
  // that can refuse the deletion (boards above) has already passed.
  for (const bucket of ["avatars", "posts"]) {
    const paths = await listAll(supabase, bucket, user.id);
    for (let i = 0; i < paths.length; i += 100) {
      await supabase.storage.from(bucket).remove(paths.slice(i, i + 100));
    }
  }

  const { data, error } = await supabase.rpc("delete_my_account", { p_leave_boards: leaveBoards });
  const r = data as { ok: boolean; error?: string } | null;
  if (error || !r?.ok) return { ok: false, error: "Could not delete your account. Try again, or email support." };

  await supabase.auth.signOut();
  redirect("/login?deleted=1");
}
