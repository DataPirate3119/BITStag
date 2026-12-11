import { describe, expect, it } from "vitest";
import {
  announcementPathOk,
  boardMonogram,
  eventIcs,
  formatEventTime,
  formatWhen,
  isoToIstLocal,
  istLocalToIso,
  linkDomain,
  pinnedUrlOk,
  roleLabel,
} from "./boards";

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

describe("event helpers", () => {
  it("reads datetime-local as campus time and back", () => {
    expect(istLocalToIso("2026-12-20T18:00")).toBe("2026-12-20T12:30:00.000Z");
    expect(isoToIstLocal("2026-12-20T12:30:00.000Z")).toBe("2026-12-20T18:00");
    expect(istLocalToIso("tomorrow")).toBeNull();
  });
  it("formats times in campus time", () => {
    expect(formatEventTime("2026-12-20T12:30:00Z", "2026-12-20T14:30:00Z")).toBe("Sun, 20 Dec, 6:00 pm to 8:00 pm");
  });
  it("checks pinned links like the database does", () => {
    expect(pinnedUrlOk("https://forms.gle/abc")).toBe(true);
    expect(pinnedUrlOk("http://forms.gle/abc")).toBe(false);
    expect(pinnedUrlOk("javascript:alert(1)")).toBe(false);
    expect(pinnedUrlOk("https://localhost/x")).toBe(false);
    expect(linkDomain("https://www.example.com/a")).toBe("example.com");
  });
  it("escapes calendar text", () => {
    const ics = eventIcs(
      { id: "e1", title: "Jam, night; live", description: "Bring\nfriends", starts_at: "2026-12-20T12:30:00Z", ends_at: "2026-12-20T14:30:00Z", place: "SAC", cancelled: false },
      "Music Club",
      "https://bits-tag.vercel.app/events/e1",
      new Date("2026-12-11T00:00:00Z"),
    );
    expect(ics).toContain("SUMMARY:Jam\\, night\; live\r\n");
    expect(ics).toContain("DTSTART:20261220T123000Z");
    expect(ics).toContain("DESCRIPTION:Music Club\\n\\nBring\\nfriends");
  });
});
