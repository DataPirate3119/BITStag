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
    [id, `2026A7PS${String(7000 + n).padStart(4, "0")}P`],
  );
  return id;
}
async function post(author: string, visibility: "public" | "linked", caption: string | null = null) {
  await db.as(author);
  const [r] = await db.query<{ id: string; image_path: string }>(
    "insert into public.posts (author_id, image_path, caption, visibility) values ($1, $2, $3, $4) returning id, image_path",
    [author, `${author}/${crypto.randomUUID()}.webp`, caption, visibility],
  );
  return r;
}
type Item = { id: string; caption: string | null; is_mine: boolean; author: { id: string; name: string | null } };
async function list(viewer: string, user: string | null) {
  await db.as(viewer);
  const [r] = await db.query<{ j: Item[] }>("select public.list_posts($1) as j", [user]);
  return r.j;
}

describe("posts", () => {
  it("shows linked-only posts to linked people only, never through a wing tie, and nothing to blocked people", async () => {
    const [author, friend, stranger] = [await member(), await member(), await member()];
    await db.link(author, friend);
    await post(author, "public");
    await post(author, "linked");
    await db.as(friend);
    expect(await db.count("select * from public.posts")).toBe(2);
    expect(await list(friend, author)).toHaveLength(2);
    await db.as(stranger);
    expect(await db.count("select * from public.posts")).toBe(1);
    expect(await list(stranger, author)).toHaveLength(1);

    await db.as(author);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [author, stranger]);
    await db.as(stranger);
    expect(await db.count("select * from public.posts")).toBe(0);
    expect(await list(stranger, author)).toHaveLength(0);
  });

  it("hides posts of suspended or not-yet-onboarded people, and hides everything from viewers who aren't onboarded", async () => {
    const [author, viewer] = [await member(), await member()];
    await post(author, "public");
    const fresh = await db.createUser();
    await db.as(fresh);
    expect(await db.count("select * from public.posts")).toBe(0);
    await db.asAdminDb();
    await db.query("update public.profiles set status = 'suspended' where id = $1", [author]);
    await db.as(viewer);
    expect(await db.count("select * from public.posts where author_id = $1", [author])).toBe(0);
    // The author still sees their own.
    await db.as(author);
    expect(await db.count("select * from public.posts where author_id = $1", [author])).toBe(1);
  });

  it("only accepts a photo from the author's own folder, and at most 10 posts a day", async () => {
    const [a, b] = [await member(), await member()];
    await db.as(a);
    expect(await db.fails("insert into public.posts (author_id, image_path) values ($1, $2)", [a, `${b}/x.webp`])).toBe("22023");
    expect(await db.fails("insert into public.posts (author_id, image_path) values ($1, $2)", [a, `${a}/../x.webp`])).toBe("22023");
    expect(await db.fails("insert into public.posts (author_id, image_path) values ($1, $2)", [b, `${b}/x.webp`])).toBe("42501");
    const first = await post(a, "public");
    // The same photo can't back two posts.
    expect(await db.fails("insert into public.posts (author_id, image_path) values ($1, $2)", [a, first.image_path])).toBe("23505");
    for (let i = 0; i < 9; i++) await post(a, "public");
    expect(await db.fails("insert into public.posts (author_id, image_path) values ($1, $2)", [a, `${a}/y.webp`])).toBe("23514");
    // Deleting posts doesn't free up slots.
    await db.query("delete from public.posts where author_id = $1", [a]);
    expect(await db.fails("insert into public.posts (author_id, image_path) values ($1, $2)", [a, `${a}/y.webp`])).toBe("23514");
  });

  it("lets the author change caption and visibility only, and delete", async () => {
    const [a, other] = [await member(), await member()];
    const p = await post(a, "public", "first");
    await db.as(other);
    expect(await db.count("update public.posts set caption = 'hacked' where id = $1", [p.id])).toBe(0);
    expect(await db.count("delete from public.posts where id = $1", [p.id])).toBe(0);
    await db.as(a);
    expect(await db.fails("update public.posts set image_path = $2 where id = $1", [p.id, `${a}/z.webp`])).toBe("42501");
    await db.query("update public.posts set caption = '  ', visibility = 'linked' where id = $1", [p.id]);
    const [row] = await db.query<{ caption: string | null; visibility: string }>("select caption, visibility from public.posts where id = $1", [p.id]);
    expect(row).toEqual({ caption: null, visibility: "linked" });
    expect(await db.count("delete from public.posts where id = $1", [p.id])).toBe(1);
  });

  it("serves a photo file only to people who can see its post", async () => {
    const [author, friend, stranger] = [await member(), await member(), await member()];
    await db.link(author, friend);
    const p = await post(author, "linked");
    await db.asAdminDb();
    await db.query("insert into storage.objects (bucket_id, name) values ('posts', $1)", [p.image_path]);
    const sees = async (who: string) => {
      await db.as(who);
      return db.count("select * from storage.objects where bucket_id = 'posts' and name = $1", [p.image_path]);
    };
    expect(await sees(friend)).toBe(1);
    expect(await sees(stranger)).toBe(0);
    expect(await sees(author)).toBe(1);
  });

  it("builds a feed from your own and your links' posts, with masked author cards", async () => {
    const [me, friend, stranger] = [await member("Me Self"), await member("Ana Rao"), await member("Zed Far")];
    await db.link(me, friend);
    await post(me, "public", "mine");
    await post(friend, "linked", "theirs");
    await post(stranger, "public", "not in feed");
    const f = await list(me, null);
    expect(f.map((x) => x.caption).sort()).toEqual(["mine", "theirs"]);
    expect(f.find((x) => x.caption === "theirs")?.author.name).toBe("Ana Rao");
    expect(f.find((x) => x.caption === "mine")?.is_mine).toBe(true);
    // A single post: visible ones only.
    const [s] = await db.query<{ id: string }>("select id from public.posts where caption = 'not in feed'");
    const [t] = await db.query<{ id: string }>("select id from public.posts where caption = 'theirs'");
    await db.as(stranger);
    const [g] = await db.query<{ j: unknown }>("select public.get_post($1) as j", [t.id]);
    expect(g.j).toBeNull();
    const [g2] = await db.query<{ j: { caption: string } }>("select public.get_post($1) as j", [s.id]);
    expect(g2.j.caption).toBe("not in feed");
    await db.asAnon();
    expect(await db.fails("select public.list_posts(null)")).toBe("42501");
  });

  it("lets a moderator with their second factor open a reported linked-only post and its photo", async () => {
    const [author, mod] = [await member(), await member()];
    const p = await post(author, "linked");
    await db.asAdminDb();
    await db.query("insert into public.user_roles (user_id, role) values ($1, 'moderator')", [mod]);
    await db.query("insert into storage.objects (bucket_id, name) values ('posts', $1)", [p.image_path]);
    await db.as(mod);
    const [weak] = await db.query<{ j: unknown }>("select public.get_post($1) as j", [p.id]);
    expect(weak.j).toBeNull();
    await db.as(mod, { aal: "aal2" });
    const [strong] = await db.query<{ j: { id: string } }>("select public.get_post($1) as j", [p.id]);
    expect(strong.j.id).toBe(p.id);
    expect(await db.count("select * from storage.objects where bucket_id = 'posts' and name = $1", [p.image_path])).toBe(1);
  });

  it("queues the photo of every deleted post for removal, for the server-side job only", async () => {
    const a = await member();
    const p = await post(a, "public");
    await db.as(a);
    await db.query("delete from public.posts where id = $1", [p.id]);
    expect(await db.fails("select public.file_cleanup_batch(10)")).toBe("42501");
    await db.asAdminDb();
    await db.query("set local role service_role");
    const [b] = await db.query<{ j: { id: number; bucket: string; path: string }[] }>("select public.file_cleanup_batch(500) as j");
    const mine = b.j.filter((x) => x.path === p.image_path);
    expect(mine).toEqual([{ id: mine[0].id, bucket: "posts", path: p.image_path }]);
    await db.query("select public.file_cleanup_done($1)", [[mine[0].id]]);
    const [c] = await db.query<{ j: { path: string }[] }>("select public.file_cleanup_batch(500) as j");
    expect(c.j.some((x) => x.path === p.image_path)).toBe(false);
  });
});

describe("profile photo and push endpoint checks", () => {
  it("only accepts a profile photo from your own folder", async () => {
    const [a, b] = [await member(), await member()];
    await db.as(a);
    expect(await db.fails("update public.profiles set photo_path = $2 where id = $1", [a, `${b}/x.webp`])).toBe("22023");
    await db.query("update public.profiles set photo_path = $2 where id = $1", [a, `${a}/0a1b2c3d-1111-4222-8333-444455556666.webp`]);
  });

  it("only accepts push subscriptions on browser push services", async () => {
    const a = await member();
    await db.as(a);
    expect(await db.fails("select public.push_subscribe('https://169.254.169.254/latest', 'k', 'a')")).toBe("22023");
    expect(await db.fails("select public.push_subscribe('https://evil.example/fcm.googleapis.com/', 'k', 'a')")).toBe("22023");
    await db.query("select public.push_subscribe('https://fcm.googleapis.com/fcm/send/xyz-' || $1::text, 'k', 'a')", [a]);
    await db.query("select public.push_subscribe('https://web.push.apple.com/QK-' || $1::text, 'k', 'a')", [a]);
  });
});
