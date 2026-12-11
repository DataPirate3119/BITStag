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

describe("share card", () => {
  it("carries only public fields and never a code", async () => {
    const a = await member("Card Person");
    await db.asAdminDb();
    await db.query("insert into public.profile_open_to (user_id, chip_id) values ($1, 'study_partner')", [a]);
    await db.query("update public.profile_visibility set name = 'public', branch = 'linked', open_to = 'public' where user_id = $1", [a]);
    await db.as(a);
    const [row] = await db.query<{ c: Record<string, unknown> }>("select public.my_share_card() as c");
    expect(row.c.name).toBe("Card Person");
    expect(row.c.branch).toBeNull();
    expect(row.c.open_to).toEqual(["Study partner"]);
    expect(JSON.stringify(row.c)).not.toMatch(/code|room|hostel|student_id/);

    await db.asAnon();
    expect(await db.fails("select public.my_share_card()")).toBe("42501");
  });
});
