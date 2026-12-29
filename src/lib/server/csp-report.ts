import { scrubPath } from "@/lib/errors/scrub";

type Out = { message: string; path: string | null };
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");

/** Only the pathname of a URL (never host-specific query strings or fragments); non-URLs pass through as short tokens. */
function urlPath(v: string): string {
  if (!v) return "";
  try { return scrubPath(new URL(v).pathname); } catch { return /^[a-z-]{1,40}$/i.test(v) ? v : "other"; }
}

/**
 * Next.js loads its own code chunks by assigning `script.src`, and without a Trusted Types policy every page reports
 * that (report-only). So does the registration of the site's own service worker, /sw.js. Those reports say nothing. They are dropped here instead of
 * being approved by a browser-side default policy, because that policy broke client-side navigation in Firefox
 * (docs/CSP_PLAN.md). Any other script URL, and every HTML or script sink, is still recorded.
 */
export function isOwnChunkReport(r: Record<string, unknown>): boolean {
  const directive = str(r.effectiveDirective || r["effective-directive"] || r["violated-directive"], 60).split(" ")[0];
  if (directive !== "require-trusted-types-for") return false;
  const sample = str(r.sample ?? r["script-sample"], 500);
  const bar = sample.indexOf("|");
  const sink = bar < 0 ? "" : sample.slice(0, bar).trim();
  if (sink !== "HTMLScriptElement src" && sink !== "ServiceWorkerContainer register") return false;
  const doc = str(r.documentURL ?? r["document-uri"], 500);
  try {
    const base = new URL(doc);
    const u = new URL(sample.slice(bar + 1).trim(), base);
    const own = sink === "HTMLScriptElement src" ? u.pathname.startsWith("/_next/static/") : u.pathname === "/sw.js";
    return u.origin === base.origin && own && !u.search && !u.hash;
  } catch { return false; }
}

/**
 * Turns a CSP report into error-log entries. Accepts the legacy `report-uri` body ({"csp-report": {...}}) and the
 * Reporting API body ([{type: "csp-violation", body: {...}}]). The script sample is never stored: for Trusted Types
 * only the sink name before "|" is kept (e.g. "Element innerHTML"), because the rest can contain page content.
 */
export function cspReportToError(body: unknown): Out[] {
  const raw: Record<string, unknown>[] = Array.isArray(body)
    ? body.filter((r) => rec(r).type === "csp-violation").map((r) => rec(rec(r).body))
    : rec(body)["csp-report"] ? [rec(rec(body)["csp-report"])] : [];
  return raw.filter((r) => !isOwnChunkReport(r)).map((r) => {
    const directive = str(r.effectiveDirective || r["effective-directive"] || r["violated-directive"], 60).split(" ")[0] || "unknown";
    const blocked = urlPath(str(r.blockedURL ?? r["blocked-uri"], 500));
    const sample = str(r.sample ?? r["script-sample"], 200);
    const sink = sample.includes("|") ? sample.split("|")[0].trim() : "";
    const safeSink = /^[A-Za-z][\w .]{0,60}$/.test(sink) ? sink : "";
    const source = urlPath(str(r.sourceFile ?? r["source-file"], 500));
    const line = Number(r.lineNumber ?? r["line-number"]);
    const where = source ? ` (${source}${Number.isInteger(line) && line > 0 ? `:${line}` : ""})` : "";
    const disposition = str(r.disposition, 20) === "enforce" ? "blocked" : "report-only";
    const message = `CSP ${disposition}: ${directive}${blocked ? ` ${blocked}` : ""}${safeSink ? ` at ${safeSink}` : ""}${where}`;
    const doc = str(r.documentURL ?? r["document-uri"], 500);
    return { message, path: doc ? urlPath(doc) || null : null };
  });
}
