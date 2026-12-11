import { describe, expect, it } from "vitest";
import { setupTestDb } from "./helpers";

const db = setupTestDb();

let n = 0;
async function member(name?: string) {
  const id = await db.createUser({ name });
  n += 1;
  await db.asAdminDb();
  await db.query(
    `update public.profiles set student_id = $2, branch_code = 'A7', hostel_id = 'budh', onboarded_at = now(), consent_at = now()
     where id = $1`,
    [id, `2026A7PS${String(6000 + n).padStart(4, "0")}P`],
  );
  return id;
}
async function admin() {
  const id = await member("Admin Person");
  await db.asAdminDb();
  await db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [id]);
  return id;
}
type R = { ok: boolean; error?: string; role?: string; already?: boolean };
async function rpc<T = R>(who: string, sql: string, params: unknown[] = []) {
  await db.as(who);
  const [row] = await db.query<{ r: T }>(`select ${sql} as r`, params);
  return row.r;
}
async function slot() {
  const a = await admin();
  await db.asMfa(a);
  const [b] = await db.query<{ id: string }>(
    "select public.admin_create_board('Board ' || floor(random() * 1e9)::text, 'club', 'BRD', 'About us') as id",
  );
  const [k] = await db.query<{ key: string }>("select public.admin_issue_board_key($1) as key", [b.id]);
  return { admin: a, board: b.id, key: k.key };
}
async function joinCode(coord: string, board: string) {
  const m = await rpc<{ join_code: string }>(coord, "public.board_manage($1)", [board]);
  return m.join_code;
}

type Chat = {
  can_post: boolean;
  notify: boolean;
  members: { id: string; name: string }[];
  messages: { id: string; author_id: string; body: string }[];
  hidden: string[];
};
async function chatBoard() {
  const s = await slot();
  const coord = await member("Coord Person");
  await rpc(coord, "public.claim_board($1, $2)", [s.board, s.key]);
  const [m1, m2] = [await member("Member One"), await member("Member Two")];
  const code = await joinCode(coord, s.board);
  for (const m of [m1, m2]) await rpc(m, "public.join_board($1, $2)", [s.board, code]);
  await db.setFlag("board_chat", true);
  return { board: s.board, coord, m1, m2 };
}
async function say(who: string, board: string, body: string, channel = "general") {
  await db.as(who);
  const [r] = await db.query<{ id: string }>(
    "insert into public.board_chat_messages (board_id, channel, author_id, body) values ($1, $2, $3, $4) returning id",
    [board, channel, who, body],
  );
  return r.id;
}

describe("board chat", () => {
  it("shows channels only to their members, with names, and hides blocked people", async () => {
    const b = await chatBoard();
    const outsider = await member();
    await say(b.m1, b.board, "hello");
    await say(b.coord, b.board, "coords only", "coordinators");
    const view = await rpc<Chat>(b.m2, "public.board_chat_load($1, 'general', 100)", [b.board]);
    expect(view.messages.map((m) => m.body)).toEqual(["hello"]);
    expect(view.members.map((m) => m.name).sort()).toEqual(["Coord Person", "Member One", "Member Two"]);
    expect(view.can_post).toBe(true);
    expect(await rpc(b.m2, "public.board_chat_load($1, 'coordinators', 100)", [b.board])).toBeNull();
    expect(await rpc(outsider, "public.board_chat_load($1, 'general', 100)", [b.board])).toBeNull();
    const coordView = await rpc<Chat>(b.coord, "public.board_chat_load($1, 'coordinators', 100)", [b.board]);
    expect(coordView.messages.map((m) => m.body)).toEqual(["coords only"]);
    expect(coordView.members).toHaveLength(1);
    // Blocking hides their messages from you.
    await db.as(b.m2);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [b.m2, b.m1]);
    const blocked = await rpc<Chat>(b.m2, "public.board_chat_load($1, 'general', 100)", [b.board]);
    expect(blocked.messages).toEqual([]);
    expect(blocked.hidden).toContain(b.m1);
    // The flag switches the whole chat off.
    await db.setFlag("board_chat", false);
    expect(await rpc(b.coord, "public.board_chat_load($1, 'general', 100)", [b.board])).toBeNull();
    await db.setFlag("board_chat", true);
  });

  it("lets authors delete their own, coordinators hide anyone's (logged), and nobody edit directly", async () => {
    const b = await chatBoard();
    const mine = await say(b.m1, b.board, "oops");
    const theirs = await say(b.m2, b.board, "rude");
    await db.as(b.m1);
    expect(await db.fails("update public.board_chat_messages set body = 'edited' where id = $1", [mine])).toBe("42501");
    expect(await db.fails("update public.board_chat_messages set deleted_at = now() where id = $1", [theirs])).toBe("42501");
    expect(await rpc(b.m1, "public.delete_board_message($1)", [theirs])).toBe(false);
    expect(await rpc(b.m1, "public.delete_board_message($1)", [mine])).toBe(true);
    expect(await rpc(b.coord, "public.delete_board_message($1)", [theirs])).toBe(true);
    const view = await rpc<Chat>(b.m1, "public.board_chat_load($1, 'general', 100)", [b.board]);
    expect(view.messages).toEqual([]);
    await db.asAdminDb();
    expect(await db.count("select 1 from public.audit_log where action = 'board_chat_message_deleted' and target_id = $1", [theirs])).toBe(1);
  });

  it("mutes members (not coordinators), and applies slow mode and announcement-only", async () => {
    const b = await chatBoard();
    expect(await rpc(b.m1, "public.mute_board_member($1, $2, 60)", [b.board, b.m2])).toEqual({ ok: false, error: "not_allowed" });
    expect(await rpc(b.coord, "public.mute_board_member($1, $2, 60)", [b.board, b.coord])).toEqual({ ok: false, error: "is_coordinator" });
    expect(await rpc(b.coord, "public.mute_board_member($1, $2, 60)", [b.board, b.m1])).toEqual({ ok: true });
    await db.as(b.m1);
    expect(await db.fails("insert into public.board_chat_messages (board_id, channel, author_id, body) values ($1, 'general', $2, 'x')", [b.board, b.m1])).toBe("42501");
    expect((await rpc<{ id: string }[]>(b.coord, "public.board_mutes_list($1)", [b.board])).map((m) => m.id)).toEqual([b.m1]);
    expect(await rpc(b.m2, "public.board_mutes_list($1)", [b.board])).toBeNull();
    expect(await rpc(b.coord, "public.unmute_board_member($1, $2)", [b.board, b.m1])).toBe(true);
    await say(b.m1, b.board, "back");

    expect(await rpc(b.m1, "public.set_board_chat_settings($1, 60, false)", [b.board])).toBe(false);
    expect(await rpc(b.coord, "public.set_board_chat_settings($1, 99999, false)", [b.board])).toBe(false);
    expect(await rpc(b.coord, "public.set_board_chat_settings($1, 60, false)", [b.board])).toBe(true);
    await db.as(b.m1);
    expect(await db.fails("insert into public.board_chat_messages (board_id, channel, author_id, body) values ($1, 'general', $2, 'again')", [b.board, b.m1])).toBe("23514");
    await say(b.coord, b.board, "coordinators skip slow mode");
    await say(b.coord, b.board, "twice");
    expect(await rpc(b.coord, "public.set_board_chat_settings($1, 0, true)", [b.board])).toBe(true);
    await db.as(b.m2);
    expect(await db.fails("insert into public.board_chat_messages (board_id, channel, author_id, body) values ($1, 'general', $2, 'x')", [b.board, b.m2])).toBe("42501");
  });

  it("alerts only people who turned alerts on for that board, once until read", async () => {
    const b = await chatBoard();
    const count = async (u: string) => {
      await db.asAdminDb();
      return db.count("select 1 from public.notifications where user_id = $1 and kind = 'board_chat'", [u]);
    };
    await say(b.m1, b.board, "first");
    expect(await count(b.m2)).toBe(0);
    expect(await rpc(b.m2, "public.set_board_chat_notify($1, true)", [b.board])).toBe(true);
    await db.asAdminDb();
    const [s] = await db.query<{ board_chat: boolean }>("select board_chat from public.notification_settings where user_id = $1", [b.m2]);
    expect(s.board_chat).toBe(true);
    await say(b.m1, b.board, "second");
    await say(b.m1, b.board, "third");
    expect(await count(b.m2)).toBe(1);
    // The coordinators channel never alerts members.
    await say(b.coord, b.board, "coords", "coordinators");
    expect(await count(b.m2)).toBe(1);
    // Outsiders can't turn alerts on; leaving clears them.
    const outsider = await member();
    expect(await rpc(outsider, "public.set_board_chat_notify($1, true)", [b.board])).toBe(false);
    await rpc(b.m2, "public.leave_board($1)", [b.board]);
    await db.asAdminDb();
    expect(await db.count("select 1 from public.board_chat_prefs where user_id = $1", [b.m2])).toBe(0);
  });
});
