import { beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, sortedPair } from "./helpers";

const db = setupTestDb();

let n = 0;
async function member(name?: string) {
  const id = await db.createUser({ name });
  n += 1;
  await db.asAdminDb();
  await db.query(
    "update public.profiles set student_id = $2, branch_code = 'A7', hostel_id = 'budh', onboarded_at = now(), consent_at = now() where id = $1",
    [id, `2026A7PS${String(7000 + n).padStart(4, "0")}P`],
  );
  return id;
}
async function makeAdmin(id: string, role: "admin" | "moderator" = "admin") {
  await db.asAdminDb();
  await db.query("insert into public.user_roles (user_id, role) values ($1, $2)", [id, role]);
}
type R = { ok: boolean; error?: string; already?: boolean; report_id?: string; boards?: unknown[] };
async function report(by: string, kind: string, target: string, reason = "Spam", imp = false) {
  await db.as(by);
  const [r] = await db.query<{ r: R }>("select public.file_report($1::public.report_target, $2, $3, $4) as r", [kind, target, reason, imp]);
  return r.r;
}

describe("strong login for staff", () => {
  it("needs a second factor for admin powers, and says so in my_staff_status", async () => {
    const admin = await member();
    await makeAdmin(admin);
    await db.as(admin);
    const [s] = await db.query<{ s: { roles: string[]; aal2: boolean } }>("select public.my_staff_status() as s");
    expect(s.s).toEqual({ roles: ["admin"], aal2: false });
    expect(await db.query("select * from public.admin_reports()")).toHaveLength(0);
    const [f] = await db.query<{ ok: boolean }>("select public.admin_set_flag('wanted', true) as ok");
    expect(f.ok).toBe(false);
    await db.asMfa(admin);
    const [g] = await db.query<{ ok: boolean }>("select public.admin_set_flag('wanted', true) as ok");
    expect(g.ok).toBe(true);
    const audit = await db.query<{ action: string }>("select action from public.audit_log");
    expect(audit.map((a) => a.action)).toContain("flag_set");
  });

  it("gives ordinary users nothing", async () => {
    const u = await member();
    await db.asMfa(u);
    const [s] = await db.query<{ s: { roles: string[] } }>("select public.my_staff_status() as s");
    expect(s.s.roles).toEqual([]);
    const [r] = await db.query<{ ok: boolean }>("select public.admin_set_user_status($1, 'suspended') as ok", [u]);
    expect(r.ok).toBe(false);
    expect(await db.query("select * from public.admin_find_users('Test')")).toHaveLength(0);
  });
});

describe("reports", () => {
  let a: string;
  let b: string;
  let admin: string;
  beforeEach(async () => {
    a = await member("Asha");
    b = await member("Bilal");
    admin = await member("Admin");
    await makeAdmin(admin);
  });

  it("files a report, alerts admins, and ignores duplicates", async () => {
    const r = await report(a, "user", b, "Pretending to be someone else", true);
    expect(r.ok).toBe(true);
    expect(await report(a, "user", b)).toMatchObject({ ok: true, already: true });
    await db.asAdminDb();
    const alerts = await db.query("select 1 from public.notifications where user_id = $1 and kind = 'new_report'", [admin]);
    expect(alerts).toHaveLength(1);
    const [row] = await db.query<{ is_impersonation: boolean }>("select is_impersonation from public.reports where id = $1", [r.report_id]);
    expect(row.is_impersonation).toBe(true);
  });

  it("refuses bad targets, yourself, and more than 10 a day", async () => {
    expect(await report(a, "user", "not-a-user")).toMatchObject({ ok: false, error: "invalid" });
    expect(await report(a, "user", a)).toMatchObject({ ok: false, error: "self" });
    expect(await report(a, "user", b, "   ")).toMatchObject({ ok: false, error: "invalid" });
    expect(await report(a, "message", "00000000-0000-4000-8000-000000000000")).toMatchObject({ ok: false, error: "invalid" });
    const others = [];
    for (let i = 0; i < 11; i++) others.push(await member());
    for (const o of others.slice(0, 10)) expect((await report(a, "user", o)).ok).toBe(true);
    expect(await report(a, "user", others[10])).toMatchObject({ ok: false, error: "too_many" });
  });

  it("lets staff work the queue with MFA, and logs it", async () => {
    const r = await report(a, "user", b);
    const mod = await member();
    await makeAdmin(mod, "moderator");
    await db.asMfa(mod);
    const queue = await db.query<{ id: string; target_label: string; reporter_name: string }>("select * from public.admin_reports()");
    expect(queue).toHaveLength(1);
    expect(queue[0].target_label).toContain("Bilal");
    expect(queue[0].reporter_name).toBe("Asha");
    const [ok] = await db.query<{ ok: boolean }>("select public.admin_resolve_report($1, 'dismissed', 'Not a problem') as ok", [r.report_id]);
    expect(ok.ok).toBe(true);
    expect(await db.query("select * from public.admin_reports()")).toHaveLength(0);
    // Moderators are not admins: they cannot suspend.
    const [s] = await db.query<{ ok: boolean }>("select public.admin_set_user_status($1, 'suspended') as ok", [b]);
    expect(s.ok).toBe(false);
  });
});

describe("admin actions", () => {
  let admin: string;
  let u: string;
  beforeEach(async () => {
    admin = await member("Admin");
    u = await member("User");
    await makeAdmin(admin);
  });

  it("suspends and restores a user, hiding them while suspended", async () => {
    await db.asMfa(admin);
    const [r] = await db.query<{ ok: boolean }>("select public.admin_set_user_status($1, 'suspended', 'spam') as ok", [u]);
    expect(r.ok).toBe(true);
    const other = await member();
    await db.as(other);
    const [p] = await db.query<{ p: unknown }>("select public.get_profile($1) as p", [u]);
    expect(p.p).toBeNull();
    await db.asMfa(admin);
    await db.query("select public.admin_set_user_status($1, 'active')", [u]);
    // The admin cannot suspend themselves.
    const [self] = await db.query<{ ok: boolean }>("select public.admin_set_user_status($1, 'suspended') as ok", [admin]);
    expect(self.ok).toBe(false);
  });

  it("finds users by name, Student ID or email, and shows one in detail", async () => {
    await db.asMfa(admin);
    const byName = await db.query<{ id: string }>("select id from public.admin_find_users('User')");
    expect(byName.map((x) => x.id)).toContain(u);
    const [d] = await db.query<{ d: { student_id: string } }>("select public.admin_user($1) as d", [u]);
    const byId = await db.query<{ id: string }>("select id from public.admin_find_users($1)", [d.d.student_id]);
    expect(byId.map((x) => x.id)).toEqual([u]);
  });

  it("reassigns a Student ID: the old holder loses it and goes to review", async () => {
    await db.asAdminDb();
    const [{ student_id }] = await db.query<{ student_id: string }>("select student_id from public.profiles where id = $1", [u]);
    const real = await member("Real Owner");
    await db.asMfa(admin);
    const [r] = await db.query<{ r: R }>("select public.admin_reassign_student_id($1, $2, 'impersonation') as r", [real, student_id]);
    expect(r.r.ok).toBe(true);
    await db.asAdminDb();
    const rows = await db.query<{ id: string; student_id: string | null; id_verification: string }>(
      "select id, student_id, id_verification from public.profiles where id in ($1, $2)",
      [u, real],
    );
    expect(rows.find((x) => x.id === u)).toMatchObject({ student_id: null, id_verification: "pending_review" });
    expect(rows.find((x) => x.id === real)).toMatchObject({ student_id, id_verification: "verified" });
    // The previous holder lands in the ID-check queue.
    await db.asMfa(admin);
    const queue = await db.query<{ user_id: string }>("select user_id from public.admin_verification_queue()");
    expect(queue.map((q) => q.user_id)).toContain(u);
    // Users still cannot change their own ID.
    await db.as(real);
    expect(await db.fails("update public.profiles set student_id = '2026A7PS9999P' where id = $1", [real])).toBe("42501");
  });

  it("deletes reported content and refuses kinds that are suspended instead", async () => {
    const other = await member();
    const linkA = sortedPair(u, other);
    await db.link(u, other);
    await db.asAdminDb();
    const [m] = await db.query<{ id: string }>(
      "insert into public.direct_messages (user_a, user_b, sender_id, body) values ($1, $2, $3, 'rude') returning id",
      [linkA[0], linkA[1], u],
    );
    await db.query("insert into public.profile_prompts (user_id, position, body) values ($1, 1, 'Ask me about x')", [u]);
    await db.asMfa(admin);
    const [d1] = await db.query<{ ok: boolean }>("select public.admin_delete_content('message', $1) as ok", [m.id]);
    const [d2] = await db.query<{ ok: boolean }>("select public.admin_delete_content('profile_prompt', $1) as ok", [`${u}:1`]);
    const [d3] = await db.query<{ ok: boolean }>("select public.admin_delete_content('user', $1) as ok", [u]);
    expect([d1.ok, d2.ok, d3.ok]).toEqual([true, true, false]);
    await db.asAdminDb();
    expect(await db.query("select 1 from public.direct_messages where id = $1", [m.id])).toHaveLength(0);
  });

  it("grants and revokes moderators but never removes the admin's own role", async () => {
    await db.asMfa(admin);
    await db.query("select public.admin_set_role($1, 'moderator', true)", [u]);
    await db.asAdminDb();
    expect(await db.query("select 1 from public.user_roles where user_id = $1", [u])).toHaveLength(1);
    await db.asMfa(admin);
    const [r] = await db.query<{ ok: boolean }>("select public.admin_set_role($1, 'admin', false) as ok", [admin]);
    expect(r.ok).toBe(false);
  });

  it("approves a pending Student ID check", async () => {
    await db.asAdminDb();
    await db.query("update public.profiles set id_verification = 'pending_review' where id = $1", [u]);
    const [v] = await db.query<{ id: string }>(
      "insert into public.verification_reviews (user_id, submitted_student_id, reason) values ($1, '2026A7PS0001P', 'no_directory_entry') returning id",
      [u],
    );
    await db.asMfa(admin);
    expect(await db.query("select * from public.admin_verification_queue()")).toHaveLength(1);
    await db.query("select public.admin_resolve_verification($1, true)", [v.id]);
    await db.asAdminDb();
    const [p] = await db.query<{ id_verification: string }>("select id_verification from public.profiles where id = $1", [u]);
    expect(p.id_verification).toBe("verified");
  });
});

describe("delete my account", () => {
  it("removes the account and everything attached to it", async () => {
    const me = await member("Leaving");
    const friend = await member();
    const linkId = await db.link(me, friend);
    await db.query("insert into public.link_notes (link_id, author_id, body) values ($1, $2, 'hi')", [linkId, friend]);
    await db.as(me);
    await db.query("select public.create_wing('Exit wing')");
    await db.query("select public.file_report('user', $1, 'test')", [friend]);
    const [r] = await db.query<{ r: R }>("select public.delete_my_account() as r");
    expect(r.r.ok).toBe(true);
    await db.asAdminDb();
    for (const sql of [
      "select 1 from auth.users where id = $1",
      "select 1 from public.profiles where id = $1",
      "select 1 from public.links where user_a = $1 or user_b = $1",
      "select 1 from public.wing_members where user_id = $1",
      "select 1 from private.bitstag_codes where user_id = $1",
      "select 1 from public.notification_settings where user_id = $1",
    ]) {
      expect(await db.query(sql, [me])).toHaveLength(0);
    }
    expect(await db.query("select 1 from public.link_notes where link_id = $1", [linkId])).toHaveLength(0);
    // Reports they filed stay for moderation, without their name.
    const [rep] = await db.query<{ reporter_id: string | null }>("select reporter_id from public.reports");
    expect(rep.reporter_id).toBeNull();
  });

  it("asks a board's only coordinator to hand over first, then alerts the admin", async () => {
    const me = await member();
    const admin = await member();
    await makeAdmin(admin);
    await db.asAdminDb();
    const [b] = await db.query<{ id: string }>("insert into public.boards (name, type, status) values ('Test Club', 'club', 'active') returning id");
    await db.query("insert into public.board_members (board_id, user_id, role) values ($1, $2, 'founder')", [b.id, me]);
    await db.as(me);
    const [r] = await db.query<{ r: R }>("select public.delete_my_account() as r");
    expect(r.r).toMatchObject({ ok: false, error: "sole_coordinator" });
    const [r2] = await db.query<{ r: R }>("select public.delete_my_account(true) as r");
    expect(r2.r.ok).toBe(true);
    await db.asAdminDb();
    expect(
      await db.query("select 1 from public.notifications where user_id = $1 and kind = 'board_without_coordinator'", [admin]),
    ).toHaveLength(1);
  });

  it("refuses anonymous callers", async () => {
    await db.asAnon();
    expect(await db.fails("select public.delete_my_account()")).toBe("42501");
  });
});
