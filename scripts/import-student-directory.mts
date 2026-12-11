/**
 * Load an email-to-Student-ID list into private.student_directory.
 *
 *   DATABASE_URL=<direct Postgres URL of the target project> \
 *     node scripts/import-student-directory.mts path/to/list.csv [--dry-run]
 *
 * The CSV needs a header row with `email` and `student_id` columns, and may
 * have `name` (kept for the automatic name check). Easier: upload the same file
 * in the admin area (ID checks page), which also re-runs open checks. The file is personal
 * data: keep it out of the repo (.gitignore blocks *-emails.csv and
 * student-data/), and delete local copies after importing.
 *
 * Re-running is safe: rows are upserted by email. Only counts are printed,
 * never emails, names or IDs.
 */
import { readFileSync } from "node:fs";
import pg from "pg";

const STUDENT_ID = /^20\d{2}[A-D][0-9A-Z][0-9A-Z]{2}\d{4}P$/;
const EMAIL = /^f(20\d{2})\d{4}@pilani\.bits-pilani\.ac\.in$/;

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  const dryRun = args.includes("--dry-run");
  if (!file) throw new Error("Usage: node scripts/import-student-directory.mts <file.csv> [--dry-run]");

  const [header, ...body] = parseCsv(readFileSync(file, "utf8").replace(/^﻿/, ""));
  const cols = header.map((h) => h.trim().toLowerCase());
  const iEmail = cols.indexOf("email");
  const iId = cols.indexOf("student_id");
  const iName = cols.indexOf("name");
  if (iEmail < 0 || iId < 0) throw new Error("CSV needs `email` and `student_id` columns");

  const good = new Map<string, { email: string; studentId: string; batch: number; name: string | null }>();
  const seenIds = new Set<string>();
  let badEmail = 0;
  let badId = 0;
  let dupes = 0;
  for (const r of body) {
    const email = (r[iEmail] ?? "").trim().toLowerCase();
    const studentId = (r[iId] ?? "").trim().toUpperCase();
    const m = EMAIL.exec(email);
    if (!m) {
      badEmail++;
      continue;
    }
    if (!STUDENT_ID.test(studentId)) {
      badId++;
      continue;
    }
    if (good.has(email) || seenIds.has(studentId)) {
      dupes++;
      continue;
    }
    seenIds.add(studentId);
    good.set(email, {
      email,
      studentId,
      batch: Number(m[1]),
      name: iName >= 0 ? (r[iName] ?? "").trim().replace(/\s+/g, " ").slice(0, 120) || null : null,
    });
  }

  console.log(`rows: ${body.length}, valid: ${good.size}, bad email: ${badEmail}, bad id: ${badId}, duplicates skipped: ${dupes}`);
  if (dryRun) return;

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL to the target project's direct Postgres connection string");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("begin");
    const rows = [...good.values()];
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      await client.query(
        `insert into private.student_directory (email, student_id, batch, full_name)
         select * from unnest($1::text[], $2::text[], $3::smallint[], $4::text[])
         on conflict (email) do update set student_id = excluded.student_id, batch = excluded.batch,
           full_name = excluded.full_name, imported_at = now()`,
        [chunk.map((r) => r.email), chunk.map((r) => r.studentId), chunk.map((r) => r.batch), chunk.map((r) => r.name)],
      );
    }
    await client.query("select private.recheck_open_verifications()");
    await client.query("commit");
    const res = await client.query("select count(*)::int as n from private.student_directory");
    console.log(`imported. directory now holds ${res.rows[0].n} entries`);
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
