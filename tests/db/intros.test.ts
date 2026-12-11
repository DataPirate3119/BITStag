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
type R = { ok: boolean; error?: string; id?: string; accepted?: boolean };
async function rpc<T = R>(who: string, sql: string, params: unknown[] = []) {
  await db.as(who);
  const [row] = await db.query<{ r: T }>(`select ${sql} as r`, params);
  return row.r;
}
// a - b - c - d : a asks b to introduce them onward to d through c.
async function chain() {
  const [a, b, c, d] = [await member("Asha"), await member("Bala"), await member("Chen"), await member("Dev")];
  await db.link(a, b);
  await db.link(b, c);
  await db.link(c, d);
  await db.setFlag("intro_requests", true);
  return { a, b, c, d };
}
const ask = (who: string, target: string, chainIds: string[], msg = "Hi! Same club.") =>
  rpc(who, "public.request_intro($1, $2::uuid[], $3)", [target, chainIds, msg]);
type Intros = {
  incoming: { id: string; chain: { id: string }[] }[];
  to_pass: { id: string; next: { id: string } }[];
  sent: { id: string; status: string }[];
};
const kinds = async (u: string) => {
  await db.asAdminDb();
  return (await db.query<{ kind: string }>("select kind from public.notifications where user_id = $1 and kind like 'intro_%' order by created_at", [u])).map((r) => r.kind);
};

describe("introduction requests", () => {
  it("walks a request along the chain, and accepting links the two people", async () => {
    const p = await chain();
    const r = await ask(p.a, p.d, [p.b, p.c]);
    expect(r.ok).toBe(true);
    // Only the current hop sees it.
    expect((await rpc<Intros>(p.c, "public.my_intros()")).to_pass).toEqual([]);
    expect((await rpc<Intros>(p.d, "public.my_intros()")).incoming).toEqual([]);
    const forB = await rpc<Intros>(p.b, "public.my_intros()");
    expect(forB.to_pass.map((x) => x.next.id)).toEqual([p.c]);
    expect(await rpc(p.c, "public.respond_intro_hop($1, true)", [r.id])).toEqual({ ok: false, error: "unavailable" });
    expect(await rpc(p.b, "public.respond_intro_hop($1, true)", [r.id])).toEqual({ ok: true });
    expect(await rpc(p.c, "public.respond_intro_hop($1, true)", [r.id])).toEqual({ ok: true });
    const forD = await rpc<Intros>(p.d, "public.my_intros()");
    expect(forD.incoming[0].chain.map((x) => x.id)).toEqual([p.b, p.c]);
    expect(await rpc(p.d, "public.respond_intro($1, true)", [r.id])).toEqual({ ok: true, accepted: true });
    await db.asAdminDb();
    expect(await db.count("select 1 from public.links where origin = 'intro' and $1 in (user_a, user_b) and $2 in (user_a, user_b)", [p.a, p.d])).toBe(1);
    expect(await kinds(p.a)).toEqual(["intro_accepted"]);
    expect((await rpc<Intros>(p.a, "public.my_intros()")).sent[0].status).toBe("accepted");
  });

  it("never tells the requester who declined", async () => {
    const p = await chain();
    const r1 = await ask(p.a, p.d, [p.b, p.c]);
    await rpc(p.b, "public.respond_intro_hop($1, false)", [r1.id]);
    expect(await kinds(p.a)).toEqual(["intro_not_accepted"]);
    expect((await rpc<Intros>(p.a, "public.my_intros()")).sent[0].status).toBe("not_accepted");
    // The requester can't read hops.
    await db.as(p.a);
    expect(await db.count("select 1 from public.intro_hops where request_id = $1", [r1.id])).toBe(0);
    const r2 = await ask(p.a, p.d, [p.b, p.c], "Second try");
    await rpc(p.b, "public.respond_intro_hop($1, true)", [r2.id]);
    await rpc(p.c, "public.respond_intro_hop($1, true)", [r2.id]);
    await rpc(p.d, "public.respond_intro($1, false)", [r2.id]);
    expect(await kinds(p.a)).toEqual(["intro_not_accepted", "intro_not_accepted"]);
  });

  it("checks the chain, limits, opt-outs and blocks", async () => {
    const p = await chain();
    const stranger = await member();
    // Not a real chain of links.
    expect(await ask(p.a, p.d, [p.c])).toEqual({ ok: false, error: "chain" });
    expect(await ask(p.a, p.d, [stranger])).toEqual({ ok: false, error: "chain" });
    expect(await ask(p.a, p.c, [p.b, p.b])).toEqual({ ok: false, error: "chain" });
    // Someone who hides their links can't be used to probe them.
    await db.asAdminDb();
    await db.query("update public.profiles set links_hidden = true where id = $1", [p.b]);
    expect(await ask(p.a, p.d, [p.b, p.c])).toEqual({ ok: false, error: "chain" });
    await db.asAdminDb();
    await db.query("update public.profiles set links_hidden = false where id = $1", [p.b]);
    // Already linked.
    expect(await ask(p.a, p.b, [p.c])).toEqual({ ok: false, error: "already_linked" });
    // Opted out of intros.
    await db.asAdminDb();
    await db.query("update public.profiles set receive_intros = false where id = $1", [p.d]);
    expect(await ask(p.a, p.d, [p.b, p.c])).toEqual({ ok: false, error: "chain" });
    await db.asAdminDb();
    await db.query("update public.profiles set receive_intros = true where id = $1", [p.d]);
    // Blocked by the target.
    await db.as(p.d);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [p.d, p.a]);
    expect(await ask(p.a, p.d, [p.b, p.c])).toEqual({ ok: false, error: "chain" });
    await db.asAdminDb();
    await db.query("delete from public.blocks where blocker_id = $1", [p.d]);
    // One pending per pair; 3 a day.
    expect(await ask(p.a, p.d, [p.b, p.c])).toMatchObject({ ok: true });
    expect(await ask(p.a, p.d, [p.b, p.c])).toEqual({ ok: false, error: "pending" });
    expect(await ask(p.a, p.c, [p.b])).toMatchObject({ ok: true });
    const e = await member();
    await db.link(p.d, e);
    expect(await ask(p.a, e, [p.b, p.c, p.d])).toMatchObject({ ok: true });
    const f = await member();
    await db.link(p.c, f);
    expect(await ask(p.a, f, [p.b, p.c])).toEqual({ ok: false, error: "daily_limit" });
    // Message length and direct writes.
    expect(await ask(stranger, p.a, [p.b], "x".repeat(281))).toEqual({ ok: false, error: "message" });
    await db.as(p.a);
    expect(await db.fails("insert into public.intro_requests (requester_id, target_id, message) values ($1, $2, 'x')", [p.a, f])).toBe("42501");
  });

  it("ends quietly if a link along the way is gone, and expires after 7 days", async () => {
    const p = await chain();
    const r = await ask(p.a, p.d, [p.b, p.c]);
    await db.asAdminDb();
    await db.query("delete from public.links where (user_a, user_b) in (select least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid))", [p.b, p.c]);
    expect(await rpc(p.b, "public.respond_intro_hop($1, true)", [r.id])).toEqual({ ok: true });
    expect((await rpc<Intros>(p.a, "public.my_intros()")).sent[0].status).toBe("not_accepted");
    expect((await rpc<Intros>(p.c, "public.my_intros()")).to_pass).toEqual([]);

    await db.link(p.b, p.c);
    const r2 = await ask(p.a, p.d, [p.b, p.c], "again");
    await db.asAdminDb();
    await db.query("update public.intro_requests set expires_at = now() - interval '1 minute' where id = $1", [r2.id]);
    await db.query("select private.run_maintenance()");
    expect(await rpc(p.b, "public.respond_intro_hop($1, true)", [r2.id])).toEqual({ ok: false, error: "unavailable" });
    expect((await rpc<Intros>(p.a, "public.my_intros()")).sent.find((x) => x.id === r2.id)?.status).toBe("expired");
  });
});

describe("reporting introductions (Phase 16)", () => {
  it("lets a person who was asked to pass it on report it, but not one further down the chain", async () => {
    const p = await chain();
    const r = await ask(p.a, p.d, [p.b, p.c]);
    const report = (who: string) => rpc<{ ok: boolean; error?: string }>(who, "public.file_report('intro_request', $1, 'Spam')", [r.id]);
    expect((await report(p.c)).ok).toBe(false); // not reached yet
    expect((await report(p.b)).ok).toBe(true);
  });
});
