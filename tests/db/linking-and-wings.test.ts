import { beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, sortedPair } from "./helpers";

const db = setupTestDb();

let n = 0;
async function member(opts: { name?: string; hostel?: string } = {}) {
  const id = await db.createUser({ name: opts.name });
  n += 1;
  await db.asAdminDb();
  await db.query(
    `update public.profiles set student_id = $2, branch_code = 'A7', hostel_id = $3,
       onboarded_at = now(), consent_at = now()
     where id = $1`,
    [id, `2026A7PS${String(6000 + n).padStart(4, "0")}P`, opts.hostel ?? "budh"],
  );
  return id;
}

type Result = { ok: boolean; error?: string; link_id?: string; wing_id?: string; already?: boolean };

async function codeOf(user: string) {
  await db.asAdminDb();
  const [r] = await db.query<{ code: string }>("select code from private.bitstag_codes where user_id = $1", [user]);
  return r.code;
}
function wrong(code: string) {
  return code === "000000" ? "000001" : "000000";
}
async function redeem(sender: string, target: string, code: string, via = "code") {
  await db.as(sender);
  const [r] = await db.query<{ r: Result }>("select public.redeem_code($1, $2, $3) as r", [target, code, via]);
  return r.r;
}
async function linked(a: string, b: string) {
  await db.asAdminDb();
  const [x, y] = sortedPair(a, b);
  const rows = await db.query("select 1 from public.links where user_a = $1 and user_b = $2", [x, y]);
  return rows.length === 1;
}
async function attempts(sender: string) {
  await db.asAdminDb();
  const rows = await db.query<{ success: boolean }>(
    "select success from private.code_attempts where sender_id = $1 order by id",
    [sender],
  );
  return rows.map((r) => r.success);
}

describe("my BITStag code", () => {
  it("is shown only to its owner and changes on refresh", async () => {
    const me = await member();
    const code = await codeOf(me);
    await db.as(me);
    const [mine] = await db.query<{ c: { code: string } }>("select public.my_code() as c");
    expect(mine.c.code).toBe(code);
    const [rot] = await db.query<{ c: { code: string } }>("select public.rotate_my_code() as c");
    expect(rot.c.code).toMatch(/^[0-9]{6}$/);
    expect(await codeOf(me)).toBe(rot.c.code);

    await db.asAnon();
    expect(await db.fails("select public.my_code()")).toBe("42501");
  });

  it("is not shown before onboarding", async () => {
    const id = await db.createUser();
    await db.as(id);
    const [r] = await db.query<{ c: unknown }>("select public.my_code() as c");
    expect(r.c).toBeNull();
  });
});

describe("redeeming a code", () => {
  let a: string;
  let b: string;
  beforeEach(async () => {
    a = await member({ name: "Asha" });
    b = await member({ name: "Bilal" });
  });

  it("links both people with the right code, notifies the target, and needs the target", async () => {
    const r = await redeem(a, b, await codeOf(b), "qr");
    expect(r).toMatchObject({ ok: true });
    expect(await linked(a, b)).toBe(true);
    await db.asAdminDb();
    const [l] = await db.query<{ origin: string }>("select origin from public.links where id = $1", [r.link_id]);
    expect(l.origin).toBe("qr");
    const notes = await db.query("select 1 from public.notifications where user_id = $1 and kind = 'new_link'", [b]);
    expect(notes).toHaveLength(1);

    // Redeeming again reports the existing link.
    expect(await redeem(a, b, "garbage")).toMatchObject({ ok: true, already: true });
    // Without a target nothing happens.
    expect(await redeem(a, null as unknown as string, await codeOf(b))).toMatchObject({ ok: false, error: "unavailable" });
    expect(await attempts(a)).toEqual([true]);
  });

  it("refuses a wrong code with a generic error, logs it, and does not link", async () => {
    const r = await redeem(a, b, wrong(await codeOf(b)));
    expect(r).toEqual({ ok: false, error: "invalid" });
    expect(await linked(a, b)).toBe(false);
    expect(await attempts(a)).toEqual([false]);
  });

  it("refuses yourself, unknown people and suspended people", async () => {
    expect(await redeem(a, a, await codeOf(a))).toMatchObject({ error: "self" });
    expect(await redeem(a, "00000000-0000-4000-8000-000000000000", "123456")).toMatchObject({ error: "unavailable" });
    await db.asAdminDb();
    await db.query("update public.profiles set status = 'suspended' where id = $1", [b]);
    expect(await redeem(a, b, await codeOf(b))).toMatchObject({ error: "unavailable" });
  });

  it("refuses a link across a block, in either direction", async () => {
    await db.asAdminDb();
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [b, a]);
    expect(await redeem(a, b, await codeOf(b))).toMatchObject({ ok: false, error: "unavailable" });
    expect(await redeem(b, a, await codeOf(a))).toMatchObject({ ok: false, error: "unavailable" });
    expect(await linked(a, b)).toBe(false);
  });

  it("locks a sender-target pair after 5 failures, even for the right code", async () => {
    const code = await codeOf(b);
    for (let i = 0; i < 5; i++) expect((await redeem(a, b, wrong(code))).error).toBe("invalid");
    expect(await redeem(a, b, code)).toMatchObject({ ok: false, error: "too_many" });
    expect(await linked(a, b)).toBe(false);
    // Another sender is not affected.
    const c = await member();
    expect(await redeem(c, b, code)).toMatchObject({ ok: true });
  });

  it("stops a sender after 20 failures in a day across targets", async () => {
    const targets = [];
    for (let i = 0; i < 5; i++) targets.push(await member());
    for (const t of targets.slice(0, 4)) {
      const code = await codeOf(t);
      for (let i = 0; i < 5; i++) await redeem(a, t, wrong(code));
    }
    const last = targets[4];
    expect(await redeem(a, last, await codeOf(last))).toMatchObject({ ok: false, error: "too_many" });
  });

  it("rotates the target's code and tells them after 10 failures from anyone", async () => {
    const original = await codeOf(b);
    const senders = [await member(), await member()];
    for (const s of senders) for (let i = 0; i < 5; i++) await redeem(s, b, wrong(original));
    await db.asAdminDb();
    const [row] = await db.query<{ code: string; failures_since_rotation: number }>(
      "select code, failures_since_rotation from private.bitstag_codes where user_id = $1",
      [b],
    );
    expect(row.failures_since_rotation).toBe(0);
    const notes = await db.query("select 1 from public.notifications where user_id = $1 and kind = 'code_auto_rotated'", [b]);
    expect(notes).toHaveLength(1);
    // The old code no longer works for a fresh sender if it changed.
    if (row.code !== original) {
      expect(await redeem(a, b, original)).toMatchObject({ error: "invalid" });
    }
  });

  it("rotates the target's code after a link when they ask for it, and keeps the link", async () => {
    await db.asAdminDb();
    await db.query("update public.profiles set rotate_code_on_link = true where id = $1", [b]);
    await db.query("update private.bitstag_codes set code = '111111' where user_id = $1", [b]);
    expect(await redeem(a, b, "111 111")).toMatchObject({ ok: true });
    expect(await codeOf(b)).toMatch(/^[0-9]{6}$/);
    // A refresh never removes links.
    await db.as(b);
    await db.query("select public.rotate_my_code()");
    expect(await linked(a, b)).toBe(true);
  });

  it("does not let users read attempts or codes, or call the helpers", async () => {
    await db.as(a);
    expect(await db.fails("select * from private.code_attempts")).toBe("42501");
    expect(await db.fails("select private.log_attempt('bitstag', $1, $1, true)", [a])).toBe("42501");
    expect(await db.fails("select private.attempts_exhausted('bitstag', $1, $1)", [a])).toBe("42501");
  });
});

describe("unlink, block and notes", () => {
  let a: string;
  let b: string;
  let linkId: string;
  beforeEach(async () => {
    a = await member();
    b = await member();
    linkId = await db.link(a, b);
    await db.query("insert into public.link_notes (link_id, author_id, body, tag) values ($1, $2, 'Met at the mess', 'mess')", [linkId, a]);
  });

  it("unlink removes the link and both notes; either person can do it", async () => {
    await db.as(b);
    const [r] = await db.query<{ r: boolean }>("select public.unlink($1) as r", [a]);
    expect(r.r).toBe(true);
    expect(await linked(a, b)).toBe(false);
    await db.asAdminDb();
    expect(await db.query("select 1 from public.link_notes where link_id = $1", [linkId])).toHaveLength(0);
  });

  it("a stranger cannot unlink other people", async () => {
    const c = await member();
    await db.as(c);
    await db.query("select public.unlink($1)", [a]);
    expect(await linked(a, b)).toBe(true);
  });

  it("blocking ends the link and hides each from the other", async () => {
    await db.as(a);
    const [r] = await db.query<{ r: boolean }>("select public.block_user($1) as r", [b]);
    expect(r.r).toBe(true);
    expect(await linked(a, b)).toBe(false);
    await db.as(b);
    const [p] = await db.query<{ p: unknown }>("select public.get_profile($1) as p", [a]);
    expect(p.p).toBeNull();
    const [d] = await db.query<{ d: unknown }>("select public.relation_details($1) as d", [a]);
    expect(d.d).toBeNull();
    await db.as(a);
    const blocks = await db.query<{ id: string }>("select id from public.my_blocks()");
    expect(blocks.map((x) => x.id)).toEqual([b]);
    await db.query("select public.unblock_user($1)", [b]);
    expect(await db.query("select id from public.my_blocks()")).toHaveLength(0);
  });

  it("a direct insert into blocks also ends the link", async () => {
    await db.as(b);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [b, a]);
    expect(await linked(a, b)).toBe(false);
  });

  it("cannot block yourself", async () => {
    await db.as(a);
    const [r] = await db.query<{ r: boolean }>("select public.block_user($1) as r", [a]);
    expect(r.r).toBe(false);
  });

  it("relation_details shows the link with both notes to the pair only", async () => {
    await db.asAdminDb();
    await db.query("insert into public.link_notes (link_id, author_id, tag) values ($1, $2, 'class')", [linkId, b]);
    await db.as(b);
    type Rel = { relation: string; link: { my_note: unknown; their_note: unknown } | null };
    const [d] = await db.query<{ d: Rel }>("select public.relation_details($1) as d", [a]);
    expect(d.d.relation).toBe("linked");
    expect(d.d.link?.my_note).toEqual({ body: null, tag: "class" });
    expect(d.d.link?.their_note).toEqual({ body: "Met at the mess", tag: "mess" });
    const c = await member();
    await db.as(c);
    const [s] = await db.query<{ d: Rel }>("select public.relation_details($1) as d", [a]);
    expect(s.d).toMatchObject({ relation: "stranger", link: null });
  });

  it("filters blocked words in notes", async () => {
    await db.asAdminDb();
    await db.query("insert into private.blocked_words (word) values ('rudeword') on conflict do nothing");
    await db.as(a);
    expect(
      await db.fails("update public.link_notes set body = 'you rudeword' where link_id = $1 and author_id = $2", [linkId, a]),
    ).toBe("23514");
  });

  it("my_links lists linked people with my own note", async () => {
    await db.as(a);
    const rows = await db.query<{ id: string; note_body: string }>("select id, note_body from public.my_links()");
    expect(rows).toEqual([{ id: b, note_body: "Met at the mess" }]);
    await db.as(b);
    const theirs = await db.query<{ note_body: string | null }>("select note_body from public.my_links()");
    expect(theirs).toEqual([{ note_body: null }]);
  });
});

describe("wings and Wingtags", () => {
  let a: string;
  let b: string;
  let wing: string;
  async function wingCode(id: string) {
    await db.asAdminDb();
    const [r] = await db.query<{ code: string }>("select code from private.wing_codes where wing_id = $1", [id]);
    return r.code;
  }
  async function join(user: string, wingId: string, code: string) {
    await db.as(user);
    const [r] = await db.query<{ r: Result }>("select public.join_wing($1, $2) as r", [wingId, code]);
    return r.r;
  }
  async function membersSeenBy(viewer: string, wingId: string) {
    await db.as(viewer);
    return (await db.query<{ id: string }>("select id from public.wing_members_visible($1)", [wingId])).map((r) => r.id);
  }

  beforeEach(async () => {
    a = await member({ name: "Aditi" });
    b = await member({ name: "Bharat" });
    await db.as(a);
    const [r] = await db.query<{ r: Result }>("select public.create_wing('  Third   floor east ') as r");
    expect(r.r.ok).toBe(true);
    wing = r.r.wing_id!;
  });

  it("creating a wing puts you in it, in your own bhawan, with a tidy name", async () => {
    await db.asAdminDb();
    const [w] = await db.query<{ name: string; hostel_id: string }>("select name, hostel_id from public.wings where id = $1", [wing]);
    expect(w).toEqual({ name: "Third floor east", hostel_id: "budh" });
    await db.as(a);
    const [mine] = await db.query<{ w: { id: string; code: string } }>("select public.my_wing() as w");
    expect(mine.w.id).toBe(wing);
    expect(mine.w.code).toMatch(/^[0-9]{6}$/);
    // Same name again in the same bhawan is refused.
    await db.as(b);
    const [dup] = await db.query<{ r: Result }>("select public.create_wing('third floor EAST') as r");
    expect(dup.r).toMatchObject({ ok: false, error: "exists", wing_id: wing });
  });

  it("limits wing creation to 3 a day", async () => {
    await db.as(a);
    await db.query("select public.create_wing('W2')");
    await db.query("select public.create_wing('W3')");
    const [r] = await db.query<{ r: Result }>("select public.create_wing('W4') as r");
    expect(r.r).toMatchObject({ ok: false, error: "too_many" });
  });

  it("joining needs the wing AND its current Wingtag, and only from the same bhawan", async () => {
    expect(await join(b, wing, wrong(await wingCode(wing)))).toEqual({ ok: false, error: "invalid" });
    expect(await join(b, wing, await wingCode(wing))).toMatchObject({ ok: true, wing_id: wing });
    const outsider = await member({ hostel: "ram" });
    expect(await join(outsider, wing, await wingCode(wing))).toMatchObject({ ok: false, error: "wrong_hostel" });
  });

  it("only members see the Wingtag; any member can refresh it without removing anyone", async () => {
    await join(b, wing, await wingCode(wing));
    await db.as(b);
    const [r] = await db.query<{ r: { code: string } }>("select public.rotate_wingtag() as r");
    expect(await wingCode(wing)).toBe(r.r.code);
    const c = await member();
    await db.as(c);
    const [none] = await db.query<{ w: unknown }>("select public.my_wing() as w");
    expect(none.w).toBeNull();
    const [nope] = await db.query<{ r: unknown }>("select public.rotate_wingtag() as r");
    expect(nope.r).toBeNull();
    await db.asAdminDb();
    expect(await db.query("select 1 from public.wing_members where wing_id = $1", [wing])).toHaveLength(2);
  });

  it("applies the brute-force limits: pair lock after 5, rotate and notify members after 10", async () => {
    const code = await wingCode(wing);
    for (let i = 0; i < 5; i++) await join(b, wing, wrong(code));
    expect(await join(b, wing, code)).toMatchObject({ ok: false, error: "too_many" });
    const c = await member();
    for (let i = 0; i < 5; i++) await join(c, wing, wrong(code));
    await db.asAdminDb();
    const notes = await db.query("select 1 from public.notifications where user_id = $1 and kind = 'wingtag_auto_rotated'", [a]);
    expect(notes).toHaveLength(1);
  });

  it("a wing tie is not a link: no linked-only fields, no chat", async () => {
    await join(b, wing, await wingCode(wing));
    expect(await linked(a, b)).toBe(false);
    await db.asAdminDb();
    await db.query("update public.profiles set room_number = '101' where id = $1", [a]);
    await db.as(b);
    const [p] = await db.query<{ p: Record<string, unknown> }>("select public.get_profile($1) as p", [a]);
    expect(p.p.relation).toBe("stranger");
    expect(p.p.room_number).toBeNull();
    const [x, y] = sortedPair(a, b);
    expect(
      await db.fails("insert into public.direct_messages (user_a, user_b, sender_id, body) values ($1, $2, $3, 'hi')", [x, y, b]),
    ).toBe("42501");
  });

  it("shows wingies only when the viewer can see that person's wing", async () => {
    await join(b, wing, await wingCode(wing));
    // Wing is linked-only by default: a stranger wingmate does not see the tie.
    expect(await membersSeenBy(b, wing)).toEqual([b]);
    await db.as(b);
    const [d] = await db.query<{ d: { wingies: boolean } }>("select public.relation_details($1) as d", [a]);
    expect(d.d.wingies).toBe(false);
    // Make a's wing public: now b sees a as a wingie.
    await db.asAdminDb();
    await db.query("update public.profile_visibility set wing = 'public' where user_id = $1", [a]);
    expect(await membersSeenBy(b, wing)).toEqual([b, a]);
    await db.as(b);
    const [d2] = await db.query<{ d: { wingies: boolean } }>("select public.relation_details($1) as d", [a]);
    expect(d2.d.wingies).toBe(true);
  });

  it("hidden links and blocks hide wing ties too", async () => {
    await join(b, wing, await wingCode(wing));
    await db.asAdminDb();
    await db.query("update public.profile_visibility set wing = 'public' where user_id = $1", [a]);
    await db.query("update public.profiles set links_hidden = true where id = $1", [a]);
    expect(await membersSeenBy(b, wing)).toEqual([b]);
    await db.asAdminDb();
    await db.query("update public.profiles set links_hidden = false where id = $1", [a]);
    expect(await membersSeenBy(b, wing)).toEqual([b, a]);
    await db.asAdminDb();
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [a, b]);
    expect(await membersSeenBy(b, wing)).toEqual([b]);
  });

  it("leaving, or moving bhawan, removes you from the wing", async () => {
    await join(b, wing, await wingCode(wing));
    await db.as(b);
    const [r] = await db.query<{ r: boolean }>("select public.leave_wing() as r");
    expect(r.r).toBe(true);
    await db.as(a);
    await db.query("update public.profiles set hostel_id = 'ram' where id = $1", [a]);
    await db.asAdminDb();
    expect(await db.query("select 1 from public.wing_members where wing_id = $1", [wing])).toHaveLength(0);
  });

  it("refuses wing names with blocked words and anonymous callers", async () => {
    await db.asAdminDb();
    await db.query("insert into private.blocked_words (word) values ('rudeword') on conflict do nothing");
    await db.as(b);
    const [r] = await db.query<{ r: Result }>("select public.create_wing('rudeword wing') as r");
    expect(r.r).toMatchObject({ ok: false, error: "name_not_allowed" });
    await db.asAnon();
    expect(await db.fails("select public.join_wing($1, '123456')", [wing])).toBe("42501");
  });
});
