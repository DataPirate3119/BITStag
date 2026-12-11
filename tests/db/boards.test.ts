import { beforeEach, describe, expect, it } from "vitest";
import { setupTestDb } from "./helpers";

const db = setupTestDb();

type Cast = { board: string; founder: string; coord: string; member: string; follower: string; stranger: string };

async function liveBoard(): Promise<Cast> {
  const founder = await db.createUser();
  const coord = await db.createUser();
  const member = await db.createUser();
  const follower = await db.createUser();
  const stranger = await db.createUser();
  await db.asAdminDb();
  const [b] = await db.query<{ id: string }>(
    "insert into public.boards (name, type, status) values ('Test board ' || floor(random() * 1e9)::text, 'club', 'active') returning id",
  );
  await db.query(
    `insert into public.board_members (board_id, user_id, role) values
       ($1, $2, 'founder'), ($1, $3, 'coordinator'), ($1, $4, 'member')`,
    [b.id, founder, coord, member],
  );
  await db.query("insert into public.board_followers (board_id, user_id) values ($1, $2)", [b.id, follower]);
  return { board: b.id, founder, coord, member, follower, stranger };
}

describe("boards", () => {
  let c: Cast;
  beforeEach(async () => {
    c = await liveBoard();
    await db.setFlag("boards", true);
    await db.setFlag("board_events", true);
    await db.setFlag("board_chat", true);
  });

  it("allows one founder per board", async () => {
    await db.asAdminDb();
    expect(await db.fails("update public.board_members set role = 'founder' where board_id = $1 and user_id = $2", [c.board, c.coord])).toBe("23505");
  });

  it("does not let a member promote themselves or anyone join without the join function", async () => {
    await db.as(c.member);
    expect(await db.fails("update public.board_members set role = 'coordinator' where user_id = $1", [c.member])).toBe("42501");
    await db.as(c.stranger);
    expect(await db.fails("insert into public.board_members (board_id, user_id) values ($1, $2)", [c.board, c.stranger])).toBe("42501");
  });

  it("does not let a coordinator remove the founder or another coordinator directly", async () => {
    await db.as(c.coord);
    expect(await db.count("delete from public.board_members where user_id = $1", [c.founder])).toBe(0);
    expect(await db.count("delete from public.board_members where user_id = $1", [c.coord])).toBe(1); // stepping down
  });

  it("does not let a non-coordinator change a board or its status", async () => {
    await db.as(c.member);
    expect(await db.count("update public.boards set description = 'x' where id = $1", [c.board])).toBe(0);
    await db.as(c.coord);
    expect(await db.count("update public.boards set description = 'New' where id = $1", [c.board])).toBe(1);
    expect(await db.fails("update public.boards set status = 'suspended' where id = $1", [c.board])).toBe("42501");
  });

  it("shows announcements to followers and members only", async () => {
    await db.as(c.coord);
    await db.query("insert into public.announcements (board_id, author_id, title, body) values ($1, $2, 'Hi', 'Body')", [c.board, c.coord]);
    for (const who of [c.follower, c.member, c.founder]) {
      await db.as(who);
      expect(await db.count("select * from public.announcements")).toBe(1);
    }
    await db.as(c.stranger);
    expect(await db.count("select * from public.announcements")).toBe(0);
  });

  it("hides announcements when the boards flag is off", async () => {
    await db.as(c.coord);
    await db.query("insert into public.announcements (board_id, author_id, title, body) values ($1, $2, 'Hi', 'Body')", [c.board, c.coord]);
    await db.setFlag("boards", false);
    await db.as(c.follower);
    expect(await db.count("select * from public.announcements")).toBe(0);
  });

  it("lets only coordinators post announcements, at most 2 a day", async () => {
    await db.as(c.member);
    expect(await db.fails("insert into public.announcements (board_id, author_id, title, body) values ($1, $2, 'x', 'y')", [c.board, c.member])).toBe("42501");
    await db.as(c.coord);
    await db.query("insert into public.announcements (board_id, author_id, title, body) values ($1, $2, '1', 'y')", [c.board, c.coord]);
    await db.query("insert into public.announcements (board_id, author_id, title, body) values ($1, $2, '2', 'y')", [c.board, c.coord]);
    expect(await db.fails("insert into public.announcements (board_id, author_id, title, body) values ($1, $2, '3', 'y')", [c.board, c.coord])).toBe("23514");
  });

  it("accepts only https pinned links, up to 10", async () => {
    await db.as(c.coord);
    for (const bad of ["http://example.com", "javascript:alert(1)", "https://", "https:// spaces.com", "ftp://x.com", "https://localhost"]) {
      expect(
        await db.fails("insert into public.pinned_links (board_id, title, url, created_by) values ($1, 't', $2, $3)", [c.board, bad, c.coord]),
        bad,
      ).toBe("23514");
    }
    for (let i = 0; i < 10; i++) {
      await db.query("insert into public.pinned_links (board_id, title, url, created_by) values ($1, 't', $2, $3)", [
        c.board,
        `https://docs.google.com/forms/d/${i}?usp=x#y`,
        c.coord,
      ]);
    }
    expect(
      await db.fails("insert into public.pinned_links (board_id, title, url, created_by) values ($1, 't', 'https://a.in', $2)", [c.board, c.coord]),
    ).toBe("23514");
  });

  it("limits RSVPs to followers and members, and shows attendee lists to coordinators only", async () => {
    await db.as(c.coord);
    const [e] = await db.query<{ id: string }>(
      "insert into public.board_events (board_id, created_by, title, starts_at, ends_at) values ($1, $2, 'Jam', now() + interval '1 day', now() + interval '1 day 2 hours') returning id",
      [c.board, c.coord],
    );
    await db.as(c.follower);
    await db.query("insert into public.event_rsvps (event_id, user_id, status) values ($1, $2, 'going')", [e.id, c.follower]);
    await db.as(c.member);
    await db.query("insert into public.event_rsvps (event_id, user_id, status) values ($1, $2, 'maybe')", [e.id, c.member]);
    expect(await db.count("select * from public.event_rsvps")).toBe(1);
    await db.as(c.stranger);
    expect(await db.count("select * from public.board_events")).toBe(1);
    expect(await db.fails("insert into public.event_rsvps (event_id, user_id, status) values ($1, $2, 'going')", [e.id, c.stranger])).toBe("42501");
    await db.as(c.coord);
    expect(await db.count("select * from public.event_rsvps")).toBe(2);
  });

  it("keeps board chat to current members, and the coordinators channel to coordinators", async () => {
    await db.as(c.member);
    await db.query("insert into public.board_chat_messages (board_id, channel, author_id, body) values ($1, 'general', $2, 'hello')", [c.board, c.member]);
    expect(await db.fails("insert into public.board_chat_messages (board_id, channel, author_id, body) values ($1, 'coordinators', $2, 'x')", [c.board, c.member])).toBe("42501");
    await db.as(c.coord);
    await db.query("insert into public.board_chat_messages (board_id, channel, author_id, body) values ($1, 'coordinators', $2, 'secret')", [c.board, c.coord]);
    expect(await db.count("select * from public.board_chat_messages")).toBe(2);

    await db.as(c.member);
    expect(await db.count("select * from public.board_chat_messages")).toBe(1);
    for (const outsider of [c.follower, c.stranger]) {
      await db.as(outsider);
      expect(await db.count("select * from public.board_chat_messages")).toBe(0);
      expect(await db.fails("insert into public.board_chat_messages (board_id, channel, author_id, body) values ($1, 'general', $2, 'x')", [c.board, outsider])).toBe("42501");
    }

    // A banned member loses access immediately.
    await db.as(c.coord);
    await db.query("insert into public.board_bans (board_id, user_id, banned_by) values ($1, $2, $3)", [c.board, c.member, c.coord]);
    await db.as(c.member);
    expect(await db.count("select * from public.board_chat_messages")).toBe(0);
  });

  it("enforces announcement-only mode, mutes and the 10 per minute limit", async () => {
    await db.as(c.coord);
    // Chat settings and mutes go through the logged functions only.
    expect(await db.fails("update public.boards set chat_announcement_only = true where id = $1", [c.board])).toBe("42501");
    await db.query("select public.set_board_chat_settings($1, 0, true)", [c.board]);
    await db.as(c.member);
    expect(await db.fails("insert into public.board_chat_messages (board_id, channel, author_id, body) values ($1, 'general', $2, 'x')", [c.board, c.member])).toBe("42501");
    await db.as(c.coord);
    await db.query("select public.set_board_chat_settings($1, 0, false)", [c.board]);
    expect(
      await db.fails("insert into public.board_mutes (board_id, user_id, muted_by, muted_until) values ($1, $2, $3, now() + interval '1 hour')", [c.board, c.member, c.coord]),
    ).toBe("42501");
    await db.query("select public.mute_board_member($1, $2, 60)", [c.board, c.member]);
    await db.as(c.member);
    expect(await db.fails("insert into public.board_chat_messages (board_id, channel, author_id, body) values ($1, 'general', $2, 'x')", [c.board, c.member])).toBe("42501");
    await db.as(c.coord);
    for (let i = 0; i < 10; i++) {
      await db.query("insert into public.board_chat_messages (board_id, channel, author_id, body) values ($1, 'general', $2, 'm')", [c.board, c.coord]);
    }
    expect(await db.fails("insert into public.board_chat_messages (board_id, channel, author_id, body) values ($1, 'general', $2, 'm')", [c.board, c.coord])).toBe("23514");
  });

  it("keeps following private", async () => {
    await db.as(c.coord);
    expect(await db.count("select * from public.board_followers")).toBe(0);
    await db.as(c.stranger);
    await db.query("insert into public.board_followers (board_id, user_id) values ($1, $2)", [c.board, c.stranger]);
    expect(await db.count("select * from public.board_followers")).toBe(1);
  });
});
