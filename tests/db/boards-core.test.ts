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

describe("board slots and secret keys", () => {
  it("issues a 16-character key from the unambiguous alphabet and stores only its hash", async () => {
    const s = await slot();
    expect(s.key).toMatch(/^[A-HJKMNP-Z2-9]{16}$/);
    await db.asAdminDb();
    const [k] = await db.query<{ key_hash: string }>("select key_hash from private.board_keys where board_id = $1", [s.board]);
    expect(k.key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(k.key_hash).not.toContain(s.key);
  });

  it("is admin-only, and needs the second factor", async () => {
    const a = await admin();
    const u = await member();
    await db.as(u);
    expect(await db.fails("select public.admin_create_board('X', 'club', null, null)")).toBe("42501");
    await db.as(a); // admin without MFA
    expect(await db.fails("select public.admin_create_board('X', 'club', null, null)")).toBe("42501");
    const [l] = await db.query<{ r: unknown }>("select public.admin_board_list() as r");
    expect(l.r).toBeNull();
  });

  it("makes the first claimer founder, later ones coordinators, and activates the board", async () => {
    const s = await slot();
    const [f, c] = [await member(), await member()];
    expect(await rpc(f, "public.claim_board($1, $2)", [s.board, s.key.toLowerCase()])).toEqual({ ok: true, role: "founder" });
    expect(await rpc(c, "public.claim_board($1, $2)", [s.board, s.key])).toEqual({ ok: true, role: "coordinator" });
    await db.asAdminDb();
    const [b] = await db.query<{ status: string }>("select status from public.boards where id = $1", [s.board]);
    expect(b.status).toBe("active");
    // The founder hears about the new coordinator; both follow and show it on their profile.
    expect(await db.count("select 1 from public.notifications where user_id = $1 and kind = 'new_coordinator'", [f])).toBe(1);
    expect(await db.count("select 1 from public.profile_affiliations where board_id = $1 and source = 'membership'", [s.board])).toBe(2);
    expect(await db.count("select 1 from public.board_followers where board_id = $1", [s.board])).toBe(2);
  });

  it("caps coordinators at 6", async () => {
    const s = await slot();
    for (let i = 0; i < 6; i++) expect((await rpc(await member(), "public.claim_board($1, $2)", [s.board, s.key])).ok).toBe(true);
    expect(await rpc(await member(), "public.claim_board($1, $2)", [s.board, s.key])).toEqual({ ok: false, error: "full" });
  });

  it("locks a person after 5 wrong keys for a board, and disables the key after 20 wrong tries in total", async () => {
    const s = await slot();
    const u = await member();
    for (let i = 0; i < 5; i++) expect(await rpc(u, "public.claim_board($1, 'AAAAAAAAAAAAAAAA')", [s.board])).toEqual({ ok: false, error: "invalid" });
    expect(await rpc(u, "public.claim_board($1, $2)", [s.board, s.key])).toEqual({ ok: false, error: "locked" });
    // 15 more wrong tries from 3 others: the key is disabled and the admin alerted.
    for (let p = 0; p < 3; p++) {
      const x = await member();
      for (let i = 0; i < 5; i++) await rpc(x, "public.claim_board($1, 'BBBBBBBBBBBBBBBB')", [s.board]);
    }
    expect(await rpc(await member(), "public.claim_board($1, $2)", [s.board, s.key])).toEqual({ ok: false, error: "invalid" });
    await db.asAdminDb();
    expect(await db.count("select 1 from public.notifications where user_id = $1 and kind = 'board_key_disabled'", [s.admin])).toBe(1);
    // A fresh key from the admin works again.
    await db.asMfa(s.admin);
    const [k] = await db.query<{ key: string }>("select public.admin_issue_board_key($1) as key", [s.board]);
    expect((await rpc(await member(), "public.claim_board($1, $2)", [s.board, k.key])).ok).toBe(true);
  });

  it("stops a rotated or revoked key from working", async () => {
    const s = await slot();
    const f = await member();
    await rpc(f, "public.claim_board($1, $2)", [s.board, s.key]);
    const [r] = await db.query<{ k: string }>("select public.rotate_board_key($1) as k", [s.board]);
    expect(await rpc(await member(), "public.claim_board($1, $2)", [s.board, s.key])).toEqual({ ok: false, error: "invalid" });
    expect((await rpc(await member(), "public.claim_board($1, $2)", [s.board, r.k])).ok).toBe(true);
    await db.asMfa(s.admin);
    await db.query("select public.admin_revoke_board_key($1)", [s.board]);
    expect(await rpc(await member(), "public.claim_board($1, $2)", [s.board, r.k])).toEqual({ ok: false, error: "invalid" });
    // Coordinators can't undo an admin's revoke.
    await db.as(f);
    expect(await db.fails("select public.rotate_board_key($1)", [s.board])).toBe("42501");
  });
});

describe("joining, leaving and bans", () => {
  async function liveBoard() {
    const s = await slot();
    const f = await member();
    await rpc(f, "public.claim_board($1, $2)", [s.board, s.key]);
    return { ...s, founder: f, code: await joinCode(f, s.board) };
  }

  it("joins with the board and its code, adds it to the profile, and follows", async () => {
    const b = await liveBoard();
    const u = await member();
    expect(b.code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(await rpc(u, "public.join_board($1, $2)", [b.board, b.code.toLowerCase()])).toEqual({ ok: true });
    const page = await rpc<{ me: { role: string; following: boolean } }>(u, "public.board_page($1)", [b.board]);
    expect(page.me).toMatchObject({ role: "member", following: true });
    // Leaving removes the profile entry but keeps the follow.
    expect(await rpc(u, "public.leave_board($1)", [b.board])).toEqual({ ok: true });
    await db.asAdminDb();
    expect(await db.count("select 1 from public.profile_affiliations where user_id = $1 and board_id = $2", [u, b.board])).toBe(0);
    expect(await db.count("select 1 from public.board_followers where user_id = $1 and board_id = $2", [u, b.board])).toBe(1);
  });

  it("locks after 5 wrong codes, and refuses a disabled or old code", async () => {
    const b = await liveBoard();
    const u = await member();
    for (let i = 0; i < 5; i++) await rpc(u, "public.join_board($1, 'AAAAAAAA')", [b.board]);
    expect(await rpc(u, "public.join_board($1, $2)", [b.board, b.code])).toEqual({ ok: false, error: "locked" });
    const v = await member();
    await rpc(b.founder, "public.set_join_code_enabled($1, false)", [b.board]);
    expect(await rpc(v, "public.join_board($1, $2)", [b.board, b.code])).toEqual({ ok: false, error: "invalid" });
    await rpc(b.founder, "public.set_join_code_enabled($1, true)", [b.board]);
    const fresh = await rpc<string>(b.founder, "public.rotate_join_code($1)", [b.board]);
    expect(await rpc(v, "public.join_board($1, $2)", [b.board, b.code])).toEqual({ ok: false, error: "invalid" });
    expect(await rpc(v, "public.join_board($1, $2)", [b.board, fresh])).toEqual({ ok: true });
  });

  it("lets coordinators remove and ban members; a banned person can't rejoin until unbanned", async () => {
    const b = await liveBoard();
    const u = await member();
    await rpc(u, "public.join_board($1, $2)", [b.board, b.code]);
    expect(await rpc(b.founder, "public.remove_board_member($1, $2, true)", [b.board, u])).toEqual({ ok: true });
    expect(await rpc(u, "public.join_board($1, $2)", [b.board, b.code])).toEqual({ ok: false, error: "not_allowed" });
    await rpc(b.founder, "public.unban_board_member($1, $2)", [b.board, u]);
    expect(await rpc(u, "public.join_board($1, $2)", [b.board, b.code])).toEqual({ ok: true });
    // Members can't do any of this.
    const x = await member();
    await rpc(x, "public.join_board($1, $2)", [b.board, b.code]);
    expect(await rpc(x, "public.remove_board_member($1, $2, false)", [b.board, u])).toEqual({ ok: false, error: "not_allowed" });
    expect(await rpc(x, "public.board_manage($1)", [b.board])).toBeNull();
  });

  it("keeps the founder until they hand over, and only the founder can hand over", async () => {
    const b = await liveBoard();
    const c = await member();
    await rpc(c, "public.claim_board($1, $2)", [b.board, b.key]);
    expect(await rpc(b.founder, "public.leave_board($1)", [b.board])).toEqual({ ok: false, error: "founder_must_transfer" });
    expect(await rpc(c, "public.set_board_coordinator($1, $2, false)", [b.board, b.founder])).toEqual({ ok: false, error: "not_allowed" });
    expect(await rpc(c, "public.transfer_board_founder($1, $2)", [b.board, c])).toEqual({ ok: false, error: "not_allowed" });
    expect(await rpc(b.founder, "public.transfer_board_founder($1, $2)", [b.board, c])).toEqual({ ok: true });
    expect(await rpc(b.founder, "public.leave_board($1)", [b.board])).toEqual({ ok: true });
  });

  it("lists only members who show the board publicly, and keeps codes away from members", async () => {
    const b = await liveBoard();
    const [pub, hidden, viewer] = [await member("Pub Lic"), await member("Hid Den"), await member()];
    for (const u of [pub, hidden]) await rpc(u, "public.join_board($1, $2)", [b.board, b.code]);
    await db.as(hidden);
    await db.query("update public.profile_visibility set clubs = 'linked' where user_id = $1", [hidden]);
    const page = await rpc<{ members: { id: string }[]; announcements: unknown }>(viewer, "public.board_page($1)", [b.board]);
    expect(page.members.map((m) => m.id)).toEqual([pub]);
    expect(page.announcements).toBeNull(); // not following
    expect(JSON.stringify(page)).not.toContain(b.code);
  });
});

describe("verified roles and announcements", () => {
  it("grants roles to members only, approves requests, and shows them per profile visibility", async () => {
    const s = await slot();
    const f = await member();
    await rpc(f, "public.claim_board($1, $2)", [s.board, s.key]);
    const code = await joinCode(f, s.board);
    const [u, outsider, viewer] = [await member(), await member(), await member()];
    await rpc(u, "public.join_board($1, $2)", [s.board, code]);
    await db.as(f);
    expect(await db.fails("insert into public.board_roles (board_id, user_id, title, granted_by) values ($1, $2, 'Head', $3)", [s.board, outsider, f])).toBe("23514");
    await db.as(u);
    const [q] = await db.query<{ id: string }>(
      "insert into public.board_role_requests (board_id, user_id, title) values ($1, $2, 'Core member') returning id",
      [s.board, u],
    );
    expect(await rpc(f, "public.decide_role_request($1, true)", [q.id])).toEqual({ ok: true });
    const roles = await rpc<{ title: string }[]>(viewer, "public.profile_board_roles($1)", [u]);
    expect(roles.map((r) => r.title)).toEqual(["Core member"]);
    await db.asAdminDb();
    const [c] = await db.query<{ ok: boolean }>("select confirmed_until >= current_date as ok from public.board_roles where user_id = $1", [u]);
    expect(c.ok).toBe(true);
    // Hidden clubs hide the badge too.
    await db.as(u);
    await db.query("update public.profile_visibility set clubs = 'linked' where user_id = $1", [u]);
    expect(await rpc(viewer, "public.profile_board_roles($1)", [u])).toEqual([]);
    // Leaving the board ends the role.
    await rpc(u, "public.leave_board($1)", [s.board]);
    await db.asAdminDb();
    expect(await db.count("select 1 from public.board_roles where user_id = $1", [u])).toBe(0);
  });

  it("alerts followers and members of a new announcement and shows it on their Home", async () => {
    const s = await slot();
    const f = await member();
    await rpc(f, "public.claim_board($1, $2)", [s.board, s.key]);
    const [fan, stranger] = [await member(), await member()];
    await db.as(fan);
    await db.query("insert into public.board_followers (board_id, user_id) values ($1, $2)", [s.board, fan]);
    await db.as(f);
    await db.query("insert into public.announcements (board_id, author_id, title, body) values ($1, $2, ' Auditions ', 'Friday 6pm')", [s.board, f]);
    await db.asAdminDb();
    expect(await db.count("select 1 from public.notifications where kind = 'announcement' and user_id = $1", [fan])).toBe(1);
    expect(await db.count("select 1 from public.notifications where kind = 'announcement' and user_id = $1", [f])).toBe(0);
    const home = await rpc<{ title: string; board: { id: string } }[]>(fan, "public.home_announcements(10)");
    expect(home.map((a) => a.title)).toEqual(["Auditions"]);
    expect(await rpc(stranger, "public.home_announcements(10)")).toEqual([]);
    // Images must sit in the board's folder.
    await db.as(f);
    expect(
      await db.fails("insert into public.announcements (board_id, author_id, title, body, image_path) values ($1, $2, 'x', 'y', 'elsewhere/a.webp')", [s.board, f]),
    ).toBe("22023");
  });

  it("lets coordinators fix wording only, and holds the daily limit", async () => {
    const s = await slot();
    const f = await member();
    await rpc(f, "public.claim_board($1, $2)", [s.board, s.key]);
    await db.as(f);
    const [a] = await db.query<{ id: string }>(
      "insert into public.announcements (board_id, author_id, title, body) values ($1, $2, 'One', 'Body') returning id",
      [s.board, f],
    );
    await db.query("update public.announcements set title = 'One, fixed' where id = $1", [a.id]);
    expect(await db.fails("update public.announcements set created_at = now() - interval '2 days' where id = $1", [a.id])).toBe("42501");
    expect(await db.fails("update public.announcements set image_path = 'x/y.webp' where id = $1", [a.id])).toBe("42501");
    expect(await db.fails("update public.announcements set removed_at = null where id = $1", [a.id])).toBe("42501");
    await db.query("insert into public.announcements (board_id, author_id, title, body) values ($1, $2, 'Two', 'Body')", [s.board, f]);
    expect(
      await db.fails("insert into public.announcements (board_id, author_id, title, body) values ($1, $2, 'Three', 'Body')", [s.board, f]),
    ).toBe("23514");
  });

  it("decides role requests only through the function", async () => {
    const s = await slot();
    const f = await member();
    await rpc(f, "public.claim_board($1, $2)", [s.board, s.key]);
    const m = await member();
    const code = await joinCode(f, s.board);
    await rpc(m, "public.join_board($1, $2)", [s.board, code]);
    await db.as(m);
    const [q] = await db.query<{ id: string }>(
      "insert into public.board_role_requests (board_id, user_id, title) values ($1, $2, 'Lead') returning id",
      [s.board, m],
    );
    await db.as(f);
    expect(await db.fails("update public.board_role_requests set status = 'approved' where id = $1", [q.id])).toBe("42501");
  });
});
