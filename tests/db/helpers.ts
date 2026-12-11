import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";

/**
 * Test harness for RLS and database rules.
 *
 * Every test runs inside a transaction that is rolled back afterwards, so tests
 * never see each other's data. `as(userId)` switches to the `authenticated`
 * role with a JWT "sub" claim, exactly like a request through the Supabase API;
 * `asAdminDb()` switches back to the database owner (used to arrange data).
 */
export function setupTestDb() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Run scripts/test-db-local.sh, or start Supabase locally and point DATABASE_URL at it.",
    );
  }
  const client = new Client({ connectionString: url });
  let counter = 0;

  beforeAll(async () => {
    await client.connect();
  });
  afterAll(async () => {
    await client.end();
  });
  beforeEach(async () => {
    await client.query("begin");
  });
  afterEach(async () => {
    await client.query("rollback");
  });

  const db = {
    client,

    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
      const res = await client.query(sql, params);
      return res.rows as T[];
    },

    /** Run queries as a signed-in user (role authenticated). */
    async as(userId: string, extraClaims: Record<string, unknown> = {}) {
      await client.query("reset role");
      await client.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: userId, role: "authenticated", aal: "aal1", ...extraClaims }),
      ]);
      await client.query("set local role authenticated");
    },

    /** Signed in with a second factor (needed for admin and moderator powers). */
    async asMfa(userId: string) {
      await db.as(userId, { aal: "aal2" });
    },

    /** Run queries as the anonymous API role. */
    async asAnon() {
      await client.query("reset role");
      await client.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ role: "anon" }),
      ]);
      await client.query("set local role anon");
    },

    /** Back to the database owner, which bypasses RLS. */
    async asAdminDb() {
      await client.query("reset role");
      await client.query("select set_config('request.jwt.claims', '', true)");
    },

    /** Create a signed-up user. Runs the real sign-up triggers. */
    async createUser(opts: { name?: string; email?: string } = {}) {
      counter += 1;
      const serial = String(counter).padStart(4, "0");
      const email = opts.email ?? `f2098${serial}@pilani.bits-pilani.ac.in`;
      await db.asAdminDb();
      const rows = await db.query<{ id: string }>(
        `insert into auth.users (id, aud, role, email, raw_user_meta_data)
         values (gen_random_uuid(), 'authenticated', 'authenticated', $1, jsonb_build_object('full_name', $2::text))
         returning id`,
        [email, opts.name ?? `Test ${counter}`],
      );
      return rows[0].id;
    },

    async link(a: string, b: string) {
      await db.asAdminDb();
      const [x, y] = a < b ? [a, b] : [b, a];
      const rows = await db.query<{ id: string }>(
        "insert into public.links (user_a, user_b, origin) values ($1, $2, 'code') returning id",
        [x, y],
      );
      return rows[0].id;
    },

    async setFlag(key: string, enabled: boolean) {
      await db.asAdminDb();
      await db.query("update public.feature_flags set enabled = $2 where key = $1", [key, enabled]);
    },

    /** Expect a statement to fail; returns the Postgres error code. */
    async fails(sql: string, params: unknown[] = []): Promise<string> {
      await client.query("savepoint expect_fail");
      try {
        await client.query(sql, params);
      } catch (err) {
        await client.query("rollback to savepoint expect_fail");
        return (err as { code?: string }).code ?? "unknown";
      }
      await client.query("release savepoint expect_fail");
      throw new Error(`Expected statement to fail but it succeeded: ${sql}`);
    },

    /** Run a statement that may be silently filtered by RLS; returns rowCount. */
    async count(sql: string, params: unknown[] = []) {
      const res = await client.query(sql, params);
      return res.rowCount ?? 0;
    },
  };
  return db;
}

export function sortedPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}
