import { describe, expect, it } from "vitest";
import { setupTestDb } from "./helpers";

const db = setupTestDb();

type Result = { ok: boolean; error?: string; verification?: string };

let serial = 100;
async function newStudent(googleName: string) {
  serial += 1;
  const email = `f2026${String(serial).padStart(4, "0")}@pilani.bits-pilani.ac.in`;
  const id = await db.createUser({ email, name: googleName });
  return { id, email, sid: `2026A7PS${String(serial).padStart(4, "0")}P` };
}
async function useDirectory() {
  await db.asAdminDb();
  await db.query("update public.app_settings set value = to_jsonb('directory'::text) where key = 'id_verification_source'");
}
async function onboard(user: string, sid: string, name: string) {
  await db.as(user);
  const [row] = await db.query<{ r: Result }>("select public.complete_onboarding($1, $2, 'A7', true) as r", [name, sid]);
  return row.r;
}
async function makeAdmin() {
  const admin = await db.createUser({ email: "f20990999@pilani.bits-pilani.ac.in", name: "Admin Person" });
  await db.asAdminDb();
  await db.query("update public.profiles set onboarded_at = now(), consent_at = now() where id = $1", [admin]);
  await db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [admin]);
  return admin;
}
async function importRows(admin: string, rows: { student_id: string; name: string; email: string }[]) {
  await db.asMfa(admin);
  const [r] = await db.query<{ r: Record<string, unknown> }>("select public.admin_import_students($1::jsonb) as r", [
    JSON.stringify(rows),
  ]);
  return r.r;
}
async function openReviews(user: string) {
  await db.asAdminDb();
  return db.query<{ reason: string }>("select reason from public.verification_reviews where user_id = $1 and status = 'open'", [
    user,
  ]);
}
async function verification(user: string) {
  await db.asAdminDb();
  const [p] = await db.query<{ v: string }>("select id_verification as v from public.profiles where id = $1", [user]);
  return p.v;
}

describe("name matching", () => {
  it("tolerates case, initials, order and extra names, but not different people", async () => {
    await db.asAdminDb();
    const cases: [string, string, boolean][] = [
      ["RIYA SHARMA", "Riya Sharma", true],
      ["Sharma Riya", "riya sharma", true],
      ["Riya K. Sharma", "Riya Sharma", true],
      ["Aarav Kumar Singh", "Aarav Singh", true],
      ["Riya", "Riya Sharma", true],
      ["Riya Sharma", "Aditi Verma", false],
      ["Riya Sharma", "Riya Verma", false],
      ["", "Riya Sharma", false],
    ];
    for (const [a, b, want] of cases) {
      const [r] = await db.query<{ m: boolean }>("select private.names_match($1, $2) as m", [a, b]);
      expect([a, b, r.m]).toEqual([a, b, want]);
    }
  });
});

describe("automatic check against the student list", () => {
  it("verifies a matching ID and name with no admin step", async () => {
    await useDirectory();
    const admin = await makeAdmin();
    const s = await newStudent("Riya Sharma");
    await importRows(admin, [{ student_id: s.sid, name: "RIYA SHARMA", email: s.email }]);
    expect(await onboard(s.id, s.sid, "Riya")).toEqual({ ok: true, verification: "verified" });
    expect(await openReviews(s.id)).toEqual([]);
  });

  it("sends a name that matches neither the typed nor the Google name to the admin", async () => {
    await useDirectory();
    const admin = await makeAdmin();
    const s = await newStudent("Someone Else");
    await importRows(admin, [{ student_id: s.sid, name: "Riya Sharma", email: s.email }]);
    expect(await onboard(s.id, s.sid, "Totally Different")).toEqual({ ok: true, verification: "pending_review" });
    expect(await openReviews(s.id)).toEqual([{ reason: "name_mismatch" }]);
    // The admin hears about it in the app.
    await db.asAdminDb();
    const alerts = await db.query("select 1 from public.notifications where user_id = $1 and kind = 'id_check_needed'", [admin]);
    expect(alerts.length).toBe(1);
  });

  it("sends a wrong Student ID to the admin", async () => {
    await useDirectory();
    const admin = await makeAdmin();
    const s = await newStudent("Riya Sharma");
    await importRows(admin, [{ student_id: s.sid, name: "Riya Sharma", email: s.email }]);
    expect(await onboard(s.id, "2026A7PS9999P", "Riya Sharma")).toEqual({ ok: true, verification: "pending_review" });
    expect(await openReviews(s.id)).toEqual([{ reason: "id_mismatch" }]);
  });

  it("verifies people who signed up before the list was uploaded", async () => {
    await useDirectory();
    const admin = await makeAdmin();
    const early = await newStudent("Kabir Mehta");
    const wrong = await newStudent("Tara Iyer");
    expect(await onboard(early.id, early.sid, "Kabir Mehta")).toEqual({ ok: true, verification: "pending_review" });
    expect(await onboard(wrong.id, wrong.sid, "Tara Iyer")).toEqual({ ok: true, verification: "pending_review" });

    const r = await importRows(admin, [
      { student_id: early.sid, name: "Kabir Mehta", email: early.email },
      { student_id: wrong.sid, name: "Somebody Unrelated", email: wrong.email },
    ]);
    expect(r).toMatchObject({ ok: true, saved: 2, auto_verified: 1, still_open: 1 });
    expect(await verification(early.id)).toBe("verified");
    expect(await openReviews(early.id)).toEqual([]);
    expect(await openReviews(wrong.id)).toEqual([{ reason: "name_mismatch" }]);
  });

  it("skips invalid rows and duplicate IDs, and keeps the list private", async () => {
    await useDirectory();
    const admin = await makeAdmin();
    const r = await importRows(admin, [
      { student_id: "2026A7PS0501P", name: "A One", email: "f20260501@pilani.bits-pilani.ac.in" },
      { student_id: "not-an-id", name: "Bad", email: "f20260502@pilani.bits-pilani.ac.in" },
      { student_id: "2026A7PS0503P", name: "Bad Email", email: "someone@gmail.com" },
      { student_id: "2026A7PS0504P", name: "Dup One", email: "f20260504@pilani.bits-pilani.ac.in" },
      { student_id: "2026A7PS0504P", name: "Dup Two", email: "f20260505@pilani.bits-pilani.ac.in" },
    ]);
    expect(r).toMatchObject({ ok: true, received: 5, valid: 3, saved: 1 });

    const student = await newStudent("Any Body");
    await db.as(student.id);
    expect(await db.fails("select * from private.student_directory")).toBe("42501");
    const [notAdmin] = await db.query<{ r: { ok: boolean } }>("select public.admin_import_students('[]'::jsonb) as r");
    expect(notAdmin.r.ok).toBe(false);
    // An admin without the second factor cannot upload either.
    await db.as(admin);
    const [noMfa] = await db.query<{ r: { ok: boolean } }>("select public.admin_import_students('[]'::jsonb) as r");
    expect(noMfa.r.ok).toBe(false);
  });

  it("shows the admin what the list says next to each open case", async () => {
    await useDirectory();
    const admin = await makeAdmin();
    const s = await newStudent("Someone Else");
    await importRows(admin, [{ student_id: s.sid, name: "Riya Sharma", email: s.email }]);
    await onboard(s.id, s.sid, "Totally Different");
    await db.asMfa(admin);
    const rows = await db.query<{ list_name: string; list_student_id: string; reason: string }>(
      "select list_name, list_student_id, reason from public.admin_verification_queue()",
    );
    expect(rows).toEqual([{ list_name: "Riya Sharma", list_student_id: s.sid, reason: "name_mismatch" }]);
  });
});

describe("renaming after verification", () => {
  it("sends a verified profile renamed to a name off the list back to the admin", async () => {
    await useDirectory();
    const admin = await makeAdmin();
    const s = await newStudent("Riya Sharma");
    await importRows(admin, [{ student_id: s.sid, name: "Riya Sharma", email: s.email }]);
    expect(await onboard(s.id, s.sid, "Riya Sharma")).toEqual({ ok: true, verification: "verified" });
    // A nickname that still matches stays verified.
    await db.as(s.id);
    await db.query("update public.profiles set display_name = 'Riya' where id = $1", [s.id]);
    expect(await verification(s.id)).toBe("verified");
    // Someone else's name does not.
    await db.as(s.id);
    await db.query("update public.profiles set display_name = 'Aditi Verma' where id = $1", [s.id]);
    expect(await verification(s.id)).toBe("pending_review");
    expect(await openReviews(s.id)).toEqual([{ reason: "name_mismatch" }]);
  });

  it("no longer lets a matching Google name cover a different display name", async () => {
    await useDirectory();
    const admin = await makeAdmin();
    const s = await newStudent("Riya Sharma");
    await importRows(admin, [{ student_id: s.sid, name: "Riya Sharma", email: s.email }]);
    expect(await onboard(s.id, s.sid, "Aditi Verma")).toEqual({ ok: true, verification: "pending_review" });
  });
});
