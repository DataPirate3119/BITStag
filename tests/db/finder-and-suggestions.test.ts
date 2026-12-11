import { describe, expect, it } from "vitest";
import { setupTestDb } from "./helpers";

const db = setupTestDb();

let n = 0;
async function member(opts: { name?: string; hostel?: string; branch?: string; hometown?: string } = {}) {
  const id = await db.createUser({ name: opts.name });
  n += 1;
  await db.asAdminDb();
  await db.query(
    `update public.profiles set student_id = $2, branch_code = $4, hostel_id = $3, hometown = $5,
       onboarded_at = now(), consent_at = now()
     where id = $1`,
    [
      id,
      `2026A7PS${String(7000 + n).padStart(4, "0")}P`,
      opts.hostel ?? "budh",
      opts.branch ?? "A7",
      opts.hometown ?? null,
    ],
  );
  return id;
}

async function setVisibility(user: string, field: string, value: "public" | "linked") {
  await db.asAdminDb();
  await db.query(`update public.profile_visibility set ${field} = $2 where user_id = $1`, [user, value]);
}
async function hideLinks(user: string) {
  await db.asAdminDb();
  await db.query("update public.profiles set links_hidden = true where id = $1", [user]);
}
async function block(blocker: string, blocked: string) {
  await db.asAdminDb();
  await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);
}
async function wing(name: string, members: string[], hostel = "budh") {
  await db.asAdminDb();
  const [w] = await db.query<{ id: string }>("insert into public.wings (hostel_id, name) values ($1, $2) returning id", [
    hostel,
    name,
  ]);
  for (const m of members) {
    await db.query("insert into public.wing_members (user_id, wing_id) values ($1, $2)", [m, w.id]);
  }
  return w.id;
}

type Card = { id: string; name: string | null; photo_path: string | null; branch_code: string | null; hostel_id: string | null };
type Finder = {
  status: string;
  steps?: Card[];
  hops?: { kind: string; shared: { kind: string; label: string }[] }[];
};
async function find(viewer: string, to: string, from?: string) {
  await db.as(viewer);
  const [r] = await db.query<{ r: Finder }>("select public.find_connection($1, $2) as r", [to, from ?? null]);
  return r.r;
}
type LinksList = { hidden: boolean; count?: number; mutuals?: number; items?: (Card & { mutual: boolean })[] };
async function linksOf(viewer: string, user: string) {
  await db.as(viewer);
  const [r] = await db.query<{ r: LinksList | null }>("select public.profile_links($1) as r", [user]);
  return r.r;
}
type Suggestion = Card & { mutuals: number; wingies: boolean; shared: { kind: string; label: string }[] };
async function suggest(viewer: string) {
  await db.as(viewer);
  const [r] = await db.query<{ r: Suggestion[] }>("select public.suggestions(30) as r");
  return r.r;
}
type Map = { nodes: (Card & { depth: number })[]; edges: [string, string][]; total: number; truncated: boolean };
async function constellation(viewer: string, limit = 200) {
  await db.as(viewer);
  const [r] = await db.query<{ r: Map }>("select public.constellation($1) as r", [limit]);
  return r.r;
}

describe("public links list", () => {
  it("shows anyone's links and count, marks mutuals, and respects hiding and blocks", async () => {
    const [me, ana, ben, cal] = [await member(), await member(), await member(), await member()];
    await db.link(ana, ben);
    await db.link(ana, cal);
    await db.link(me, ben);

    let list = await linksOf(me, ana);
    expect(list?.count).toBe(2);
    expect(list?.mutuals).toBe(1);
    expect(list?.items?.find((i) => i.id === ben)?.mutual).toBe(true);

    // Someone who hid their own list does not show up in other people's lists.
    await hideLinks(cal);
    list = await linksOf(me, ana);
    expect(list?.items?.map((i) => i.id)).toEqual([ben]);
    expect(list?.count).toBe(1);

    // A blocked person is left out for the blocker.
    await block(me, ben);
    list = await linksOf(me, ana);
    expect(list?.count).toBe(0);

    // A hidden list shows nothing but the fact it is hidden; its owner still sees it.
    await hideLinks(ana);
    expect(await linksOf(me, ana)).toEqual({ hidden: true });
    expect((await linksOf(ana, ana))?.count).toBe(2);

    // Blocked either way: nothing at all.
    await block(ana, me);
    expect(await linksOf(me, ana)).toBeNull();
  });

  it("masks names in the list like the profile does", async () => {
    const [me, ana, ben] = [await member(), await member(), await member({ name: "Ben Secret" })];
    await db.link(ana, ben);
    await setVisibility(ben, "name", "linked");
    const list = await linksOf(me, ana);
    expect(list?.items?.[0].id).toBe(ben);
    expect(list?.items?.[0].name).toBeNull();
  });

  it("is not available to signed-out visitors", async () => {
    const ana = await member();
    await db.asAnon();
    expect(await db.fails("select public.profile_links($1)", [ana])).toBe("42501");
  });
});

describe("connection finder", () => {
  it("finds the shortest chain and shows what each pair visibly shares", async () => {
    const me = await member({ hostel: "budh", hometown: "Jaipur" });
    const a = await member({ hostel: "budh", hometown: "Jaipur" });
    const b = await member({ hostel: "ram" });
    const c = await member({ hostel: "ram" });
    const target = await member();
    await db.link(me, a);
    await db.link(a, b);
    await db.link(b, target);
    // A longer route too.
    await db.link(me, c);
    await db.link(c, a);

    const r = await find(me, target);
    expect(r.status).toBe("found");
    expect(r.steps?.map((s) => s.id)).toEqual([me, a, b, target]);
    expect(r.hops?.map((h) => h.kind)).toEqual(["link", "link", "link"]);
    const firstHop = r.hops?.[0].shared.map((s) => s.kind);
    expect(firstHop).toEqual(expect.arrayContaining(["hostel", "branch", "hometown"]));
  });

  it("only lists shared attributes the viewer can see", async () => {
    const me = await member();
    const a = await member({ hometown: "Kota" });
    const b = await member({ hometown: "Kota" });
    await db.link(me, b);
    await db.link(a, b);
    await setVisibility(a, "hometown", "linked"); // me is not linked to a
    const r = await find(me, a);
    const hop = r.hops?.[r.hops.length - 1];
    expect(hop?.shared.map((s) => s.kind)).not.toContain("hometown");
  });

  it("says when there is no path within 6 steps", async () => {
    const people = [];
    for (let i = 0; i < 8; i += 1) people.push(await member());
    for (let i = 0; i < 7; i += 1) await db.link(people[i], people[i + 1]);
    expect((await find(people[0], people[6])).status).toBe("found");
    expect((await find(people[0], people[7])).status).toBe("none");
  });

  it("goes around blocked people and people who hid their links", async () => {
    const [me, mid1, mid2, target] = [await member(), await member(), await member(), await member()];
    await db.link(me, mid1);
    await db.link(mid1, target);
    await db.link(me, mid2);
    await db.link(mid2, await member());

    expect((await find(me, target)).status).toBe("found");
    await hideLinks(mid1);
    expect((await find(me, target)).status).toBe("none");

    const [x, y, z] = [await member(), await member(), await member()];
    await db.link(x, y);
    await db.link(y, z);
    await block(y, x);
    // Block removed the x-y link; also blocking hides y as a step for x.
    expect((await find(x, z)).status).toBe("none");
    // A blocked target answers like "no path".
    const [p, q] = [await member(), await member()];
    await db.link(p, q);
    await block(q, p);
    expect((await find(p, q)).status).toBe("none");
  });

  it("counts wing ties as 'wingies' only when the viewer can see both wings", async () => {
    const [me, wingie, target] = [await member(), await member(), await member()];
    await wing("North", [me, wingie]);
    await db.link(wingie, target);
    // Wing field is linked-only by default: me can see my own wing but not the wingie's.
    expect((await find(me, target)).status).toBe("none");
    await setVisibility(wingie, "wing", "public");
    const r = await find(me, target);
    expect(r.status).toBe("found");
    expect(r.hops?.map((h) => h.kind)).toEqual(["wingies", "link"]);

    // A third person sees the tie only if both wings are visible to them.
    const other = await member();
    await db.link(other, target);
    expect((await find(other, me)).status).toBe("none");
    await setVisibility(me, "wing", "public");
    expect((await find(other, me)).steps?.length).toBe(4);
  });

  it("can find a path between two other people, never through hidden ones", async () => {
    const [me, a, b, c] = [await member(), await member(), await member(), await member()];
    await db.link(a, b);
    await db.link(b, c);
    const r = await find(me, c, a);
    expect(r.steps?.map((s) => s.id)).toEqual([a, b, c]);
    await hideLinks(a);
    expect((await find(me, c, a)).status).toBe("none");
  });

  it("allows 30 searches an hour", async () => {
    const [me, other] = [await member(), await member()];
    for (let i = 0; i < 30; i += 1) expect((await find(me, other)).status).toBe("none");
    expect((await find(me, other)).status).toBe("rate_limited");
  });
});

describe("suggestions", () => {
  it("ranks by visibly shared attributes and mutuals, skipping linked and blocked people", async () => {
    const me = await member({ hostel: "budh", branch: "A7" });
    const friend = await member({ hostel: "ram", branch: "B3" });
    const fof = await member({ hostel: "ram", branch: "B3" });
    const sameHostel = await member({ hostel: "budh", branch: "B3" });
    const blocked = await member({ hostel: "budh", branch: "A7" });
    await db.link(me, friend);
    await db.link(friend, fof);
    await block(blocked, me);

    const list = await suggest(me);
    const ids = list.map((s) => s.id);
    expect(ids).toContain(fof);
    expect(ids).toContain(sameHostel);
    expect(ids).not.toContain(friend);
    expect(ids).not.toContain(blocked);
    expect(list.find((s) => s.id === fof)?.mutuals).toBe(1);
    expect(list.find((s) => s.id === sameHostel)?.shared.map((s) => s.kind)).toContain("hostel");
  });

  it("never uses a linked-only field as a reason", async () => {
    const me = await member({ hostel: "budh", branch: "A7" });
    const other = await member({ hostel: "budh", branch: "B3" });
    await setVisibility(other, "hostel", "linked");
    expect((await suggest(me)).map((s) => s.id)).not.toContain(other);
  });

  it("does not count mutuals through someone who hid their links", async () => {
    const me = await member({ hostel: "budh", branch: "A7" });
    const friend = await member({ hostel: "ram", branch: "B3" });
    const fof = await member({ hostel: "ram", branch: "B3" });
    await db.link(me, friend);
    await db.link(friend, fof);
    await hideLinks(friend);
    expect((await suggest(me)).map((s) => s.id)).not.toContain(fof);
  });

  it("is empty when the suggestions flag is off", async () => {
    const me = await member();
    await member();
    await db.setFlag("suggestions", false);
    expect(await suggest(me)).toEqual([]);
  });
});

describe("link constellation", () => {
  it("maps my links and theirs, leaving out hidden and blocked people", async () => {
    const [me, a, b, a1, b1, hidden, blockedOne] = [
      await member(),
      await member(),
      await member(),
      await member(),
      await member(),
      await member(),
      await member(),
    ];
    await db.link(me, a);
    await db.link(me, b);
    await db.link(a, a1);
    await db.link(b, b1);
    await db.link(a, hidden);
    await db.link(a, blockedOne);
    await hideLinks(hidden);
    await block(me, blockedOne);
    // b hides their list: b stays (my own link) but b's links do not show.
    await hideLinks(b);

    const map = await constellation(me);
    const byId = new Map(map.nodes.map((nd) => [nd.id, nd.depth]));
    expect(byId.get(me)).toBe(0);
    expect(byId.get(a)).toBe(1);
    expect(byId.get(b)).toBe(1);
    expect(byId.get(a1)).toBe(2);
    expect(byId.has(b1)).toBe(false);
    expect(byId.has(hidden)).toBe(false);
    expect(byId.has(blockedOne)).toBe(false);
    for (const [x, y] of map.edges) {
      expect(byId.has(x) && byId.has(y)).toBe(true);
    }
  });

  it("caps the number of people and says there are more", async () => {
    const me = await member();
    const hub = await member();
    await db.link(me, hub);
    for (let i = 0; i < 25; i += 1) await db.link(hub, await member());
    const map = await constellation(me, 20);
    expect(map.nodes.length).toBe(20);
    expect(map.truncated).toBe(true);
    expect(map.total).toBe(27);
  });
});
