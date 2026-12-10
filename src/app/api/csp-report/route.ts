import { NextResponse, type NextRequest } from "next/server";
import { clientIp, fail, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { recordError } from "@/lib/server/errors";
import { cspReportToError } from "@/lib/server/csp-report";

const MAX_BYTES = 16 * 1024;

/**
 * Browser CSP violation reports (docs/CSP_PLAN.md, option A: Trusted Types in Report-Only mode).
 * Browsers send these without cookies and often without a usable Origin header, so this route skips the CSRF origin
 * check on purpose: it reads no session, changes nothing but the error log, is rate-limited and size-capped, and
 * stores only the directive, the sink name, the script path and the page path (no query strings, no samples).
 */
export async function POST(req: NextRequest) {
  try {
    await enforceRateLimit(`csp:${clientIp(req)}`, 20, 60_000);
    const len = Number(req.headers.get("content-length") ?? "0");
    if (len > MAX_BYTES) throw Errors.badRequest("Report too large");
    const text = await req.text();
    if (text.length > MAX_BYTES) throw Errors.badRequest("Report too large");
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw Errors.badRequest("Body must be valid JSON"); }
    const items = cspReportToError(body).slice(0, 5);
    for (const it of items) await recordError({ source: "csp", message: it.message, path: it.path });
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return fail(err, "/api/csp-report");
  }
}
