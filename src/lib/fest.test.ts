import { describe, expect, it } from "vitest";
import { contrast, festColourProblem, festCss } from "./fest";

describe("fest colours", () => {
  it("measures contrast like WCAG", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrast("#b8461f", "#ffffff")).toBeGreaterThan(4.5);
  });

  it("accepts the brand colours and refuses light or malformed ones", () => {
    expect(festColourProblem("Main colour", "#b8461f")).toBeNull();
    expect(festColourProblem("Accent", "#0f6767")).toBeNull();
    expect(festColourProblem("Main colour", "#ffd166")).toMatch(/too light/);
    expect(festColourProblem("Main colour", "red")).toMatch(/like #/);
    expect(festColourProblem("Main colour", null)).toBeNull();
  });

  it("only writes CSS for safe hex values", () => {
    expect(festCss("#123456", null)).toContain("--color-primary: #123456;");
    expect(festCss("red;}body{display:none", "#12345")).toBe("");
  });
});
