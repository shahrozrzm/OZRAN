import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { clientIp, fail, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { db, onCloudflare } from "@/lib/server/db";
import { hookAddresses } from "@/lib/copy-trade/hook";
import { automationNetworks, executorKeypair } from "@/lib/swig/config";
import { runCopyAutomation } from "@/lib/swig/executor";
import type { NetworkId } from "@/lib/env";

const MAX_BYTES = 1024 * 1024;
const MIN_SECRET = 32;

/**
 * Helius webhook for automated copy trading (stage A2): a followed wallet just made a transaction, so run the executor
 * for that wallet now instead of waiting for the next one-minute cron. The cron stays as the fallback.
 *
 * - Off unless HELIUS_WEBHOOK_SECRET (at least 32 characters) is set; Helius sends it in the Authorization header.
 * - No session and no Origin check (a server calls it); rate-limited, size-capped, constant-time secret comparison.
 * - The body is never trusted: only the wallet addresses it mentions are used, to pick which followed leaders to read.
 *   Their transactions are re-read from RPC and every executor check, screen, limit and replay guard applies unchanged.
 * - Network comes from the URL (?network=devnet), one webhook per network, and must be one the executor runs on.
 */
export async function POST(req: NextRequest) {
  try {
    const secret = process.env.HELIUS_WEBHOOK_SECRET ?? "";
    if (secret.length < MIN_SECRET) throw Errors.notFound("Webhook");
    await enforceRateLimit(`copy-hook:${clientIp(req)}`, 120, 60_000);
    const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const h = (v: string) => createHash("sha256").update(v).digest();
    if (!timingSafeEqual(h(given), h(secret))) throw Errors.unauthorized();

    const network = req.nextUrl.searchParams.get("network") as NetworkId | null;
    if (network !== "devnet" && network !== "mainnet") throw Errors.badRequest("Add ?network=devnet or ?network=mainnet to the webhook URL");
    // Answer 200 when automation is off, so Helius does not keep retrying a delivery that has nothing to do.
    if (!executorKeypair() || !automationNetworks().includes(network)) return NextResponse.json({ ok: true, data: { off: true } });

    const len = Number(req.headers.get("content-length") ?? "0");
    if (len > MAX_BYTES) throw Errors.badRequest("Payload too large");
    const text = await readCapped(req, MAX_BYTES);
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw Errors.badRequest("Body must be valid JSON"); }

    const addresses = hookAddresses(body);
    const leaders = addresses.length === 0 ? [] : (await db.copyFollow.findMany({
      where: { network, enabled: true, address: { in: addresses } }, select: { address: true }, distinct: ["address"],
    })).map((f) => f.address);
    if (leaders.length === 0) return NextResponse.json({ ok: true, data: { matched: 0 } });

    const run = runCopyAutomation(Date.now(), { network, leaders });
    if (onCloudflare) {
      // Reply at once; the run continues in the background (Helius only needs to know the delivery arrived).
      getCloudflareContext().ctx.waitUntil(run.catch((e: Error) => console.error("[copy-hook] run failed", e.message)));
      return NextResponse.json({ ok: true, data: { matched: leaders.length, queued: true } }, { status: 202 });
    }
    return NextResponse.json({ ok: true, data: { matched: leaders.length, result: await run } });
  } catch (err) {
    return fail(err, "/api/copy-trade/hook");
  }
}

/** Reads the body, counting bytes as they arrive, and stops at `max` (a chunked request has no Content-Length). */
async function readCapped(req: Request, max: number): Promise<string> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); throw Errors.badRequest("Payload too large"); }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return new TextDecoder().decode(all);
}
