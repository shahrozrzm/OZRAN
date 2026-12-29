import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { cspReportToError, isOwnChunkReport } from "@/lib/server/csp-report";

const recorded = vi.hoisted(() => [] as { source: string; message: string; path?: string | null }[]);
vi.mock("@/lib/server/errors", () => ({ recordError: vi.fn(async (e: { source: string; message: string; path?: string | null }) => { recorded.push(e); }) }));
vi.mock("@/lib/server/rate-limit", async (orig) => orig());

const SITE = "https://ozran.example";
const tt = {
  type: "csp-violation", url: `${SITE}/fa/app/trade?wallet=Er6D2qSJnEwhyB93H8643j3Qd1Ayu3id8sQZcGyA4n4o`,
  body: {
    documentURL: `${SITE}/fa/app/trade?wallet=Er6D2qSJnEwhyB93H8643j3Qd1Ayu3id8sQZcGyA4n4o#x`, effectiveDirective: "require-trusted-types-for",
    blockedURL: "trusted-types-sink", sample: "Element innerHTML|<img src=x onerror=alert(document.cookie)> user@mail.com",
    sourceFile: `${SITE}/_next/static/chunks/abc123.js?v=9`, lineNumber: 42, disposition: "report",
  },
};

describe("CSP report parsing", () => {
  it("drops only Next.js's own chunk loads (same origin, /_next/static/, script src)", () => {
    const chunk = (sample: string, extra: object = {}) => ({ documentURL: `${SITE}/fa/app/trade`, effectiveDirective: "require-trusted-types-for", sample, ...extra });
    expect(isOwnChunkReport(chunk(`HTMLScriptElement src|${SITE}/_next/static/chunks/0a1b.js`))).toBe(true);
    expect(isOwnChunkReport(chunk("HTMLScriptElement src|/_next/static/chunks/0a1b.js"))).toBe(true);
    expect(isOwnChunkReport(chunk("HTMLScriptElement src|https://evil.example/_next/static/chunks/x.js"))).toBe(false);
    expect(isOwnChunkReport(chunk(`HTMLScriptElement src|${SITE}/api/x.js`))).toBe(false);
    expect(isOwnChunkReport(chunk(`HTMLScriptElement src|${SITE}/_next/static/x.js?cb=1`))).toBe(false);
    expect(isOwnChunkReport(chunk(`Element innerHTML|${SITE}/_next/static/chunks/0a1b.js`))).toBe(false);
    expect(isOwnChunkReport(chunk(`HTMLScriptElement src|${SITE}/_next/static/x.js`, { effectiveDirective: "script-src-elem" }))).toBe(false);
    expect(isOwnChunkReport(chunk("HTMLScriptElement src|/_next/static/x.js", { documentURL: "" }))).toBe(false);
    expect(isOwnChunkReport(chunk("ServiceWorkerContainer register|/sw.js"))).toBe(true);
    expect(isOwnChunkReport(chunk("ServiceWorkerContainer register|/other.js"))).toBe(false);
    expect(isOwnChunkReport(chunk("ServiceWorkerContainer register|https://evil.example/sw.js"))).toBe(false);
    expect(isOwnChunkReport(chunk("HTMLScriptElement src|/sw.js"))).toBe(false);
    const own = { type: "csp-violation", body: chunk(`HTMLScriptElement src|${SITE}/_next/static/chunks/0a1b.js`) };
    expect(cspReportToError([own, tt])).toHaveLength(1);
  });

  it("keeps directive, sink name, script path and page path only (Reporting API format)", () => {
    const [e] = cspReportToError([tt, { type: "deprecation", body: {} }]);
    expect(e.message).toBe("CSP report-only: require-trusted-types-for trusted-types-sink at Element innerHTML (/_next/static/chunks/abc123.js:42)");
    expect(e.path).toBe("/fa/app/trade");
    const all = JSON.stringify(e);
    for (const leak of ["onerror", "cookie", "mail.com", "Er6D", "v=9", "#x"]) expect(all).not.toContain(leak);
  });

  it("reads the legacy report-uri format", () => {
    const [e] = cspReportToError({ "csp-report": { "document-uri": `${SITE}/en/app`, "violated-directive": "script-src-elem", "blocked-uri": "https://evil.example/x.js?a=1", "script-sample": "" } });
    expect(e).toEqual({ message: "CSP report-only: script-src-elem /x.js", path: "/en/app" });
  });

  it("ignores junk and drops a sink name that is not a plain identifier", () => {
    expect(cspReportToError(null)).toEqual([]);
    expect(cspReportToError({ hello: 1 })).toEqual([]);
    const [e] = cspReportToError([{ type: "csp-violation", body: { effectiveDirective: "require-trusted-types-for", sample: "<script>|x" } }]);
    expect(e.message).toBe("CSP report-only: require-trusted-types-for");
  });
});

describe("POST /api/csp-report", async () => {
  const { POST } = await import("@/app/api/csp-report/route");
  const { __resetRateLimits } = await import("@/lib/server/rate-limit");
  beforeEach(() => { recorded.length = 0; __resetRateLimits(); });
  const post = (body: string, headers: Record<string, string> = {}) =>
    POST(new NextRequest(`${SITE}/api/csp-report`, { method: "POST", body, headers: { "content-type": "application/reports+json", "x-forwarded-for": "9.9.9.9", ...headers } }));

  it("stores a report as a csp error and answers 204, with no Origin header (as browsers send it)", async () => {
    const res = await post(JSON.stringify([tt]));
    expect(res.status).toBe(204);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ source: "csp", path: "/fa/app/trade" });
  });

  it("refuses oversized and non-JSON bodies, and stores at most 5 reports per request", async () => {
    expect((await post("x".repeat(65 * 1024))).status).toBe(400);
    expect((await post("not json")).status).toBe(400);
    expect((await post(JSON.stringify(Array(9).fill(tt)))).status).toBe(204);
    expect(recorded).toHaveLength(5);
  });

  it("takes the reports of a busy minute in one request", async () => {
    const own = { ...tt, body: { ...tt.body, sample: `HTMLScriptElement src|${SITE}/_next/static/chunks/0a1b.js`, originalPolicy: "p".repeat(300) } };
    const body = JSON.stringify([...Array(40).fill(own), tt]);
    expect(body.length).toBeGreaterThan(16 * 1024);
    expect((await post(body)).status).toBe(204);
    expect(recorded).toHaveLength(1);
  });

  it("is rate limited per IP", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await post(JSON.stringify([tt]))).status);
    expect(codes.slice(0, 20).every((c) => c === 204)).toBe(true);
    expect(codes.slice(20)).toEqual([429, 429]);
  });
});
