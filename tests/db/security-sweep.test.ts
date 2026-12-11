import { describe, expect, it } from "vitest";
import { setupTestDb } from "./helpers";

const db = setupTestDb();

// Phase 16 final pass: whole-schema checks that catch a missed revoke or
// search_path in any future migration.
describe("security sweep", () => {
  it("pins search_path on every SECURITY DEFINER function", async () => {
    const rows = await db.query<{ fn: string }>(`
      select n.nspname || '.' || p.proname as fn
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
      order by 1`);
    expect(rows.map((r) => r.fn)).toEqual([]);
  });

  it("lets signed-out visitors run no database function at all", async () => {
    const rows = await db.query<{ fn: string }>(`
      select n.nspname || '.' || p.proname as fn
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      left join pg_depend d on d.objid = p.oid and d.deptype = 'e'
      where n.nspname in ('public', 'private') and d.objid is null
        and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
        and has_function_privilege('anon', p.oid, 'execute')
      order by 1`);
    // schema_version backs the unauthenticated /api/health check.
    expect(rows.map((r) => r.fn)).toEqual(["public.schema_version"]);
  });

  it("lets signed-out visitors write to no table", async () => {
    const rows = await db.query<{ t: string }>(`
      select c.relname || ':' || priv as t
      from pg_class c join pg_namespace n on n.oid = c.relnamespace,
           unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) priv
      where c.relkind = 'r' and n.nspname in ('public', 'private')
        and has_table_privilege('anon', c.oid, priv)
      order by 1`);
    expect(rows.map((r) => r.t)).toEqual([]);
  });

  it("lets no API role TRUNCATE (which skips RLS)", async () => {
    const rows = await db.query<{ t: string }>(`
      select c.relname as t
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname in ('public', 'private')
        and has_table_privilege('authenticated', c.oid, 'TRUNCATE')
      order by 1`);
    expect(rows.map((r) => r.t)).toEqual([]);
  });

  it("keeps tables created later locked for signed-out visitors", async () => {
    await db.asAdminDb();
    await db.query("create table public.sweep_probe (id int)");
    const [r] = await db.query<{ w: boolean; t: boolean }>(
      "select has_table_privilege('anon', 'public.sweep_probe', 'INSERT') as w, has_table_privilege('authenticated', 'public.sweep_probe', 'TRUNCATE') as t",
    );
    expect(r).toEqual({ w: false, t: false });
  });
});
