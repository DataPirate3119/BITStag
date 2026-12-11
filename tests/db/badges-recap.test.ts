import { describe, expect, it } from "vitest";
import { setupTestDb } from "./helpers";

const db = setupTestDb();

let n = 0;
const BRANCHES = ["A1", "A2", "A3", "A4", "A7", "B1"];
async function member(branch = "A7", name?: string) {
  const id = await db.createUser({ name });
  n += 1;
  await db.asAdminDb();
  await db.query(
    `update public.profiles set student_id = $2, branch_code = $3, hostel_id = 'budh', onboarded_at = now(), consent_at = now()
     where id = $1`,
    [id, `2026${branch}PS${String(8000 + n).padStart(4, "0")}P`, branch],
  );
  return id;
}
async function rpc<T>(who: string, sql: string, params: unknown[] = []) {
  await db.as(who);
  const [row] = await db.query<{ r: T }>(`select ${sql} as r`, params);
  return row.r;
}
type Badges = { stats: Record<string, number>; badges: { id: string; earned_at: string | null; shown: boolean }[] };
const earned = (b: Badges) => b.badges.filter((x) => x.earned_at).map((x) => x.id).sort();

describe("badges", () => {
  it("are earned from links, private until shown, and never listed for blocked people", async () => {
    const me = await member();
    const friends = [];
    for (const b of BRANCHES.slice(0, 5)) friends.push(await member(b));
    for (const f of friends) await db.link(me, f);
    const mine = await rpc<Badges>(me, "public.my_badges()");
    expect(earned(mine)).toEqual(["cross_branch_connector", "first_link"]);
    expect(mine.stats.branches).toBe(5);

    // Others see nothing until it's switched on, and can't read the table.
    const other = friends[0];
    expect(await rpc(other, "public.profile_badges($1)", [me])).toEqual([]);
    await db.as(other);
    expect(await db.count("select * from public.user_badges where user_id = $1", [me])).toBe(0);
    expect(await db.fails("insert into public.user_badges (user_id, badge_id) values ($1, 'hundred_links')", [other])).toBe("42501");

    await db.as(me);
    await db.query("update public.user_badges set shown = true where user_id = $1 and badge_id = 'first_link'", [me]);
    expect(await db.fails("update public.user_badges set earned_at = now() - interval '1 year' where user_id = $1", [me])).toBe("42501");
    expect((await rpc<{ id: string }[]>(other, "public.profile_badges($1)", [me])).map((b) => b.id)).toEqual(["first_link"]);

    await db.as(me);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [me, other]);
    expect(await rpc(other, "public.profile_badges($1)", [me])).toEqual([]);
  });

  it("stop being awarded when the flag is off", async () => {
    await db.setFlag("badges", false);
    const a = await member();
    const b = await member();
    await db.link(a, b);
    await db.asAdminDb();
    expect(await db.count("select * from public.user_badges where user_id = $1", [a])).toBe(0);
    expect(await rpc(a, "public.my_badges()", [])).toBeNull();
  });
});

describe("year-in-links recap", () => {
  it("counts only the year's links and intros, with no names, readable by the owner alone", async () => {
    const me = await member();
    const x = await member("A1");
    const y = await member("B1");
    const old = await member("A2");
    await db.link(me, x);
    await db.link(me, y);
    await db.link(me, old);
    await db.asAdminDb();
    await db.query("update public.links set created_at = now() - interval '2 years' where $1 in (user_a, user_b) and $2 in (user_a, user_b)", [me, old]);
    const [link] = await db.query<{ id: string }>("select id from public.links where $1 in (user_a, user_b) and $2 in (user_a, user_b)", [me, x]);
    await db.query("insert into public.link_notes (link_id, author_id, tag) values ($1, $2, 'library')", [link.id, me]);

    await db.query("select private.build_recaps((now() at time zone 'Asia/Kolkata')::date)");
    const r = await rpc<{ summary: Record<string, unknown> }>(me, "public.my_recap()");
    expect(r.summary).toMatchObject({ links: 2, branches: 2, hostels: 1, top_tag: "library", intros: 0, partial: false });
    expect(JSON.stringify(r)).not.toContain(x);
    await db.as(x);
    expect(await db.count("select * from public.link_recaps where user_id = $1", [me])).toBe(0);
  });

  it("runs only on the year end, once, and tells each person", async () => {
    const me = await member();
    const x = await member();
    await db.link(me, x);
    await db.asAdminDb();
    // Make today the year end.
    await db.query(
      "update public.app_settings set value = jsonb_build_object('month', extract(month from (now() at time zone 'Asia/Kolkata'))::int, 'day', extract(day from (now() at time zone 'Asia/Kolkata'))::int) where key = 'academic_year_end'",
    );
    const [first] = await db.query<{ n: number }>("select private.run_recaps() as n");
    expect(Number(first.n)).toBeGreaterThanOrEqual(2);
    expect(await db.count("select * from public.link_recaps where user_id = $1", [me])).toBe(1);
    const [again] = await db.query<{ n: number }>("select private.run_recaps() as n");
    expect(Number(again.n)).toBe(0);
    expect(await db.count("select * from public.notifications where kind = 'recap_ready' and user_id = $1", [me])).toBe(1);
  });

  it("lets only an admin with a second factor build a partial preview", async () => {
    const admin = await member();
    const x = await member();
    await db.link(admin, x);
    await db.asAdminDb();
    await db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [admin]);
    expect(await rpc<{ ok: boolean }>(x, "public.admin_build_recaps()")).toMatchObject({ ok: false });
    await db.asMfa(admin);
    const [r] = await db.query<{ r: { ok: boolean; count: number } }>("select public.admin_build_recaps() as r");
    expect(r.r.ok).toBe(true);
    await db.asAdminDb();
    expect(await db.count("select * from public.notifications where kind = 'recap_ready'")).toBe(0);
  });
});
