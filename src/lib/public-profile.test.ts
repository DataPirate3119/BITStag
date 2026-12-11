import { describe, expect, it } from "vitest";
import { formatBirthday } from "./public-profile";

describe("formatBirthday", () => {
  it("never shows the year", () => {
    expect(formatBirthday("2006-03-09")).toBe("9 March");
    expect(formatBirthday({ day: 31, month: 12 })).toBe("31 December");
    expect(formatBirthday(null)).toBeNull();
  });
});
