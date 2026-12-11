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
    [id, `2026A7PS${String(7500 + n).padStart(4, "0")}P`],
  );
  return id;
}
async function admin() {
  const id = await member("Fest Admin");
  await db.asAdminDb();
  await db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [id]);
  return id;
}
type R = { ok: boolean; error?: string };
const setFest = async (who: string, startsMin: number, endsMin: number, extra: Partial<{ primary: string; notify: boolean }> = {}) => {
  await db.asMfa(who);
  const [row] = await db.query<{ r: R }>(
    `select public.admin_set_fest(now() + make_interval(mins => $1), now() + make_interval(mins => $2),
       'Three days of music and dust', 'Fest week: see you at the stage', 'I''m here', $3, '#0f6767', $4) as r`,
    [startsMin, endsMin, extra.primary ?? "#b8461f", extra.notify ?? false],
  );
  return row.r;
};
const state = async (who: string) => {
  await db.as(who);
  const [row] = await db.query<{ s: Record<string, unknown> }>("select public.fest_state() as s");
  return row.s;
};

describe("fest mode", () => {
  it("only an admin with a second factor sets it, with safe colours and a short window", async () => {
    const a = await admin();
    const u = await member();
    await db.as(u);
    expect(await db.fails("update public.fest_config set tagline = 'x' where id = 1")).toBe("42501");
    await db.as(a); // no second factor
    const [noMfa] = await db.query<{ r: R }>(
      "select public.admin_set_fest(now(), now() + interval '1 day', 't', null, null, null, null) as r",
    );
    expect(noMfa.r.ok).toBe(false);
    expect((await setFest(a, 0, 60, { primary: "red; } body { display:none" })).error).toBe("colour");
    expect((await setFest(a, 0, 60 * 24 * 20)).error).toBe("window");
    expect((await setFest(a, -1, 60)).ok).toBe(true);
  });

  it("shows the theme and badge only while the flag is on and the fest is running", async () => {
    const a = await admin();
    const u = await member();
    const viewer = await member();
    await setFest(a, -1, 60);
    expect((await state(u)).active).toBe(false); // flag off
    await db.setFlag("fest_mode", true);
    expect(await state(u)).toMatchObject({ active: true, primary: "#b8461f", badge_label: "I'm here", here: false });

    await db.as(u);
    await db.query("insert into public.fest_badges (user_id) values ($1)", [u]);
    expect((await state(u)).here).toBe(true);
    await db.as(viewer);
    const [shown] = await db.query<{ b: boolean }>("select public.fest_badge_shown($1) as b", [u]);
    expect(shown.b).toBe(true);
    expect(await db.count("select * from public.fest_badges")).toBe(0); // the table itself stays private

    // A blocked viewer doesn't see it.
    await db.as(u);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [u, viewer]);
    await db.as(viewer);
    const [blocked] = await db.query<{ b: boolean }>("select public.fest_badge_shown($1) as b", [u]);
    expect(blocked.b).toBe(false);

    // When the fest is over the badge is gone, and the hourly job clears it.
    await db.asAdminDb();
    await db.query("update public.fest_config set starts_at = now() - interval '2 days', ends_at = now() - interval '1 minute'");
    expect((await state(u)).active).toBe(false);
    await db.asAdminDb();
    const [cleared] = await db.query<{ n: number }>("select private.clear_fest_badges() as n");
    expect(Number(cleared.n)).toBe(1);
  });

  it("can't be joined before it starts, and a new window clears old badges", async () => {
    const a = await admin();
    const u = await member();
    await db.setFlag("fest_mode", true);
    await setFest(a, 60, 120);
    await db.as(u);
    expect(await db.fails("insert into public.fest_badges (user_id) values ($1)", [u])).toBe("42501");
    await setFest(a, -1, 120);
    await db.as(u);
    await db.query("insert into public.fest_badges (user_id) values ($1)", [u]);
    await setFest(a, -1, 180);
    await db.asAdminDb();
    expect(await db.count("select * from public.fest_badges")).toBe(0);
  });

  it("sends the optional heads-up only to people who turned fest updates on", async () => {
    const a = await admin();
    const fan = await member();
    const quiet = await member();
    await db.setFlag("fest_mode", true);
    await db.asAdminDb();
    await db.query("update public.notification_settings set fest_updates = true where user_id = $1", [fan]);
    await setFest(a, 30, 120, { notify: true });
    await db.asAdminDb();
    expect(await db.count("select * from public.notifications where kind = 'fest_update' and user_id = $1", [fan])).toBe(1);
    expect(await db.count("select * from public.notifications where kind = 'fest_update' and user_id = $1", [quiet])).toBe(0);
  });
});
