import { describe, expect, it } from "vitest";
import { setupTestDb, sortedPair } from "./helpers";

const db = setupTestDb();

let n = 0;
async function member(name?: string) {
  const id = await db.createUser({ name });
  n += 1;
  await db.asAdminDb();
  await db.query(
    `update public.profiles set student_id = $2, branch_code = 'A7', hostel_id = 'budh', onboarded_at = now(), consent_at = now()
     where id = $1`,
    [id, `2026A7PS${String(8000 + n).padStart(4, "0")}P`],
  );
  return id;
}
async function send(from: string, to: string, body: string) {
  await db.as(from);
  const [a, b] = sortedPair(from, to);
  await db.query("insert into public.direct_messages (user_a, user_b, sender_id, body) values ($1, $2, $3, $4)", [
    a,
    b,
    from,
    body,
  ]);
}
type Chat = { id: string; name: string; last_body: string; last_from_me: boolean; unread: number };
async function chats(user: string) {
  await db.as(user);
  return db.query<Chat>("select * from public.my_chats()");
}
async function unread(user: string) {
  await db.as(user);
  const [r] = await db.query<{ r: { messages: number; notifications: number } }>("select public.unread_counts() as r");
  return r.r;
}
type Feed = { kind: string; read: boolean; payload: Record<string, unknown>; actor: { id: string; name: string | null } | null }[];
async function feed(user: string) {
  await db.as(user);
  const [r] = await db.query<{ r: Feed }>("select public.my_notifications() as r");
  return r.r;
}

describe("chat", () => {
  it("lists conversations with the last message and unread count, and marks them read", async () => {
    const [me, ana] = [await member(), await member("Ana Rao")];
    await db.link(me, ana);
    await send(ana, me, "hi");
    await send(ana, me, "are you at SAC?");
    let list = await chats(me);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: ana, name: "Ana Rao", last_body: "are you at SAC?", last_from_me: false, unread: 2 });
    expect((await unread(me)).messages).toBe(2);

    await db.as(me);
    const [m] = await db.query<{ n: number }>("select public.mark_chat_read($1) as n", [ana]);
    expect(m.n).toBe(2);
    list = await chats(me);
    expect(list[0].unread).toBe(0);
    expect((await unread(me)).messages).toBe(0);
  });

  it("only works between linked people, and unlinking closes the chat", async () => {
    const [me, stranger, ana] = [await member(), await member(), await member()];
    await db.as(me);
    const [a, b] = sortedPair(me, stranger);
    expect(
      await db.fails("insert into public.direct_messages (user_a, user_b, sender_id, body) values ($1, $2, $3, 'hey')", [
        a,
        b,
        me,
      ]),
    ).toBe("42501");

    await db.link(me, ana);
    await send(me, ana, "hello");
    await db.as(me);
    await db.query("select public.unlink($1)", [ana]);
    expect(await chats(me)).toEqual([]);
    expect(await chats(ana)).toEqual([]);
    // Marking read is a no-op once unlinked.
    await db.as(ana);
    const [m] = await db.query<{ n: number }>("select public.mark_chat_read($1) as n", [me]);
    expect(m.n).toBe(0);
  });
});

describe("notifications", () => {
  it("alerts the recipient of a message once per sender until read, without the message text", async () => {
    const [me, ana] = [await member(), await member("Ana Rao")];
    await db.link(me, ana);
    await send(ana, me, "secret plan");
    await send(ana, me, "second");
    const items = (await feed(me)).filter((x) => x.kind === "message");
    expect(items).toHaveLength(1);
    expect(items[0].actor?.name).toBe("Ana Rao");
    expect(JSON.stringify(items[0])).not.toContain("secret plan");
    // The sender gets nothing.
    expect((await feed(ana)).filter((x) => x.kind === "message")).toHaveLength(0);
    // Reading the chat clears it.
    await db.as(me);
    await db.query("select public.mark_chat_read($1)", [ana]);
    expect((await feed(me)).find((x) => x.kind === "message")?.read).toBe(true);
  });

  it("tells the other person about a new link, not the one who linked", async () => {
    const [me, ana] = [await member(), await member()];
    await db.asAdminDb();
    const [code] = await db.query<{ code: string }>("select code from private.bitstag_codes where user_id = $1", [ana]);
    await db.as(me);
    await db.query("select public.redeem_code($1, $2)", [ana, code.code]);
    expect((await feed(ana)).map((x) => x.kind)).toContain("new_link");
    expect((await feed(me)).map((x) => x.kind)).not.toContain("new_link");
    expect((await unread(ana)).notifications).toBe(1);
    await db.as(ana);
    await db.query("select public.mark_notifications_read()");
    expect((await unread(ana)).notifications).toBe(0);
  });

  it("keeps everyone's feed private", async () => {
    const [me, ana] = [await member(), await member()];
    await db.link(me, ana);
    await send(ana, me, "hi");
    await db.as(ana);
    expect(await db.count("select * from public.notifications where user_id = $1", [me])).toBe(0);
    expect(await db.fails("insert into public.notifications (user_id, kind) values ($1, 'message')", [me])).toBe("42501");
  });
});

describe("push pipeline", () => {
  it("is callable by the server-side role only", async () => {
    const me = await member();
    await db.as(me);
    for (const sql of [
      "select public.push_register('https://abc.supabase.co/functions/v1/send-push')",
      "select public.push_job(gen_random_uuid())",
      "select public.push_held()",
    ]) {
      expect(await db.fails(sql)).toBe("42501");
    }
    await db.asAnon();
    expect(await db.fails("select public.push_held()")).toBe("42501");
  });

  it("registers only the expected function URL and hands back the shared secret", async () => {
    await db.asAdminDb();
    await db.query("set local role service_role");
    expect(await db.fails("select public.push_register('https://evil.example.com/collect')")).toBe("22023");
    const [r] = await db.query<{ s: string }>(
      "select public.push_register('https://abcdefghijklmnop.supabase.co/functions/v1/send-push') as s",
    );
    expect(r.s).toMatch(/^[0-9a-f]{64}$/);
  });

  it("gives the function the settings, today's count and subscriptions for one alert", async () => {
    const [me, ana] = [await member(), await member("Ana Rao")];
    await db.link(me, ana);
    await db.as(me);
    await db.query(
      "insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_secret) values ($1, 'https://fcm.googleapis.com/fcm/send/abc', 'k', 'a')",
      [me],
    );
    await send(ana, me, "see you at mess");
    await db.asAdminDb();
    const [notif] = await db.query<{ id: string }>("select id from public.notifications where user_id = $1 and kind = 'message'", [me]);
    await db.query("set local role service_role");
    const [job] = await db.query<{ j: Record<string, unknown> }>("select public.push_job($1) as j", [notif.id]);
    expect(job.j).toMatchObject({
      actor_name: "Ana Rao",
      message_body: "see you at mess",
      pushes_today: 0,
      subscriptions: [{ endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: "k", auth: "a" }],
    });
    expect((job.j.settings as Record<string, unknown>).show_private_previews).toBe(false);

    await db.query("select public.push_done($1, 'sent', array['https://fcm.googleapis.com/fcm/send/abc'])", [notif.id]);
    await db.asAdminDb();
    expect(await db.count("select 1 from public.push_subscriptions where user_id = $1", [me])).toBe(0);
    const [p] = await db.query<{ pushed: boolean }>("select pushed_at is not null as pushed from public.notifications where id = $1", [
      notif.id,
    ]);
    expect(p.pushed).toBe(true);
  });
});

describe("push bookkeeping", () => {
  it("keeps one alert row for a burst of messages, so only the first one pushes", async () => {
    const [me, ana] = [await member(), await member()];
    await db.link(me, ana);
    await send(ana, me, "one");
    await db.asAdminDb();
    const [first] = await db.query<{ id: string }>("select id from public.notifications where user_id = $1 and kind = 'message'", [me]);
    await send(ana, me, "two");
    await db.asAdminDb();
    const rows = await db.query<{ id: string }>("select id from public.notifications where user_id = $1 and kind = 'message'", [me]);
    expect(rows.map((r) => r.id)).toEqual([first.id]);
  });

  it("puts only held alerts in the summary, and counts only sent ones toward the daily cap", async () => {
    const [me, ana] = [await member(), await member()];
    await db.link(me, ana);
    await db.as(me);
    await db.query(
      "insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_secret) values ($1, 'https://fcm.googleapis.com/fcm/send/held', 'k', 'a')",
      [me],
    );
    await db.asAdminDb();
    const ids = await db.query<{ id: string }>(
      "insert into public.notifications (user_id, kind) values ($1, 'new_link'), ($1, 'new_link'), ($1, 'new_link') returning id",
      [me],
    );
    await db.query("set local role service_role");
    await db.query("select public.push_done($1, 'held', null)", [ids[0].id]);
    await db.query("select public.push_done($1, 'skipped', null)", [ids[1].id]);
    // ids[2] is still undecided (its dispatch may be in flight): not in the summary.
    const [h] = await db.query<{ j: { user_id: string; ids: string[] }[] }>("select public.push_held() as j");
    const mine = h.j.find((x) => x.user_id === me);
    expect(mine?.ids).toEqual([ids[0].id]);
    await db.query("select public.push_mark_held($1, 'summarized', null)", [[ids[0].id]]);
    const [job] = await db.query<{ j: { pushes_today: number } }>("select public.push_job($1) as j", [ids[2].id]);
    expect(job.j.pushes_today).toBe(0);
    expect(await db.fails("select public.push_done($1, 'bogus', null)", [ids[2].id])).toBe("22023");
  });

  it("lets a shared browser's subscription move to whoever signed in last", async () => {
    const [me, ana] = [await member(), await member()];
    const ep = "https://fcm.googleapis.com/fcm/send/shared-" + me.slice(0, 8);
    await db.as(me);
    await db.query("select public.push_subscribe($1, 'k1', 'a1')", [ep]);
    const [m1] = await db.query<{ ok: boolean }>("select public.push_subscription_mine($1) as ok", [ep]);
    expect(m1.ok).toBe(true);
    await db.as(ana);
    const [m2] = await db.query<{ ok: boolean }>("select public.push_subscription_mine($1) as ok", [ep]);
    expect(m2.ok).toBe(false);
    await db.query("select public.push_subscribe($1, 'k2', 'a2')", [ep]);
    await db.asAdminDb();
    const [row] = await db.query<{ user_id: string }>("select user_id from public.push_subscriptions where endpoint = $1", [ep]);
    expect(row.user_id).toBe(ana);
    // Releasing only removes your own.
    await db.as(me);
    await db.query("select public.push_unsubscribe($1)", [ep]);
    await db.asAdminDb();
    expect(await db.count("select 1 from public.push_subscriptions where endpoint = $1", [ep])).toBe(1);
    await db.asAnon();
    expect(await db.fails("select public.push_subscribe($1, 'k', 'a')", [ep])).toBe("42501");
  });
});
