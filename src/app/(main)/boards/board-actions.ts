"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { announcementPathOk } from "@/lib/boards";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export type BoardResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const uuid = z.uuid();
const ERR: Record<string, string> = {
  invalid: "That didn't match. Check the board and the code and try again.",
  locked: "Too many wrong tries for this board. Try again in 24 hours.",
  full: "This board already has the most coordinators allowed.",
  not_allowed: "You can't do that on this board.",
  founder_must_transfer: "Hand the founder role to another coordinator before you leave.",
  not_coordinator: "Make them a coordinator first.",
  is_coordinator: "Remove their coordinator role first.",
};
const GENERIC = "That didn't work. Try again.";

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<BoardResult<T>> {
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: GENERIC };
  if (data && typeof data === "object" && "ok" in data && !(data as { ok: boolean }).ok) {
    return { ok: false, error: ERR[(data as { error?: string }).error ?? ""] ?? GENERIC };
  }
  if (data === false) return { ok: false, error: GENERIC };
  refresh();
  return { ok: true, data: data as T };
}

const ids = (...v: string[]) => v.every((x) => uuid.safeParse(x).success);
const KEY = z.string().trim().min(1).max(40);
const CODE = z.string().trim().min(1).max(20);

export async function claimBoard(board: string, key: string) {
  if (!ids(board) || !KEY.safeParse(key).success) return { ok: false, error: ERR.invalid } as const;
  return rpc<{ role: string }>("claim_board", { p_board: board, p_key: key.replace(/[\s-]/g, "") });
}

export async function joinBoard(board: string, code: string) {
  if (!ids(board) || !CODE.safeParse(code).success) return { ok: false, error: ERR.invalid } as const;
  return rpc("join_board", { p_board: board, p_code: code });
}

export async function leaveBoard(board: string) {
  if (!ids(board)) return { ok: false, error: GENERIC } as const;
  return rpc("leave_board", { p_board: board });
}

export async function setFollow(board: string, follow: boolean): Promise<BoardResult> {
  const me = await requireOnboarded();
  if (!ids(board)) return { ok: false, error: GENERIC };
  const supabase = await createClient();
  const { error } = follow
    ? await supabase.from("board_followers").upsert({ board_id: board, user_id: me.id }, { ignoreDuplicates: true })
    : await supabase.from("board_followers").delete().eq("board_id", board).eq("user_id", me.id);
  if (error) return { ok: false, error: GENERIC };
  refresh();
  return { ok: true };
}

export async function requestRole(board: string, title: string): Promise<BoardResult> {
  const me = await requireOnboarded();
  const t = z.string().trim().min(1).max(40).safeParse(title);
  if (!ids(board) || !t.success) return { ok: false, error: "Name the role in up to 40 characters." };
  const supabase = await createClient();
  const { error } = await supabase.from("board_role_requests").insert({ board_id: board, user_id: me.id, title: t.data });
  if (error) return { ok: false, error: error.code === "23505" ? "You already have a request waiting." : GENERIC };
  refresh();
  return { ok: true };
}

// ---- Coordinator tools ----

export async function rotateBoardKey(board: string) {
  if (!ids(board)) return { ok: false, error: GENERIC } as const;
  return rpc<string>("rotate_board_key", { p_board: board });
}

export async function rotateJoinCode(board: string) {
  if (!ids(board)) return { ok: false, error: GENERIC } as const;
  return rpc<string>("rotate_join_code", { p_board: board });
}

export async function setJoinEnabled(board: string, enabled: boolean) {
  if (!ids(board)) return { ok: false, error: GENERIC } as const;
  return rpc("set_join_code_enabled", { p_board: board, p_enabled: enabled });
}

export async function setCoordinator(board: string, user: string, coordinator: boolean) {
  if (!ids(board, user)) return { ok: false, error: GENERIC } as const;
  return rpc("set_board_coordinator", { p_board: board, p_user: user, p_coordinator: coordinator });
}

export async function transferFounder(board: string, user: string) {
  if (!ids(board, user)) return { ok: false, error: GENERIC } as const;
  return rpc("transfer_board_founder", { p_board: board, p_user: user });
}

export async function removeMember(board: string, user: string, ban: boolean) {
  if (!ids(board, user)) return { ok: false, error: GENERIC } as const;
  return rpc("remove_board_member", { p_board: board, p_user: user, p_ban: ban });
}

export async function unbanMember(board: string, user: string) {
  if (!ids(board, user)) return { ok: false, error: GENERIC } as const;
  return rpc("unban_board_member", { p_board: board, p_user: user });
}

export async function decideRoleRequest(request: string, approve: boolean) {
  if (!ids(request)) return { ok: false, error: GENERIC } as const;
  return rpc("decide_role_request", { p_request: request, p_approve: approve });
}

export async function grantRole(board: string, user: string, title: string): Promise<BoardResult> {
  const me = await requireOnboarded();
  const t = z.string().trim().min(1).max(40).safeParse(title);
  if (!ids(board, user) || !t.success) return { ok: false, error: "Name the role in up to 40 characters." };
  const supabase = await createClient();
  const { error } = await supabase.from("board_roles").insert({ board_id: board, user_id: user, title: t.data, granted_by: me.id });
  if (error) return { ok: false, error: error.code === "23505" ? "They already have that role." : GENERIC };
  refresh();
  return { ok: true };
}

export async function removeRole(roleId: string): Promise<BoardResult> {
  await requireOnboarded();
  if (!ids(roleId)) return { ok: false, error: GENERIC };
  const supabase = await createClient();
  const { data, error } = await supabase.from("board_roles").delete().eq("id", roleId).select("id");
  if (error || !data?.length) return { ok: false, error: GENERIC };
  refresh();
  return { ok: true };
}

export async function reconfirmRole(roleId: string) {
  if (!ids(roleId)) return { ok: false, error: GENERIC } as const;
  return rpc("reconfirm_board_role", { p_role: roleId });
}

const BoardEdit = z.object({
  short_name: z.string().trim().max(30),
  description: z.string().trim().max(500),
});
export async function editBoard(board: string, input: { short_name: string; description: string }): Promise<BoardResult> {
  await requireOnboarded();
  const p = BoardEdit.safeParse(input);
  if (!ids(board) || !p.success) return { ok: false, error: "Short name up to 30 characters, description up to 500." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("boards")
    .update({ short_name: p.data.short_name || null, description: p.data.description || null })
    .eq("id", board)
    .select("id");
  if (error || !data?.length) return { ok: false, error: GENERIC };
  refresh();
  return { ok: true };
}

const Announcement = z.object({
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(1000),
  image_path: z.string().nullable(),
});
export async function postAnnouncement(
  board: string,
  input: { title: string; body: string; image_path: string | null },
): Promise<BoardResult> {
  const me = await requireOnboarded();
  const p = Announcement.safeParse(input);
  if (!ids(board) || !p.success) return { ok: false, error: "Add a title (up to 100 characters) and a message (up to 1,000)." };
  if (p.data.image_path && !announcementPathOk(board, p.data.image_path)) {
    return { ok: false, error: GENERIC };
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("announcements")
    .insert({ board_id: board, author_id: me.id, title: p.data.title, body: p.data.body, image_path: p.data.image_path });
  if (error) {
    if (p.data.image_path) await supabase.storage.from("announcement-images").remove([p.data.image_path]);
    return { ok: false, error: error.code === "23514" ? "This board has already posted 2 announcements today." : GENERIC };
  }
  refresh();
  return { ok: true };
}

export async function deleteAnnouncement(id: string): Promise<BoardResult> {
  await requireOnboarded();
  if (!ids(id)) return { ok: false, error: GENERIC };
  const supabase = await createClient();
  const { data, error } = await supabase.from("announcements").delete().eq("id", id).select("id");
  if (error || !data?.length) return { ok: false, error: GENERIC };
  refresh();
  return { ok: true };
}

// ---- Admin ----

export async function adminCreateBoard(input: { name: string; type: string; short_name: string; description: string }) {
  const p = z
    .object({
      name: z.string().trim().min(1).max(120),
      type: z.enum(["club", "department"]),
      short_name: z.string().trim().max(30),
      description: z.string().trim().max(500),
    })
    .safeParse(input);
  if (!p.success) return { ok: false, error: "Give the board a name (up to 120 characters)." } as const;
  const r = await rpc<string>("admin_create_board", {
    p_name: p.data.name,
    p_type: p.data.type,
    p_short_name: p.data.short_name,
    p_description: p.data.description,
  });
  return r.ok ? r : ({ ok: false, error: "Couldn't create it. The name may already be taken, or your admin session expired." } as const);
}

export async function adminIssueKey(board: string) {
  if (!ids(board)) return { ok: false, error: GENERIC } as const;
  return rpc<string>("admin_issue_board_key", { p_board: board });
}

export async function adminRevokeKey(board: string) {
  if (!ids(board)) return { ok: false, error: GENERIC } as const;
  return rpc("admin_revoke_board_key", { p_board: board });
}

export async function adminRemoveCoordinator(board: string, user: string) {
  if (!ids(board, user)) return { ok: false, error: GENERIC } as const;
  return rpc("admin_remove_coordinator", { p_board: board, p_user: user });
}

/** Issues keys for every board that has no working key yet. Each key is returned once. */
export async function adminIssueMissingKeys(): Promise<BoardResult<{ name: string; key: string }[]>> {
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_board_list");
  if (error || !Array.isArray(data)) return { ok: false, error: "Your admin session may have expired. Reload and try again." };
  const missing = (data as { id: string; name: string; status: string; key: { revoked_at: string | null; disabled_at: string | null } | null }[]).filter(
    (b) => b.status !== "suspended" && (!b.key || b.key.revoked_at || b.key.disabled_at),
  );
  const out: { name: string; key: string }[] = [];
  for (const b of missing) {
    const { data: key, error: e } = await supabase.rpc("admin_issue_board_key", { p_board: b.id });
    if (e || typeof key !== "string") break;
    out.push({ name: b.name, key });
  }
  refresh();
  if (out.length < missing.length && out.length === 0) return { ok: false, error: GENERIC };
  return { ok: true, data: out };
}
