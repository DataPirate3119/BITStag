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

async function liveBoard() {
  const s = await slot();
  const coord = await member();
  await rpc(coord, "public.claim_board($1, $2)", [s.board, s.key]);
  return { ...s, coord };
}
async function newEvent(coord: string, board: string, extra = "", params: unknown[] = []) {
  await db.as(coord);
  const [e] = await db.query<{ id: string }>(
    `insert into public.board_events (board_id, created_by, title, starts_at, ends_at, place_id${extra ? ", " + extra.split("=")[0] : ""})
     values ($1, $2, ' Jam night ', now() + interval '2 days', now() + interval '2 days 2 hours', 'sac'${extra ? ", " + extra.split("=")[1] : ""})
     returning id`,
    [board, coord, ...params],
  );
  return e.id;
}
type Ev = { id: string; title: string; going: number; maybe: number; my_rsvp: string | null; attendees?: unknown[] | null; place: string };

describe("board events", () => {
  it("lets coordinators create events, keeps the weekly limit, and refuses past starts", async () => {
    const b = await liveBoard();
    const id = await newEvent(b.coord, b.board);
    const ev = await rpc<Ev>(b.coord, "public.get_event($1)", [id]);
    expect(ev.title).toBe("Jam night");
    expect(ev.place).toBe("SAC");
    await db.as(b.coord);
    expect(
      await db.fails(
        "insert into public.board_events (board_id, created_by, title, starts_at, ends_at) values ($1, $2, 'x', now() - interval '1 day', now())",
        [b.board, b.coord],
      ),
    ).toBe("23514");
    for (let i = 0; i < 9; i++) await newEvent(b.coord, b.board);
    await db.as(b.coord);
    expect(
      await db.fails(
        "insert into public.board_events (board_id, created_by, title, starts_at, ends_at) values ($1, $2, 'x', now() + interval '1 day', now() + interval '25 hours')",
        [b.board, b.coord],
      ),
    ).toBe("23514");
    // Back-dating to dodge the limit is refused.
    expect(await db.fails("update public.board_events set created_at = now() - interval '30 days' where id = $1", [id])).toBe("42501");
    expect(await db.fails("update public.board_events set reminder_sent_at = now() where id = $1", [id])).toBe("42501");
  });

  it("lets followers RSVP, shows counts to all and names only to coordinators, and holds capacity", async () => {
    const b = await liveBoard();
    const id = await newEvent(b.coord, b.board, "capacity=$3", [1]);
    const [fan, fan2, stranger] = [await member(), await member(), await member()];
    for (const u of [fan, fan2]) {
      await db.as(u);
      await db.query("insert into public.board_followers (board_id, user_id) values ($1, $2)", [b.board, u]);
    }
    await db.as(stranger);
    expect(await db.fails("insert into public.event_rsvps (event_id, user_id, status) values ($1, $2, 'going')", [id, stranger])).toBe("42501");
    await db.as(fan);
    await db.query("insert into public.event_rsvps (event_id, user_id, status) values ($1, $2, 'going')", [id, fan]);
    await db.as(fan2);
    expect(await db.fails("insert into public.event_rsvps (event_id, user_id, status) values ($1, $2, 'going')", [id, fan2])).toBe("23514");
    await db.query("insert into public.event_rsvps (event_id, user_id, status) values ($1, $2, 'maybe')", [id, fan2]);
    expect(await db.fails("update public.event_rsvps set status = 'going' where event_id = $1 and user_id = $2", [id, fan2])).toBe("23514");
    const seen = await rpc<Ev>(stranger, "public.get_event($1)", [id]);
    expect([seen.going, seen.maybe, seen.attendees]).toEqual([1, 1, null]);
    const mine = await rpc<Ev>(fan, "public.get_event($1)", [id]);
    expect(mine.my_rsvp).toBe("going");
    const coordView = await rpc<Ev>(b.coord, "public.get_event($1)", [id]);
    expect(coordView.attendees).toHaveLength(2);
    // Other people's RSVPs stay hidden from members.
    await db.as(fan2);
    expect(await db.count("select 1 from public.event_rsvps where event_id = $1", [id])).toBe(1);
    const home = await rpc<Ev[]>(fan, "public.home_events(5)");
    expect(home.map((e) => e.id)).toContain(id);
    expect(await rpc(stranger, "public.home_events(5)")).toEqual([]);
  });

  it("tells going and maybe RSVPs about changes, cancellation and the reminder", async () => {
    const b = await liveBoard();
    const id = await newEvent(b.coord, b.board);
    const [going, notGoing] = [await member(), await member()];
    for (const [u, st] of [
      [going, "going"],
      [notGoing, "not_going"],
    ] as const) {
      await db.as(u);
      await db.query("insert into public.board_followers (board_id, user_id) values ($1, $2)", [b.board, u]);
      await db.query("insert into public.event_rsvps (event_id, user_id, status) values ($1, $2, $3)", [id, u, st]);
    }
    const kinds = async (u: string) => {
      await db.asAdminDb();
      const rows = await db.query<{ kind: string }>("select kind from public.notifications where user_id = $1 and kind like 'event_%' order by created_at, kind", [u]);
      return rows.map((r) => r.kind);
    };
    await db.as(b.coord);
    await db.query("update public.board_events set place_id = 'library' where id = $1", [id]);
    expect(await kinds(going)).toEqual(["event_updated"]);
    expect(await kinds(notGoing)).toEqual([]);
    // Reminder: move it to 30 minutes from now (as the admin, so the update itself is not the test).
    await db.as(b.coord);
    await db.query("update public.board_events set starts_at = now() + interval '30 minutes', ends_at = now() + interval '2 hours' where id = $1", [id]);
    await db.asAdminDb();
    await db.query("select private.send_event_reminders()");
    await db.query("select private.send_event_reminders()");
    expect((await kinds(going)).filter((k) => k === "event_reminder")).toHaveLength(1);
    await db.as(b.coord);
    await db.query("update public.board_events set cancelled_at = now() where id = $1", [id]);
    expect(await kinds(going)).toContain("event_cancelled");
    expect(await db.fails("update public.board_events set cancelled_at = null where id = $1", [id])).toBe("23514");
  });

  it("hides events while the feature is off, except from coordinators", async () => {
    const b = await liveBoard();
    const id = await newEvent(b.coord, b.board);
    const other = await member();
    await db.setFlag("board_events", false);
    expect(await rpc(other, "public.get_event($1)", [id])).toBeNull();
    expect(await rpc<Ev>(b.coord, "public.get_event($1)", [id])).not.toBeNull();
    await db.setFlag("board_events", true);
  });
});

describe("pinned links", () => {
  it("allows https links only, up to 10, edited by coordinators only", async () => {
    const b = await liveBoard();
    const other = await member();
    await db.as(b.coord);
    expect(
      await db.fails("insert into public.pinned_links (board_id, title, url, created_by) values ($1, 'x', 'http://example.com', $2)", [b.board, b.coord]),
    ).toBe("23514");
    expect(
      await db.fails("insert into public.pinned_links (board_id, title, url, created_by) values ($1, 'x', 'javascript:alert(1)', $2)", [b.board, b.coord]),
    ).toBe("23514");
    await db.as(other);
    expect(
      await db.fails("insert into public.pinned_links (board_id, title, url, created_by) values ($1, 'x', 'https://evil.example', $2)", [b.board, other]),
    ).toBe("42501");
    await db.as(b.coord);
    for (let i = 0; i < 10; i++) {
      await db.query("insert into public.pinned_links (board_id, title, url, created_by, position) values ($1, $2, 'https://forms.example.com/a', $3, $4)", [
        b.board,
        `Link ${i}`,
        b.coord,
        i,
      ]);
    }
    expect(
      await db.fails("insert into public.pinned_links (board_id, title, url, created_by) values ($1, 'x', 'https://example.com', $2)", [b.board, b.coord]),
    ).toBe("23514");
    expect(await db.fails("update public.pinned_links set board_id = gen_random_uuid() where board_id = $1", [b.board])).toBe("42501");
    await db.as(other);
    expect(await db.count("select 1 from public.pinned_links where board_id = $1", [b.board])).toBe(10);
  });
});
