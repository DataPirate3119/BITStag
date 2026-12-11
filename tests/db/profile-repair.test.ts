import { describe, expect, it } from "vitest";
import { setupTestDb } from "./helpers";

const db = setupTestDb();

describe("repairing a missing profile", () => {
  it("recreates the profile, visibility, code and settings for an allowed account", async () => {
    const id = await db.createUser({ name: "Early Bird" });
    await db.asAdminDb();
    await db.query("delete from public.profiles where id = $1", [id]);
    await db.as(id);
    const [r] = await db.query<{ ok: boolean }>("select public.ensure_my_profile() as ok");
    expect(r.ok).toBe(true);
    await db.asAdminDb();
    const [p] = await db.query<{ display_name: string }>("select display_name from public.profiles where id = $1", [id]);
    expect(p.display_name).toBe("Early Bird");
    expect(await db.query("select 1 from public.profile_visibility where user_id = $1", [id])).toHaveLength(1);
    expect(await db.query("select 1 from private.bitstag_codes where user_id = $1", [id])).toHaveLength(1);
    expect(await db.query("select 1 from public.notification_settings where user_id = $1", [id])).toHaveLength(1);
  });

  it("is a no-op when the profile exists, and refuses anonymous callers", async () => {
    const id = await db.createUser();
    await db.as(id);
    const [r] = await db.query<{ ok: boolean }>("select public.ensure_my_profile() as ok");
    expect(r.ok).toBe(true);
    await db.asAnon();
    expect(await db.fails("select public.ensure_my_profile()")).toBe("42501");
  });

  it("does not create a profile for an account outside the allowed domain", async () => {
    const id = await db.createUser();
    await db.asAdminDb();
    await db.query("delete from public.profiles where id = $1", [id]);
    await db.query("alter table auth.users disable trigger user");
    await db.query("update auth.users set email = 'someone@gmail.com' where id = $1", [id]);
    await db.query("alter table auth.users enable trigger user");
    await db.as(id);
    const [r] = await db.query<{ ok: boolean }>("select public.ensure_my_profile() as ok");
    expect(r.ok).toBe(false);
  });
});
