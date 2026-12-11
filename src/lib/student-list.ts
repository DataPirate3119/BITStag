/**
 * Parsing the institute student list (CSV) for the admin upload.
 * Accepts a header row with a Student ID column (`student_id`, `bits id` or
 * `id`), a `name` column and an `email` column. The database validates every
 * row again; this only shapes the file and reports obvious problems.
 */

export type StudentRow = { student_id: string; name: string; email: string };

export function parseCsv(text: string): string[][] {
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

const ID_HEADERS = ["student_id", "bits id", "bits_id", "id", "student id"];

export function parseStudentList(
  text: string,
):
  | { ok: true; rows: StudentRow[] }
  | { ok: false; error: "empty" | "columns" } {
  const [header, ...body] = parseCsv(text.replace(/^﻿/, ""));
  if (!header || body.length === 0) return { ok: false, error: "empty" };
  const cols = header.map((h) => h.trim().toLowerCase());
  const iId = cols.findIndex((c) => ID_HEADERS.includes(c));
  const iName = cols.indexOf("name");
  const iEmail = cols.indexOf("email");
  if (iId < 0 || iEmail < 0) return { ok: false, error: "columns" };
  return {
    ok: true,
    rows: body.map((r) => ({
      student_id: (r[iId] ?? "").trim().toUpperCase(),
      name: iName >= 0 ? (r[iName] ?? "").trim().replace(/\s+/g, " ") : "",
      email: (r[iEmail] ?? "").trim().toLowerCase(),
    })),
  };
}

export function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}
