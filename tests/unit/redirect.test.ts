import { describe, expect, it } from "vitest";
import { sanitizeNext } from "@/lib/auth/redirect";

describe("sanitizeNext (open-redirect guard)", () => {
  it("keeps same-site paths", () => {
    expect(sanitizeNext("/app/trade?x=1#y")).toBe("/app/trade?x=1#y");
    expect(sanitizeNext("/fa/app")).toBe("/fa/app");
  });
  it("refuses anything that a URL parser could turn into another site", () => {
    for (const bad of ["//evil.com", "/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "/\\evil.com", "\\\\evil.com", "https://evil.com", "evil.com", "/%09/evil.com".replace("%09", "\t"), "/\u0000/evil.com", "javascript:alert(1)", "", null, undefined]) {
      expect(sanitizeNext(bad as string)).toBe("/app");
    }
  });
  it("every accepted value resolves to this site", () => {
    for (const p of ["/a", "/a//b", "/%2F%2Fevil.com", "/.//evil.com"]) {
      const out = sanitizeNext(p);
      expect(new URL(out, "https://app.example").origin).toBe("https://app.example");
    }
  });
});
