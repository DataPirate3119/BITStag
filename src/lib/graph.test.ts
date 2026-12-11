import { describe, expect, it } from "vitest";
import { displayName, sharedLabel } from "./graph";

describe("graph helpers", () => {
  it("labels shared attributes by kind", () => {
    expect(sharedLabel({ kind: "hostel", label: "Budh" })).toBe("Bhawan: Budh");
    expect(sharedLabel({ kind: "open_to", label: "casual chat" })).toBe("Open to: casual chat");
  });
  it("names people safely", () => {
    expect(displayName({ name: "Asha", is_me: true })).toBe("You");
    expect(displayName({ name: null })).toBe("Name hidden");
  });
});
