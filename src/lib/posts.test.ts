import { describe, expect, it } from "vitest";
import { postPathOk } from "./posts";

describe("postPathOk", () => {
  const me = "11111111-1111-4111-8111-111111111111";
  it("accepts only a webp in the author's own folder", () => {
    expect(postPathOk(me, `${me}/2b0c6a1e-0f6e-4a8e-9f1b-3c2d1e0f9a8b.webp`)).toBe(true);
    expect(postPathOk(me, `22222222-2222-4222-8222-222222222222/x.webp`)).toBe(false);
    expect(postPathOk(me, `${me}/../x.webp`)).toBe(false);
    expect(postPathOk(me, `${me}/x.png`)).toBe(false);
  });
});
