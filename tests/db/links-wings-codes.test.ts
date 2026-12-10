import { describe, expect, it } from "vitest";
import { sortedPair, setupTestDb } from "./helpers";

const db = setupTestDb();

describe("secure codes", () => {
  it("generates 6-digit codes and unambiguous 16-character keys", async () => {
    await db.asAdminDb();
    const rows = await db.query<{ six: string; key: string; join: string }>(`
      select private.random_code(6, '0123456789') as six,
             private.random_code(16, private.unambiguous_alphabet()) as key,
             private.random_code(8, private.unambiguous_alphabet()) as join
      from generate_series(1, 200)`);
    for (const r of rows) {
      expect(r.six).toMatch(/^[0-9]{6}$/);
      expect(r.key).toMatch(/^[A-HJKMNP-Z2-9]{16}$/);
      expect(r.join).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    }
    // 200 draws from a million: duplicates would point at a broken generator.
    expect(new Set(rows.map((r) => r.six)).size).toBeGreaterThan(195);
  });

  it("spreads digits evenly (no modulo bias)", async () => {
    await db.asAdminDb();
    const rows = await db.query<{ d: string; n: string }>(`
      select d, count(*)::text as n
      from (select regexp_split_to_table(private.random_code(6, '0123456789'), '') as d from generate_series(1, 5000)) s
      group by d`);
    expect(rows).toHaveLength(10);
    for (const r of rows) {
      // 30,000 digits, expected 3,000 each.
      expect(Number(r.n)).toBeGreaterThan(2700);
      expect(Number(r.n)).toBeLessThan(3300);
    }
  });

  it("compares codes correctly", async () => {
    await db.asAdminDb();
    const [r] = await db.query<Record<string, boolean>>(`
      select private.secure_equals('123456', '123456') as same,
             private.secure_equals('123456', '123457') as diff,
             private.secure_equals('123456', '12345') as shorter,
             private.secure_equals('', '') as empty,
             private.secure_equals(null, '123456') as nul`);
    expect(r).toEqual({ same: true, diff: false, shorter: false, empty: true, nul: false });
  });

  it("hashes board keys with SHA-256 and ignores case and spaces", async () => {
    await db.asAdminDb();
    const [r] = await db.query<{ a: string; b: string }>(
      "select private.hash_board_key('ABCD2345EFGH6789') as a, private.hash_board_key(' abcd2345efgh6789 ') as b",
    );
    expect(r.a).toMatch(/^[0-9a-f]{64}$/);
    expect(r.a).toBe(r.b);
  });

  it("refuses API roles access to code helpers' outputs", async () => {
    const u = await db.createUser();
    await db.as(u);
    expect(await db.fails("select private.random_code(6, '0123456789')")).toBe("42501");
  });
});

describe("links", () => {
  it("are readable by the two people only and cannot be created from the client", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    const c = await db.createUser();
    await db.link(a, b);
    await db.as(a);
    expect(await db.count("select * from public.links")).toBe(1);
    await db.as(c);
    expect(await db.count("select * from public.links")).toBe(0);
    const [x, y] = sortedPair(a, c);
    expect(await db.fails("insert into public.links (user_a, user_b, origin) values ($1, $2, 'code')", [x, y])).toBe("42501");
  });

  it("can be removed by either person, which deletes both how-we-met notes", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    const linkId = await db.link(a, b);
    await db.as(a);
    await db.query("insert into public.link_notes (link_id, author_id, body, tag) values ($1, $2, 'Met at SAC', 'sac')", [linkId, a]);
    await db.as(b);
    await db.query("insert into public.link_notes (link_id, author_id, tag) values ($1, $2, 'mess')", [linkId, b]);
    expect(await db.count("select * from public.link_notes")).toBe(2);
    expect(await db.count("delete from public.links where id = $1", [linkId])).toBe(1);
    await db.asAdminDb();
    expect(await db.count("select * from public.link_notes where link_id = $1", [linkId])).toBe(0);
  });

  it("keeps notes private to the pair and editable only by their author", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    const c = await db.createUser();
    const linkId = await db.link(a, b);
    await db.as(a);
    await db.query("insert into public.link_notes (link_id, author_id, body) values ($1, $2, 'hi')", [linkId, a]);
    await db.as(c);
    expect(await db.count("select * from public.link_notes")).toBe(0);
    expect(await db.fails("insert into public.link_notes (link_id, author_id, body) values ($1, $2, 'x')", [linkId, c])).toBe("42501");
    await db.as(b);
    expect(await db.count("update public.link_notes set body = 'changed' where author_id = $1", [a])).toBe(0);
    expect(await db.fails("insert into public.link_notes (link_id, author_id, body) values ($1, $2, $3)", [linkId, b, "x".repeat(101)])).toBe("23514");
  });
});

describe("blocks", () => {
  it("are private to the blocker", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    await db.as(a);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [a, b]);
    await db.as(b);
    expect(await db.count("select * from public.blocks")).toBe(0);
    expect(await db.fails("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [a, b])).toBe("42501");
  });
});

describe("wings", () => {
  async function wingWith(...members: string[]) {
    await db.asAdminDb();
    const [w] = await db.query<{ id: string }>(
      "insert into public.wings (hostel_id, name, created_by) values ('budh', 'W' || floor(random() * 1e9)::text, $1) returning id",
      [members[0]],
    );
    for (const m of members) {
      await db.query("insert into public.wing_members (user_id, wing_id) values ($1, $2)", [m, w.id]);
    }
    return w.id;
  }

  it("creates a 6-digit Wingtag that no API role can read", async () => {
    const a = await db.createUser();
    const wing = await wingWith(a);
    const [row] = await db.query<{ code: string }>("select code from private.wing_codes where wing_id = $1", [wing]);
    expect(row.code).toMatch(/^[0-9]{6}$/);
    await db.as(a);
    expect(await db.fails("select code from private.wing_codes")).toBe("42501");
  });

  it("does not expose who is in a wing through the table", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    const c = await db.createUser();
    await wingWith(a, b);
    await db.as(c);
    expect(await db.count("select * from public.wing_members")).toBe(0);
    await db.as(a);
    // Even a wingie only sees their own row; ties are served by functions
    // that apply the wing field's visibility.
    expect((await db.query<{ user_id: string }>("select user_id from public.wing_members")).map((r) => r.user_id)).toEqual([a]);
  });

  it("does not let anyone add themselves to a wing without the join function", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    const wing = await wingWith(a);
    await db.as(b);
    expect(await db.fails("insert into public.wing_members (user_id, wing_id) values ($1, $2)", [b, wing])).toBe("42501");
    expect(await db.fails("insert into public.wings (hostel_id, name) values ('budh', 'mine')")).toBe("42501");
  });

  it("allows one wing per student and leaving", async () => {
    const a = await db.createUser();
    await wingWith(a);
    await db.asAdminDb();
    expect(await db.fails("insert into public.wing_members (user_id, wing_id) select $1, id from public.wings limit 1", [a])).toBe("23505");
    await db.as(a);
    expect(await db.count("delete from public.wing_members where user_id = $1", [a])).toBe(1);
  });

  it("does not create a link: wingies cannot read each other's chat", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    await wingWith(a, b);
    const [x, y] = sortedPair(a, b);
    await db.as(a);
    expect(
      await db.fails("insert into public.direct_messages (user_a, user_b, sender_id, body) values ($1, $2, $3, 'hey')", [x, y, a]),
    ).toBe("42501");
  });
});
