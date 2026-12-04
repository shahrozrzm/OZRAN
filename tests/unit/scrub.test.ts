import { describe, expect, it } from "vitest";
import { scrub, scrubPath } from "@/lib/errors/scrub";

describe("scrub", () => {
  it("removes wallet addresses, signatures, keys and emails", () => {
    const addr = "ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK";
    const out = scrub(`failed for ${addr} by a.b@example.com with Bearer abc.def and 0x${"0f".repeat(20)}`);
    expect(out).not.toContain(addr);
    expect(out).not.toContain("example.com");
    expect(out).not.toContain("abc.def");
    expect(out).toContain("[base58]");
    expect(out).toContain("[email]");
    expect(out).toContain("[hex]");
  });
  it("removes byte-array secret keys and URL query strings", () => {
    const bytes = `[${Array.from({ length: 64 }, (_, i) => i).join(",")}]`;
    expect(scrub(`key ${bytes}`)).toBe("key [bytes]");
    expect(scrub("GET https://x.io/a?token=secret#h failed")).toBe("GET https://x.io/a?[query] failed");
  });
  it("keeps ordinary messages and caps length", () => {
    expect(scrub("TypeError: x is undefined")).toBe("TypeError: x is undefined");
    expect(scrub("ab ".repeat(2000), 100)).toHaveLength(100);
  });
  it("strips query and ids from paths", () => {
    expect(scrubPath("/en/app/receipts/clx1234567890abcdefghijk?x=1")).toBe("/en/app/receipts/:id");
  });
});
