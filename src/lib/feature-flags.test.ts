import { describe, expect, it } from "vitest";
import { toFlagMap } from "./feature-flags";

describe("toFlagMap", () => {
  it("defaults every flag to off and ignores unknown keys", () => {
    const map = toFlagMap([
      { key: "boards", enabled: true },
      { key: "something_else", enabled: true },
    ]);
    expect(map.boards).toBe(true);
    expect(map.wanted).toBe(false);
    expect("something_else" in map).toBe(false);
  });
});
