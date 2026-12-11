import { describe, expect, it } from "vitest";
import { chunks, parseStudentList } from "./student-list";

describe("student list parsing", () => {
  it("reads the combined CSV and the xlsx-style headers", () => {
    const a = parseStudentList('student_id,name,email\n2026a7ps0001p,"Sharma, Riya",F20260001@pilani.bits-pilani.ac.in\n');
    expect(a).toEqual({
      ok: true,
      rows: [{ student_id: "2026A7PS0001P", name: "Sharma, Riya", email: "f20260001@pilani.bits-pilani.ac.in" }],
    });
    const b = parseStudentList("﻿BITS ID,Name,Email\r\n2025A7PS0002P,  Kabir   Mehta ,f20250002@pilani.bits-pilani.ac.in\r\n");
    expect(b.ok && b.rows[0].name).toBe("Kabir Mehta");
  });
  it("explains a file without the needed columns", () => {
    expect(parseStudentList("name\nRiya\n")).toEqual({ ok: false, error: "columns" });
    expect(parseStudentList("")).toEqual({ ok: false, error: "empty" });
  });
  it("splits into chunks", () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
