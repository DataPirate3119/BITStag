import { describe, expect, it } from "vitest";
import { setupTestDb } from "./helpers";

const db = setupTestDb();

describe("sign-up domain enforcement", () => {
  it.each([
    "someone@gmail.com",
    "f20260001@hyderabad.bits-pilani.ac.in",
    "f20260001@evil.pilani.bits-pilani.ac.in",
    "f20260001@pilani.bits-pilani.ac.in.evil.com",
    "f20260001@pilani.bits-pilani.ac.in@evil.com",
    "@pilani.bits-pilani.ac.in",
  ])("rejects %s", async (email) => {
    await db.asAdminDb();
    const code = await db.fails(
      "insert into auth.users (id, aud, role, email) values (gen_random_uuid(), 'authenticated', 'authenticated', $1)",
      [email],
    );
    expect(code).toBe("42501");
  });

  it("accepts the Pilani domain in any letter case", async () => {
    const id = await db.createUser({ email: "F20260001@Pilani.BITS-Pilani.ac.in" });
    expect(id).toBeTruthy();
  });

  it("blocks changing an account's email to another domain", async () => {
    const id = await db.createUser();
    await db.asAdminDb();
    expect(await db.fails("update auth.users set email = 'x@gmail.com' where id = $1", [id])).toBe("42501");
  });

  it("creates the profile, visibility defaults, notification settings and a BITStag code", async () => {
    const id = await db.createUser({ name: "Riya Sharma" });
    await db.asAdminDb();
    const [profile] = await db.query<{ display_name: string; status: string; id_verification: string }>(
      "select display_name, status, id_verification from public.profiles where id = $1",
      [id],
    );
    expect(profile).toEqual({ display_name: "Riya Sharma", status: "active", id_verification: "self_asserted" });

    const [vis] = await db.query<Record<string, string>>("select * from public.profile_visibility where user_id = $1", [id]);
    expect(vis.room_number).toBe("linked");
    expect(vis.cgpa).toBe("linked");
    expect(vis.birthday).toBe("linked");
    expect(vis.wing).toBe("linked");
    for (const field of ["name", "student_id", "photo", "branch", "departments", "clubs", "sports", "hostel", "hometown", "hobbies", "open_to", "ask_me_about"]) {
      expect(vis[field], field).toBe("public");
    }

    const [ns] = await db.query<Record<string, unknown>>("select * from public.notification_settings where user_id = $1", [id]);
    expect(ns.messages).toBe(true);
    expect(ns.wanted).toBe(false);
    expect(ns.board_chat).toBe(false);
    expect(ns.show_private_previews).toBe(false);

    const [code] = await db.query<{ code: string }>("select code from private.bitstag_codes where user_id = $1", [id]);
    expect(code.code).toMatch(/^[0-9]{6}$/);
  });
});

describe("profiles RLS", () => {
  it("lets a user read their own row and nobody else's", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    await db.as(a);
    const rows = await db.query<{ id: string }>("select id from public.profiles");
    expect(rows.map((r) => r.id)).toEqual([a]);
    expect(await db.count("select * from public.profile_visibility where user_id = $1", [b])).toBe(0);
    expect(await db.count("update public.profiles set hometown = 'x' where id = $1", [b])).toBe(0);
  });

  it("does not let users change their status, verification or campus", async () => {
    const a = await db.createUser();
    await db.as(a);
    expect(await db.fails("update public.profiles set status = 'active' where id = $1", [a])).toBe("42501");
    expect(await db.fails("update public.profiles set id_verification = 'verified' where id = $1", [a])).toBe("42501");
    expect(await db.fails("update public.profiles set campus = 'pilani' where id = $1", [a])).toBe("42501");
    expect(await db.fails("delete from public.profiles where id = $1", [a])).toBe("42501");
  });

  it("validates the Student ID format and lets it be set only once", async () => {
    const a = await db.createUser();
    await db.as(a);
    expect(await db.fails("update public.profiles set student_id = 'hello' where id = $1", [a])).toBe("22023");
    expect(await db.fails("update public.profiles set student_id = '2026A7PS0123' where id = $1", [a])).toBe("22023");
    await db.query("update public.profiles set student_id = '2026a7ps0123p' where id = $1", [a]);
    const [row] = await db.query<{ student_id: string }>("select student_id from public.profiles where id = $1", [a]);
    expect(row.student_id).toBe("2026A7PS0123P");
    expect(await db.fails("update public.profiles set student_id = '2026A7PS0124P' where id = $1", [a])).toBe("42501");
  });

  it("accepts single degree, dual degree first year and dual degree IDs", async () => {
    for (const sid of ["2026A7PS0123P", "2026B4PS0123P", "2026B4A70123P", "2025ADPS0603P"]) {
      const u = await db.createUser();
      await db.as(u);
      await db.query("update public.profiles set student_id = $2 where id = $1", [u, sid]);
    }
  });

  it("keeps Student IDs unique", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    await db.as(a);
    await db.query("update public.profiles set student_id = '2026A7PS0999P' where id = $1", [a]);
    await db.as(b);
    expect(await db.fails("update public.profiles set student_id = '2026A7PS0999P' where id = $1", [b])).toBe("23505");
  });

  it("caps open-to chips at 5 and prompts at 3 short lines", async () => {
    const a = await db.createUser();
    await db.as(a);
    for (const chip of ["study_partner", "project_team", "club_recruiting", "sports_partner", "mentoring"]) {
      await db.query("insert into public.profile_open_to (user_id, chip_id) values ($1, $2)", [a, chip]);
    }
    expect(await db.fails("insert into public.profile_open_to (user_id, chip_id) values ($1, 'casual_chat')", [a])).toBe("23514");
    expect(await db.fails("insert into public.profile_prompts (user_id, position, body) values ($1, 4, 'x')", [a])).toBe("23514");
    expect(await db.fails("insert into public.profile_prompts (user_id, position, body) values ($1, 1, $2)", [a, "x".repeat(81)])).toBe("23514");
  });

  it("does not let a user write tags onto someone else's profile", async () => {
    const a = await db.createUser();
    const b = await db.createUser();
    await db.as(a);
    expect(await db.fails("insert into public.profile_tags (user_id, kind, tag) values ($1, 'hobby', 'x')", [b])).toBe("42501");
  });
});
