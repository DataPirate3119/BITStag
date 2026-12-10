import { describe, expect, it } from "vitest";
import { branchCodesFromStudentId, isAllowedEmail, isValidStudentId } from "./identity";

describe("isAllowedEmail", () => {
  it.each([
    ["f20260001@pilani.bits-pilani.ac.in", true],
    ["F20260001@PILANI.BITS-PILANI.AC.IN", true],
    ["  f20260001@pilani.bits-pilani.ac.in ", true],
    ["someone@gmail.com", false],
    ["x@evil.pilani.bits-pilani.ac.in", false],
    ["x@pilani.bits-pilani.ac.in.evil.com", false],
    ["x@pilani.bits-pilani.ac.in@evil.com", false],
    ["@pilani.bits-pilani.ac.in", false],
    ["", false],
  ])("%s -> %s", (email, ok) => {
    expect(isAllowedEmail(email)).toBe(ok);
  });
});

describe("isValidStudentId", () => {
  it.each(["2026A7PS0123P", "2026B4PS0123P", "2026B4A70123P", "2026ADPS0603P", "2022AAPS1234P", "2026a7ps0123p"])(
    "accepts %s",
    (id) => expect(isValidStudentId(id)).toBe(true),
  );
  it.each(["2026A7PS0123", "1926A7PS0123P", "2026E7PS0123P", "2026A7PS012P", "2026A7PS0123H", "f20260123"])(
    "rejects %s",
    (id) => expect(isValidStudentId(id)).toBe(false),
  );
});

describe("branchCodesFromStudentId", () => {
  it("reads single and dual degree branch codes", () => {
    expect(branchCodesFromStudentId("2026A7PS0123P")).toEqual(["A7"]);
    expect(branchCodesFromStudentId("2026B4PS0123P")).toEqual(["B4"]);
    expect(branchCodesFromStudentId("2026B4A70123P")).toEqual(["B4", "A7"]);
    expect(branchCodesFromStudentId("nope")).toEqual([]);
  });
});
