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
async function rpc<T = unknown>(who: string, sql: string, params: unknown[] = []) {
  await db.as(who);
  const [row] = await db.query<{ r: T }>(`select ${sql} as r`, params);
  return row.r;
}
const post = async (who: string, body: string, hours = 2, category = "sports") => {
  await db.as(who);
  const [r] = await db.query<{ id: string }>(
    "insert into public.wanted_posts (author_id, category, body, duration_hours) values ($1, $2, $3, $4) returning id",
    [who, category, body, hours],
  );
  return r.id;
};

describe("check-in status", () => {
  it("shows a check-in to linked people only, for 2 hours, never to blocked people", async () => {
    const [me, friend, other] = [await member(), await member(), await member()];
    await db.link(me, friend);
    await db.setFlag("checkin_status", true);
    await db.as(me);
    await db.query("insert into public.checkins (user_id, place_id, open_to_meet) values ($1, 'library', true)", [me]);
    // Times are set by the database.
    expect(await db.fails("update public.checkins set expires_at = now() + interval '9 hours' where user_id = $1", [me])).toBe("42501");
    const seen = await rpc<{ id: string; place: string }[]>(friend, "public.linked_checkins()");
    expect(seen.map((c) => [c.id, c.place])).toEqual([[me, "Library"]]);
    expect(await rpc(other, "public.linked_checkins()")).toEqual([]);
    await db.as(other);
    expect(await db.count("select 1 from public.checkins")).toBe(0);
    await db.as(friend);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [friend, me]);
    expect(await rpc(friend, "public.linked_checkins()")).toEqual([]);
    await db.setFlag("checkin_status", false);
  });

  it("alerts only linked people who turned check-in alerts on", async () => {
    const [me, on, off] = [await member(), await member(), await member()];
    await db.link(me, on);
    await db.link(me, off);
    await db.setFlag("checkin_status", true);
    await db.asAdminDb();
    await db.query("update public.notification_settings set checkins = true where user_id = $1", [on]);
    await db.as(me);
    await db.query("insert into public.checkins (user_id, place_id, open_to_meet) values ($1, 'sac', true)", [me]);
    await db.query("update public.checkins set place_id = 'library' where user_id = $1", [me]);
    await db.asAdminDb();
    expect(await db.count("select 1 from public.notifications where kind = 'checkin' and user_id = $1", [on])).toBe(1);
    expect(await db.count("select 1 from public.notifications where kind = 'checkin' and user_id = $1", [off])).toBe(0);
    await db.setFlag("checkin_status", false);
  });

  it("refuses check-ins while the feature is off", async () => {
    const me = await member();
    await db.setFlag("checkin_status", false);
    await db.as(me);
    expect(await db.fails("insert into public.checkins (user_id, place_id) values ($1, 'sac')", [me])).toBe("42501");
  });
});

describe("Wanted", () => {
  it("limits active and daily posts, filters bad language, and expires", async () => {
    const me = await member();
    await db.setFlag("wanted", true);
    await db.as(me);
    expect(await db.fails("insert into public.wanted_posts (author_id, category, body, duration_hours) values ($1, 'sports', 'need a 4th, no shit players', 2)", [me])).toBe("23514");
    const a = await post(me, "Need a 4th for badminton tonight");
    await post(me, "Anyone up for chess at SAC?", 24, "other");
    await db.as(me);
    expect(await db.fails("insert into public.wanted_posts (author_id, category, body, duration_hours) values ($1, 'study', 'Study group?', 2)", [me])).toBe("23514");
    expect(await db.fails("update public.wanted_posts set expires_at = now() + interval '10 days' where id = $1", [a])).toBe("42501");
    await db.asAdminDb();
    await db.query("update public.wanted_posts set expires_at = now() - interval '1 minute' where id = $1", [a]);
    await db.query("select private.run_maintenance()");
    expect(await db.count("select 1 from public.wanted_posts where id = $1", [a])).toBe(0);
  });

  it("turns interest into a link only when the poster accepts", async () => {
    const [poster, fan, other] = [await member("Poster"), await member("Fan"), await member("Other")];
    await db.setFlag("wanted", true);
    const p = await post(poster, "Need a 4th for badminton tonight");
    await db.as(fan);
    await db.query("insert into public.wanted_interests (post_id, user_id) values ($1, $2)", [p, fan]);
    await db.as(other);
    await db.query("insert into public.wanted_interests (post_id, user_id) values ($1, $2)", [p, other]);
    // Interested people don't see each other.
    expect(await db.count("select 1 from public.wanted_interests")).toBe(1);
    await db.asAdminDb();
    expect(await db.count("select 1 from public.notifications where kind = 'wanted_interest' and user_id = $1", [poster])).toBe(2);
    const mine = await rpc<{ id: string; interests: { id: string }[] }[]>(poster, "public.list_wanted(null)");
    expect(mine[0].interests).toHaveLength(2);
    const seen = await rpc<{ interests: unknown }[]>(fan, "public.list_wanted(null)");
    expect(seen[0].interests).toBeNull();
    // Only the poster decides.
    expect(await rpc(fan, "public.decide_wanted_interest($1, $2, true)", [p, other])).toEqual({ ok: false, error: "unavailable" });
    expect(await rpc(poster, "public.decide_wanted_interest($1, $2, true)", [p, fan])).toEqual({ ok: true, accepted: true });
    expect(await rpc(poster, "public.decide_wanted_interest($1, $2, false)", [p, other])).toEqual({ ok: true, accepted: false });
    await db.asAdminDb();
    expect(await db.count("select 1 from public.links where origin = 'wanted'")).toBe(1);
    expect(await db.count("select 1 from public.notifications where kind = 'wanted_accepted' and user_id = $1", [fan])).toBe(1);
    // Hidden while the feature is off.
    await db.setFlag("wanted", false);
    expect(await rpc(fan, "public.list_wanted(null)")).toEqual([]);
  });
});

describe("Wanted hardening (Phase 16)", () => {
  it("caps I'm interested at 30 a day and never links a suspended account", async () => {
    await db.setFlag("wanted", true);
    const fan = await member();
    const authors: string[] = [];
    const posts: string[] = [];
    for (let i = 0; i < 16; i++) {
      const a = await member();
      authors.push(a);
      posts.push(await post(a, `Need people ${i}`));
      posts.push(await post(a, `Study group ${i}`, 24, "study"));
    }
    await db.as(fan);
    for (const p of posts.slice(0, 30)) {
      await db.query("insert into public.wanted_interests (post_id, user_id) values ($1, $2)", [p, fan]);
    }
    expect(await db.fails("insert into public.wanted_interests (post_id, user_id) values ($1, $2)", [posts[30], fan])).toBe("23514");

    await db.asAdminDb();
    await db.query("update public.profiles set status = 'suspended' where id = $1", [fan]);
    const r = await rpc<{ ok: boolean; accepted: boolean }>(authors[0], "public.decide_wanted_interest($1, $2, true)", [posts[0], fan]);
    expect(r).toMatchObject({ ok: true, accepted: false });
    await db.asAdminDb();
    expect(await db.count("select * from public.links where origin = 'wanted'")).toBe(0);
  });
});
