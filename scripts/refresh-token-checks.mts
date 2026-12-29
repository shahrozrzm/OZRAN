/**
 * Scans the listed tokens (src/lib/token-pages.ts) and writes src/data/token-checks.json, from which their public pages
 * are built. Run by every deployment before the build, and by hand with
 *   NODE_OPTIONS=--conditions=react-server npx tsx scripts/refresh-token-checks.mts
 * Reads public chain and market data only. A token that cannot be read keeps its last check, with that check's own date.
 */
import { writeFileSync } from "node:fs";
import { LISTED_MINTS, better, tokenCheck, type TokenCheck } from "../src/lib/token-pages";
import { scanToken } from "../src/lib/solana/scan-token";

const KEEP = new Set(["mintAuthority", "freezeAuthority", "metadata", "metadataMutable", "concentration", "singleHolder", "liquidity"]);
const DEADLINE = Date.now() + 4 * 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const done = new Map<string, TokenCheck>();
let fresh = 0;

async function one(mint: string) {
  const prev = tokenCheck(mint);
  if (prev) done.set(mint, prev);
  for (let i = 0; i < 2 && Date.now() < DEADLINE; i++) {
    if (i) await sleep(2_000);
    try {
      const s = await scanToken(mint, "mainnet");
      const next: TokenCheck = {
        mint, name: (s.metadata?.name || s.market?.name || "").trim().slice(0, 60), symbol: (s.metadata?.symbol || s.market?.symbol || "").trim().slice(0, 20),
        program: s.program, decimals: s.decimals, supply: s.supply,
        indicators: s.indicators.filter((x) => KEEP.has(x.key) || x.key.startsWith("ext_")).map(({ key, level, value }) => ({ key, level, ...(typeof value === "number" ? { value } : {}) })),
        checkedAt: s.scannedAt,
      };
      if (better(next, done.get(mint))) { if (!done.has(mint) || done.get(mint) === prev) fresh++; done.set(mint, next); }
      if (!next.indicators.some((x) => x.level === "unknown")) return;
    } catch (e) { if (i) console.log(`  ${mint}: ${(e as Error).message.slice(0, 120)}`); }
  }
}

const queue = [...LISTED_MINTS];
await Promise.all(Array.from({ length: 3 }, async () => { for (let m = queue.shift(); m; m = queue.shift()) { await one(m); await sleep(300); } }));
const out = LISTED_MINTS.flatMap((m) => done.get(m) ?? []);
writeFileSync(new URL("../src/data/token-checks.json", import.meta.url), `[\n${out.map((c) => `  ${JSON.stringify(c)}`).join(",\n")}\n]\n`);
console.log(`token checks: ${fresh} of ${LISTED_MINTS.length} read now, ${out.length} in the file, ${out.filter((c) => c.indicators.some((i) => i.level === "unknown")).length} with something unread`);
