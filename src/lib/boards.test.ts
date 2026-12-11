import { describe, expect, it } from "vitest";
import { announcementPathOk, boardMonogram, formatWhen, roleLabel } from "./boards";

const B = "0b1c2d3e-4f50-4617-8899-aabbccddeeff";

describe("boardMonogram", () => {
  it("uses a short name of up to 4 characters", () => {
    expect(boardMonogram("Dance Club", "dvm")).toBe("DVM");
  });
  it("falls back to initials, skipping small words", () => {
    expect(boardMonogram("Department of Arts and Media")).toBe("DAM");
    expect(boardMonogram("Music Club", "Music Club Pilani")).toBe("MC");
  });
});

describe("announcementPathOk", () => {
  it("accepts a webp in the board's folder", () => {
    expect(announcementPathOk(B, `${B}/1234abcd-0000-4000-8000-000000000000.webp`)).toBe(true);
  });
  it("refuses other folders, nesting and other types", () => {
    expect(announcementPathOk(B, `ffffffff-4f50-4617-8899-aabbccddeeff/x.webp`)).toBe(false);
    expect(announcementPathOk(B, `${B}/../x.webp`)).toBe(false);
    expect(announcementPathOk(B, `${B}/a/b.webp`)).toBe(false);
    expect(announcementPathOk(B, `${B}/x.png`)).toBe(false);
  });
});

describe("roleLabel and formatWhen", () => {
  it("names roles", () => {
    expect(roleLabel("founder")).toBe("Founder");
    expect(roleLabel(null)).toBe("Member");
  });
  it("formats recent times", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    expect(formatWhen("2026-12-11T11:59:50Z", now)).toBe("just now");
    expect(formatWhen("2026-12-11T11:30:00Z", now)).toBe("30 min ago");
    expect(formatWhen("2026-12-11T07:00:00Z", now)).toBe("5 h ago");
  });
});
