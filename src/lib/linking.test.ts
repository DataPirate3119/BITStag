import { describe, expect, it } from "vitest";
import { cleanCode, codeFromHash, parseScannedQr, personQrPath, wingQrPath } from "./linking";

const ID = "3f2b8c1e-6a4d-4e2f-9b1a-0c7d5e8f9a12";

describe("QR links", () => {
  it("puts the code in the fragment, not the query", () => {
    expect(personQrPath(ID, "123456")).toBe(`/link/${ID}#c=123456`);
    expect(wingQrPath(ID, "654321")).toBe(`/wing/join/${ID}#c=654321`);
  });

  it("accepts our own link shapes from any host and keeps only the path", () => {
    expect(parseScannedQr(`https://bits-tag.vercel.app/link/${ID}#c=123456`)).toEqual({ path: `/link/${ID}#c=123456` });
    expect(parseScannedQr(`http://localhost:3000/wing/join/${ID.toUpperCase()}#c=000111`)).toEqual({
      path: `/wing/join/${ID}#c=000111`,
    });
  });

  it("rejects anything else", () => {
    expect(parseScannedQr("hello")).toBeNull();
    expect(parseScannedQr(`javascript:alert(1)//link/${ID}#c=123456`)).toBeNull();
    expect(parseScannedQr(`https://x.test/link/${ID}`)).toBeNull();
    expect(parseScannedQr(`https://x.test/link/${ID}#c=12345`)).toBeNull();
    expect(parseScannedQr(`https://x.test/profile/${ID}#c=123456`)).toBeNull();
    expect(parseScannedQr(`https://x.test/link/not-a-uuid-at-all-not-a-uuid-at-all#c=123456`)).toBeNull();
  });

  it("reads and cleans codes", () => {
    expect(codeFromHash("#c=123456")).toBe("123456");
    expect(codeFromHash("#c=12a456")).toBe("");
    expect(cleanCode(" 12 34-56 7")).toBe("123456");
  });
});
