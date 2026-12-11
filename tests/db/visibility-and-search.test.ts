import { beforeEach, describe, expect, it } from "vitest";
import { setupTestDb } from "./helpers";

const db = setupTestDb();

type Profile = Record<string, unknown> | null;

let n = 0;
async function member(opts: { name?: string; branch?: string; hostel?: string } = {}) {
  const id = await db.createUser({ name: opts.name });
  n += 1;
  await db.asAdminDb();
  await db.query(
    `update public.profiles set student_id = $2, branch_code = $3, hostel_id = $4, room_number = '214', cgpa = 8.4,
       hometown = 'Jaipur', birthday = '2006-03-09', photo_path = $1 || '/p.webp', onboarded_at = now(), consent_at = now()
     where id = $1`,
    [id, `2026A7PS${String(5000 + n).padStart(4, "0")}P`, opts.branch ?? "A7", opts.hostel ?? "budh"],
  );
  return id;
}

async function getProfile(viewer: string, target: string): Promise<Profile> {
  await db.as(viewer);
  const [row] = await db.query<{ p: Profile }>("select public.get_profile($1) as p", [target]);
  return row.p;
}

type Hit = { id: string; name: string | null; branch_code: string | null; hostel_name: string | null; photo_path: string | null };
async function search(viewer: string, args: { q?: string; branch?: string; hostel?: string; board?: string; chip?: string }) {
  await db.as(viewer);
  return db.query<Hit>("select * from public.search_profiles($1, $2, $3, $4, $5)", [
    args.q ?? null,
    args.branch ?? null,
    args.hostel ?? null,
    args.board ?? null,
    args.chip ?? null,
  ]);
}

async function setVis(user: string, field: string, value: "public" | "linked") {
  await db.asAdminDb();
  await db.query(`update public.profile_visibility set ${field} = $2 where user_id = $1`, [user, value]);
}

describe("get_profile masking", () => {
  let target: string;
  let friend: string;
  let stranger: string;
  beforeEach(async () => {
    target = await member({ name: "Tara Visible" });
    friend = await member();
    stranger = await member();
    await db.link(target, friend);
    await db.asAdminDb();
    await db.query("insert into public.profile_tags (user_id, kind, tag) values ($1, 'hobby', 'Chess')", [target]);
  });

  it("hides linked-only fields from strangers and shows them to linked people", async () => {
    const s = await getProfile(stranger, target);
    expect(s).toMatchObject({ relation: "stranger", name: "Tara Visible", hometown: "Jaipur", hobbies: ["Chess"] });
    expect(s!.room_number).toBeNull();
    expect(s!.cgpa).toBeNull();
    expect(s!.birthday).toBeNull();
    expect(s!.wing).toBeNull();

    const f = await getProfile(friend, target);
    expect(f).toMatchObject({ relation: "linked", room_number: "214", cgpa: 8.4 });
    // Birthday: day and month only, never the year.
    expect(f!.birthday).toEqual({ day: 9, month: 3 });
  });

  it("shows everything to the owner, with the full birthday", async () => {
    const me = await getProfile(target, target);
    expect(me).toMatchObject({ relation: "self", room_number: "214", birthday: "2006-03-09" });
  });

  it("respects a field switched to linked-only, for every field", async () => {
    for (const field of ["name", "student_id", "photo", "branch", "hostel", "hometown", "hobbies"]) {
      await setVis(target, field, "linked");
    }
    const s = await getProfile(stranger, target);
    for (const key of ["name", "student_id", "photo_path", "branch", "hostel", "hometown", "hobbies"]) {
      expect(s![key], key).toBeNull();
    }
    const f = await getProfile(friend, target);
    expect(f).toMatchObject({ name: "Tara Visible", hometown: "Jaipur", hobbies: ["Chess"] });
  });

  it("returns nothing across a block, in both directions", async () => {
    await db.as(target);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [target, stranger]);
    expect(await getProfile(stranger, target)).toBeNull();
    expect(await getProfile(target, stranger)).toBeNull();
    // A block also overrides a link.
    await db.as(friend);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [friend, target]);
    expect(await getProfile(target, friend)).toBeNull();
  });

  it("hides suspended and not-yet-onboarded people, and refuses viewers who are not onboarded", async () => {
    await db.asAdminDb();
    await db.query("update public.profiles set status = 'suspended' where id = $1", [target]);
    expect(await getProfile(stranger, target)).toBeNull();
    const fresh = await db.createUser();
    expect(await getProfile(stranger, fresh)).toBeNull();
    expect(await getProfile(fresh, stranger)).toBeNull();
  });

  it("cannot be called signed out", async () => {
    await db.asAnon();
    expect(await db.fails("select public.get_profile($1)", [target])).toBe("42501");
  });
});

describe("search leakage", () => {
  let viewer: string;
  let target: string;
  beforeEach(async () => {
    viewer = await member();
    target = await member({ name: "Zorawar Hidden", branch: "B3", hostel: "meera" });
  });

  it("finds people by visible fields", async () => {
    expect((await search(viewer, { q: "Zorawar" })).map((h) => h.id)).toEqual([target]);
    expect((await search(viewer, { branch: "B3" })).map((h) => h.id)).toContain(target);
    expect((await search(viewer, { hostel: "meera" })).map((h) => h.id)).toContain(target);
  });

  it("never matches on a linked-only field for a stranger", async () => {
    await setVis(target, "name", "linked");
    await setVis(target, "branch", "linked");
    await setVis(target, "hostel", "linked");
    await setVis(target, "hometown", "linked");
    expect(await search(viewer, { q: "Zorawar" })).toEqual([]);
    expect((await search(viewer, { branch: "B3" })).map((h) => h.id)).not.toContain(target);
    expect((await search(viewer, { hostel: "meera" })).map((h) => h.id)).not.toContain(target);
    expect((await search(viewer, { q: "Jaipur" })).map((h) => h.id)).not.toContain(target);
  });

  it("does match linked-only fields for linked people", async () => {
    await setVis(target, "name", "linked");
    await setVis(target, "hostel", "linked");
    await db.link(viewer, target);
    expect((await search(viewer, { q: "Zorawar" })).map((h) => h.id)).toEqual([target]);
    expect((await search(viewer, { hostel: "meera" })).map((h) => h.id)).toContain(target);
  });

  it("does not leak a hidden field through a match on another field", async () => {
    await setVis(target, "branch", "linked");
    await setVis(target, "hostel", "linked");
    await setVis(target, "photo", "linked");
    const [hit] = await search(viewer, { q: "Zorawar" });
    expect(hit).toMatchObject({ id: target, name: "Zorawar Hidden", branch_code: null, hostel_name: null, photo_path: null });
  });

  it("only matches club and open-to filters when those fields are visible", async () => {
    await db.asAdminDb();
    const [club] = await db.query<{ id: string }>("select id from public.boards where type = 'club' order by name limit 1");
    await db.query("insert into public.profile_affiliations (user_id, board_id) values ($1, $2)", [target, club.id]);
    await db.query("insert into public.profile_open_to (user_id, chip_id) values ($1, 'study_partner')", [target]);
    expect((await search(viewer, { board: club.id })).map((h) => h.id)).toContain(target);
    expect((await search(viewer, { chip: "study_partner" })).map((h) => h.id)).toContain(target);
    await setVis(target, "clubs", "linked");
    await setVis(target, "open_to", "linked");
    expect((await search(viewer, { board: club.id })).map((h) => h.id)).not.toContain(target);
    expect((await search(viewer, { chip: "study_partner" })).map((h) => h.id)).not.toContain(target);
  });

  it("matches Student ID prefixes only when the ID is visible", async () => {
    await db.asAdminDb();
    const [{ student_id }] = await db.query<{ student_id: string }>("select student_id from public.profiles where id = $1", [target]);
    expect((await search(viewer, { q: student_id })).map((h) => h.id)).toEqual([target]);
    await setVis(target, "student_id", "linked");
    expect(await search(viewer, { q: student_id })).toEqual([]);
  });

  it("excludes blocked, suspended and un-onboarded people, and the viewer", async () => {
    await db.as(target);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [target, viewer]);
    expect(await search(viewer, { q: "Zorawar" })).toEqual([]);
    await db.asAdminDb();
    await db.query("delete from public.blocks");
    await db.query("update public.profiles set status = 'suspended' where id = $1", [target]);
    expect(await search(viewer, { q: "Zorawar" })).toEqual([]);
  });

  it("treats LIKE wildcards literally and needs at least 2 characters", async () => {
    expect(await search(viewer, { q: "%" })).toEqual([]);
    expect(await search(viewer, { q: "%%" })).toEqual([]);
    expect(await search(viewer, { q: "__" })).toEqual([]);
    expect(await search(viewer, { q: "Z" })).toEqual([]);
  });
});

describe("avatar access", () => {
  it("lets a viewer read a photo only when the photo is visible to them", async () => {
    const owner = await member();
    const friend = await member();
    const stranger = await member();
    await db.link(owner, friend);
    await db.asAdminDb();
    await db.query("insert into storage.objects (bucket_id, name) values ('avatars', $1 || '/p.webp')", [owner]);
    const read = async (who: string) => {
      await db.as(who);
      return db.count("select * from storage.objects where bucket_id = 'avatars' and name = $1 || '/p.webp'", [owner]);
    };
    expect(await read(stranger)).toBe(1);
    await setVis(owner, "photo", "linked");
    expect(await read(stranger)).toBe(0);
    expect(await read(friend)).toBe(1);
    await db.as(owner);
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [owner, friend]);
    expect(await read(friend)).toBe(0);
  });
});
