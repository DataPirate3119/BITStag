import { describe, expect, it } from "vitest";
import { setupTestDb } from "./helpers";

const db = setupTestDb();

type Result = { ok: boolean; error?: string; verification?: string };

async function onboard(user: string, sid: string, opts: { name?: string; branch?: string; consent?: boolean } = {}) {
  await db.as(user);
  const [row] = await db.query<{ r: Result }>("select public.complete_onboarding($1, $2, $3, $4) as r", [
    opts.name ?? "Riya Sharma",
    sid,
    opts.branch ?? "A7",
    opts.consent ?? true,
  ]);
  return row.r;
}

async function useSource(source: "directory" | "self_asserted") {
  await db.asAdminDb();
  await db.query("update public.app_settings set value = to_jsonb($1::text) where key = 'id_verification_source'", [source]);
}

async function addToDirectory(email: string, sid: string) {
  await db.asAdminDb();
  await db.query("insert into private.student_directory (email, student_id, batch) values (lower($1), $2, 2026)", [email, sid]);
}

describe("complete_onboarding", () => {
  it("needs consent, a valid name, a valid Student ID and a known branch", async () => {
    await useSource("self_asserted");
    const u = await db.createUser();
    expect(await onboard(u, "2026A7PS0123P", { consent: false })).toEqual({ ok: false, error: "consent_required" });
    expect(await onboard(u, "2026A7PS0123P", { name: "  " })).toEqual({ ok: false, error: "name_invalid" });
    expect(await onboard(u, "2026A7PS0123")).toEqual({ ok: false, error: "student_id_invalid" });
    expect(await onboard(u, "2026A7PS0123P", { branch: "ZZ" })).toEqual({ ok: false, error: "branch_invalid" });
  });

  it("saves the profile and normalises the ID", async () => {
    await useSource("self_asserted");
    const u = await db.createUser();
    expect(await onboard(u, " 2026b4a70123p ", { branch: "B4", name: "  Riya  " })).toEqual({ ok: true, verification: "self_asserted" });
    const [p] = await db.query<Record<string, unknown>>(
      "select display_name, student_id, branch_code, id_verification, consent_at is not null as consented, onboarded_at is not null as onboarded from public.profiles where id = $1",
      [u],
    );
    expect(p).toEqual({ display_name: "Riya", student_id: "2026B4A70123P", branch_code: "B4", id_verification: "self_asserted", consented: true, onboarded: true });
  });

  it("runs only once", async () => {
    await useSource("self_asserted");
    const u = await db.createUser();
    await onboard(u, "2026A7PS0123P");
    expect(await onboard(u, "2026A7PS0999P")).toEqual({ ok: false, error: "already_onboarded" });
  });

  it("refuses an ID already registered to someone else and flags it for the admin", async () => {
    await useSource("self_asserted");
    const a = await db.createUser();
    const b = await db.createUser();
    await onboard(a, "2026A7PS0123P");
    expect(await onboard(b, "2026A7PS0123P")).toEqual({ ok: false, error: "student_id_taken" });
    await db.asAdminDb();
    const reviews = await db.query<{ reason: string }>("select reason from public.verification_reviews where user_id = $1", [b]);
    expect(reviews).toEqual([{ reason: "impersonation_report" }]);
  });

  it("verifies an ID that matches the directory", async () => {
    await useSource("directory");
    const u = await db.createUser({ email: "f20269001@pilani.bits-pilani.ac.in" });
    await addToDirectory("f20269001@pilani.bits-pilani.ac.in", "2026A7PS9001P");
    expect(await onboard(u, "2026A7PS9001P")).toEqual({ ok: true, verification: "verified" });
  });

  it("sends a mismatch to admin review instead of rejecting it", async () => {
    await useSource("directory");
    const u = await db.createUser({ email: "f20269002@pilani.bits-pilani.ac.in" });
    await addToDirectory("f20269002@pilani.bits-pilani.ac.in", "2026A7PS9002P");
    expect(await onboard(u, "2026A7PS9999P")).toEqual({ ok: true, verification: "pending_review" });
    await db.asAdminDb();
    expect(await db.query("select reason from public.verification_reviews where user_id = $1", [u])).toEqual([{ reason: "id_mismatch" }]);
  });

  it("sends someone else's directory ID to review as a mismatch", async () => {
    await useSource("directory");
    const u = await db.createUser({ email: "f20269003@pilani.bits-pilani.ac.in" });
    await addToDirectory("f20269004@pilani.bits-pilani.ac.in", "2026A7PS9004P");
    expect(await onboard(u, "2026A7PS9004P")).toEqual({ ok: true, verification: "pending_review" });
    await db.asAdminDb();
    expect(await db.query("select reason from public.verification_reviews where user_id = $1", [u])).toEqual([{ reason: "id_mismatch" }]);
  });

  it("sends an email with no directory entry to review", async () => {
    await useSource("directory");
    const u = await db.createUser({ email: "f20269005@pilani.bits-pilani.ac.in" });
    expect(await onboard(u, "2026A7PS9005P")).toEqual({ ok: true, verification: "pending_review" });
    await db.asAdminDb();
    expect(await db.query("select reason from public.verification_reviews where user_id = $1", [u])).toEqual([{ reason: "no_directory_entry" }]);
  });

  it("is not callable without signing in, and the directory stays unreadable", async () => {
    await db.asAnon();
    expect(await db.fails("select public.complete_onboarding('a', '2026A7PS0123P', 'A7', true)")).toBe("42501");
    const u = await db.createUser();
    await db.as(u);
    expect(await db.fails("select private.verify_student_id($1, '2026A7PS0123P')", [u])).toBe("42501");
  });
});

describe("next_profile_nudge", () => {
  it("shows at most one nudge a day and skips dismissed ones", async () => {
    await useSource("self_asserted");
    const u = await db.createUser();
    await db.as(u);
    expect((await db.query<{ n: string | null }>("select public.next_profile_nudge() as n"))[0].n).toBeNull(); // not onboarded
    await onboard(u, "2026A7PS0777P");
    await db.as(u);
    expect((await db.query<{ n: string }>("select public.next_profile_nudge() as n"))[0].n).toBe("photo");
    expect((await db.query<{ n: string | null }>("select public.next_profile_nudge() as n"))[0].n).toBeNull();

    // Next day, after dismissing "photo": the next missing field comes up.
    await db.query("update public.profile_nudges set dismissed_at = now(), last_shown_at = now() - interval '2 days' where user_id = $1", [u]);
    expect((await db.query<{ n: string }>("select public.next_profile_nudge() as n"))[0].n).toBe("hostel");
  });
});

describe("word filter", () => {
  it("blocks obvious abuse in prompts and tags, including look-alike spellings", async () => {
    const u = await db.createUser();
    await db.as(u);
    expect(await db.fails("insert into public.profile_prompts (user_id, position, body) values ($1, 1, 'ask me why you are a b1tch')", [u])).toBe("23514");
    expect(await db.fails("insert into public.profile_tags (user_id, kind, tag) values ($1, 'hobby', 'CHUTIYA stuff')", [u])).toBe("23514");
  });

  it("lets normal text through, including words that contain a blocked word", async () => {
    const u = await db.createUser();
    await db.as(u);
    await db.query("insert into public.profile_prompts (user_id, position, body) values ($1, 1, 'Ask me about: Scunthorpe, Dickens and being the MC at Oasis')", [u]);
    await db.query("insert into public.profile_tags (user_id, kind, tag) values ($1, 'hobby', 'Badminton at SAC')", [u]);
  });
});
