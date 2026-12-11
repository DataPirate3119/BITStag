import { describe, expect, it } from "vitest";
import { sortedPair, setupTestDb } from "./helpers";

const db = setupTestDb();

describe("1:1 chat", () => {
  it("is limited to linked people and closes on unlink", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    const c = await db.createUser();
    const linkId = await db.link(a, b);
    const [x, y] = sortedPair(a, b);
    await db.as(a);
    await db.query("insert into public.direct_messages (user_a, user_b, sender_id, body) values ($1, $2, $3, 'hi')", [x, y, a]);
    await db.as(b);
    expect(await db.count("select * from public.direct_messages")).toBe(1);
    await db.as(c);
    expect(await db.count("select * from public.direct_messages")).toBe(0);
    // Impersonating a sender is refused.
    expect(await db.fails("insert into public.direct_messages (user_a, user_b, sender_id, body) values ($1, $2, $3, 'x')", [x, y, a])).toBe("42501");

    await db.as(a);
    await db.query("delete from public.links where id = $1", [linkId]);
    expect(await db.count("select * from public.direct_messages")).toBe(0);
    expect(await db.fails("insert into public.direct_messages (user_a, user_b, sender_id, body) values ($1, $2, $3, 'x')", [x, y, a])).toBe("42501");
  });

  it("blocks messages when either side has blocked the other", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    await db.link(a, b);
    const [x, y] = sortedPair(a, b);
    await db.as(b);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [b, a]);
    await db.as(a);
    expect(await db.fails("insert into public.direct_messages (user_a, user_b, sender_id, body) values ($1, $2, $3, 'x')", [x, y, a])).toBe("42501");
  });

  it("lets only the recipient mark a message read, and nobody edit its text", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    await db.link(a, b);
    const [x, y] = sortedPair(a, b);
    await db.as(a);
    await db.query("insert into public.direct_messages (user_a, user_b, sender_id, body) values ($1, $2, $3, 'hi')", [x, y, a]);
    expect(await db.count("update public.direct_messages set read_at = now()")).toBe(0);
    expect(await db.fails("update public.direct_messages set body = 'edited'")).toBe("42501");
    await db.as(b);
    expect(await db.count("update public.direct_messages set read_at = now()")).toBe(1);
  });
});

describe("posts", () => {
  it("show linked-only posts to linked people, and nothing to blocked people", async () => {
    const author = await db.createUser();
    const friend = await db.createUser();
    const stranger = await db.createUser();
    await db.link(author, friend);
    await db.as(author);
    await db.query("insert into public.posts (author_id, image_path, visibility) values ($1, 'a/1.webp', 'public'), ($1, 'a/2.webp', 'linked')", [author]);
    await db.as(friend);
    expect(await db.count("select * from public.posts")).toBe(2);
    await db.as(stranger);
    expect(await db.count("select * from public.posts")).toBe(1);
    await db.as(author);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [author, stranger]);
    await db.as(stranger);
    expect(await db.count("select * from public.posts")).toBe(0);
  });
});

describe("check-ins", () => {
  it("are visible to linked, unblocked people only while the flag is on, for 2 hours", async () => {
    const a = await db.createUser();
    const friend = await db.createUser();
    const stranger = await db.createUser();
    await db.link(a, friend);
    await db.setFlag("checkin_status", false);
    await db.as(a);
    expect(await db.fails("insert into public.checkins (user_id, place_id) values ($1, 'sac')", [a])).toBe("42501");
    await db.setFlag("checkin_status", true);
    await db.as(a);
    await db.query("insert into public.checkins (user_id, place_id, expires_at) values ($1, 'sac', now() + interval '10 days')", [a]);
    const [row] = await db.query<{ mins: number }>("select extract(epoch from expires_at - created_at) / 60 as mins from public.checkins");
    expect(Number(row.mins)).toBe(120);
    await db.as(friend);
    expect(await db.count("select * from public.checkins")).toBe(1);
    await db.as(stranger);
    expect(await db.count("select * from public.checkins")).toBe(0);
    await db.as(a);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [a, friend]);
    await db.as(friend);
    expect(await db.count("select * from public.checkins")).toBe(0);
  });
});

describe("Wanted", () => {
  it("allows 2 active posts and 5 a day, and expires them", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    await db.setFlag("wanted", true);
    await db.as(a);
    await db.query("insert into public.wanted_posts (author_id, category, body, duration_hours) values ($1, 'sports', 'Need a 4th for badminton', 2)", [a]);
    await db.query("insert into public.wanted_posts (author_id, category, body, duration_hours) values ($1, 'study', 'Compre prep', 24)", [a]);
    expect(await db.fails("insert into public.wanted_posts (author_id, category, body, duration_hours) values ($1, 'other', 'x', 2)", [a])).toBe("23514");
    expect(await db.fails("insert into public.wanted_posts (author_id, category, body, duration_hours) values ($1, 'other', 'x', 5)", [a])).toBe("23514");

    await db.as(b);
    expect(await db.count("select * from public.wanted_posts")).toBe(2);
    await db.setFlag("wanted", false);
    await db.as(b);
    expect(await db.count("select * from public.wanted_posts")).toBe(0);

    await db.asAdminDb();
    await db.query("update public.wanted_posts set expires_at = now() - interval '1 minute' where author_id = $1", [a]);
    const [res] = await db.query<{ r: { wanted: number } }>("select private.run_maintenance() as r");
    expect(res.r.wanted).toBe(2);
  });

  it("lets a user show interest once, not in their own post", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    await db.setFlag("wanted", true);
    await db.as(a);
    const [p] = await db.query<{ id: string }>("insert into public.wanted_posts (author_id, category, body, duration_hours) values ($1, 'event', 'Going to the jam?', 2) returning id", [a]);
    expect(await db.fails("insert into public.wanted_interests (post_id, user_id) values ($1, $2)", [p.id, a])).toBe("42501");
    await db.as(b);
    await db.query("insert into public.wanted_interests (post_id, user_id) values ($1, $2)", [p.id, b]);
    expect(await db.fails("insert into public.wanted_interests (post_id, user_id, status) values ($1, $2, 'accepted')", [p.id, b])).toMatch(/42501|23505/);
    await db.as(a);
    expect(await db.count("select * from public.wanted_interests")).toBe(1);
  });
});

describe("maintenance job", () => {
  it("clears expired check-ins, expires intro requests and deletes old board chat", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    await db.asAdminDb();
    await db.query("insert into public.checkins (user_id, place_id) values ($1, 'library')", [a]);
    await db.query("update public.checkins set expires_at = now() - interval '1 second'");
    // stamp_checkin resets the expiry on update, so expire it with the trigger off.
    await db.query("alter table public.checkins disable trigger checkins_stamp");
    await db.query("update public.checkins set expires_at = now() - interval '1 second'");
    await db.query("alter table public.checkins enable trigger checkins_stamp");
    await db.query("insert into public.intro_requests (requester_id, target_id, message, expires_at) values ($1, $2, 'hi', now() - interval '1 minute')", [a, b]);
    const [board] = await db.query<{ id: string }>("select id from public.boards limit 1");
    await db.query("insert into public.board_chat_messages (board_id, channel, author_id, body, created_at) values ($1, 'general', $2, 'old', now() - interval '91 days')", [board.id, a]);

    const [res] = await db.query<{ r: Record<string, number> }>("select private.run_maintenance() as r");
    expect(res.r.checkins).toBe(1);
    expect(res.r.intros_expired).toBe(1);
    expect(res.r.board_chat).toBeGreaterThanOrEqual(1);
  });

  it("cannot be run by API roles", async () => {
    const a = await db.createUser();
    await db.as(a);
    expect(await db.fails("select private.run_maintenance()")).toBe("42501");
  });
});

describe("reports and audit log", () => {
  it("lets users file reports and see only their own; staff see the queue", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    const mod = await db.createUser();
    await db.asAdminDb();
    await db.query("insert into public.user_roles (user_id, role) values ($1, 'moderator')", [mod]);
    await db.query("update public.profiles set onboarded_at = now() where id in ($1, $2)", [a, b]);
    await db.as(a);
    // Reports are filed through file_report(), never inserted directly.
    expect(await db.fails("insert into public.reports (reporter_id, target_kind, target_id, reason) values ($1, 'user', $2, 'spam')", [a, b])).toBe("42501");
    await db.query("select public.file_report('user', $1, 'spam')", [b]);
    await db.as(b);
    expect(await db.count("select * from public.reports")).toBe(0);
    await db.as(mod);
    expect(await db.count("select * from public.reports")).toBe(0);
    await db.asMfa(mod);
    expect(await db.count("select * from public.reports")).toBe(1);
    expect(await db.count("select * from public.audit_log")).toBe(0);
  });

  it("does not let anyone write the audit log directly", async () => {
    const a = await db.createUser();
    await db.asAdminDb();
    await db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [a]);
    await db.asMfa(a);
    expect(await db.fails("insert into public.audit_log (action) values ('fake')")).toBe("42501");
  });
});

describe("storage", () => {
  it("creates private buckets only", async () => {
    await db.asAdminDb();
    const rows = await db.query<{ id: string; public: boolean }>("select id, public from storage.buckets order by id");
    expect(rows.map((r) => r.id)).toEqual(["announcement-images", "avatars", "board-logos", "posts"]);
    expect(rows.every((r) => r.public === false)).toBe(true);
  });
});
