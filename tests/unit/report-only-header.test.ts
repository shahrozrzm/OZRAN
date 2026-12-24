import { describe, expect, it } from "vitest";
import { REPORT_ONLY_FOR, REPORT_ONLY_HEADERS, securityHeaders } from "@/lib/security-headers";

// Next.js matches a `has` value against the whole header.
const gets = (ua: string) => new RegExp(`^${REPORT_ONLY_FOR[0].value}$`).test(ua);

describe("report-only policy", () => {
  it("goes to Chromium browsers, which send their reports together", () => {
    expect(gets("Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36")).toBe(true);
    expect(gets("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0")).toBe(true);
  });
  it("does not go to Safari, or to Chrome on an iPhone (the same engine), or to Firefox", () => {
    expect(gets("Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1")).toBe(false);
    expect(gets("Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1")).toBe(false);
    expect(gets("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0")).toBe(false);
  });
  it("the enforced policy still goes to everyone", () => {
    const keys = securityHeaders(true).map((h) => h.key);
    expect(keys).toContain("Content-Security-Policy");
    expect(keys).toContain("Strict-Transport-Security");
    for (const h of REPORT_ONLY_HEADERS) expect(keys).not.toContain(h.key);
  });
});
