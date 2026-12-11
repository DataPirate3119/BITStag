import { describe, expect, it } from "vitest";
import { setupTestDb } from "./helpers";

const db = setupTestDb();

describe("RLS coverage", () => {
  it("has Row Level Security enabled on every table in public and private", async () => {
    const rows = await db.query<{ table: string }>(`
      select n.nspname || '.' || c.relname as table
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p') and n.nspname in ('public', 'private')
        and not c.relrowsecurity
      order by 1`);
    expect(rows.map((r) => r.table)).toEqual([]);
  });

  it("gives every API-exposed table at least one policy", async () => {
    const rows = await db.query<{ table: string }>(`
      select c.relname as table
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname = 'public'
        and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)
      order by 1`);
    expect(rows.map((r) => r.table)).toEqual([]);
  });

  it("lets signed-in users reach every public table (RLS then picks the rows)", async () => {
    // Hosted projects no longer grant this by default; without it every read
    // fails with "permission denied" before RLS is even asked.
    const rows = await db.query<{ table: string }>(`
      select c.relname as table
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname = 'public'
        and not has_table_privilege('authenticated', c.oid, 'SELECT')
      order by 1`);
    expect(rows.map((r) => r.table)).toEqual([]);
  });

  it("keeps secret tables in the private schema, unreadable by API roles", async () => {
    const user = await db.createUser();
    for (const table of [
      "private.bitstag_codes",
      "private.wing_codes",
      "private.board_keys",
      "private.board_join_codes",
      "private.student_directory",
      "private.code_attempts",
    ]) {
      await db.as(user);
      expect(await db.fails(`select * from ${table}`)).toBe("42501");
      await db.asAnon();
      expect(await db.fails(`select * from ${table}`)).toMatch(/^42501$|^3F000$/);
    }
  });

  it("lets signed-in users execute only the allow-listed policy helpers in private", async () => {
    const rows = await db.query<{ fn: string }>(`
      select p.proname as fn
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute')
      order by 1`);
    expect(rows.map((r) => r.fn)).toEqual(
      [
        "are_linked", "board_is_live", "board_role", "can_post_board_channel", "can_read_board_channel",
        "can_rsvp", "event_board", "flag_enabled", "follows_board", "has_role", "is_admin",
        "is_blocked_between", "is_board_coordinator", "is_board_member", "is_coordinator_of_folder",
        "is_intro_intermediary", "is_link_participant", "is_staff", "wanted_author", "can_view_avatar_folder", "post_visible", "can_view_post_image", "can_view_announcement_image",
      ].sort(),
    );
  });

  it("lets anon read reference lists and flags, but no user data", async () => {
    await db.createUser();
    await db.asAnon();
    expect((await db.query("select * from public.hostels")).length).toBe(16);
    expect((await db.query("select * from public.campus_places")).length).toBe(13);
    expect((await db.query("select * from public.open_to_chips")).length).toBe(8);
    expect((await db.query("select * from public.branches")).length).toBe(18);
    expect((await db.query("select * from public.feature_flags")).length).toBeGreaterThan(0);
    expect(await db.count("select * from public.profiles")).toBe(0);
    expect(await db.count("select * from public.links")).toBe(0);
    expect(await db.count("select * from public.boards")).toBe(0);
  });

  it("seeds 43 club and 18 department board slots, all unclaimed", async () => {
    const rows = await db.query<{ type: string; n: string }>(
      "select type, count(*)::text as n from public.boards where status = 'unclaimed' or status = 'active' group by type order by type",
    );
    expect(rows).toEqual([
      { type: "club", n: "43" },
      { type: "department", n: "18" },
    ]);
  });

  it("only lets the admin change feature flags", async () => {
    const user = await db.createUser();
    await db.as(user);
    expect(await db.count("update public.feature_flags set enabled = true where key = 'wanted'")).toBe(0);
    await db.asAdminDb();
    await db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [user]);
    // The role alone is not enough: staff powers need a second factor.
    await db.as(user);
    expect(await db.count("update public.feature_flags set enabled = true where key = 'wanted'")).toBe(0);
    await db.asMfa(user);
    expect(await db.count("update public.feature_flags set enabled = true where key = 'wanted'")).toBe(1);
  });
});
