/**
 * Guards against code that works in Node (where tests run) but fails on Cloudflare Workers (production).
 * BUG-001: fetch(..., { redirect: "error" }) throws "Invalid redirect value" on Workers.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

describe("Cloudflare Workers compatibility", () => {
  it('no fetch uses redirect: "error" (Workers reject it without a compatibility flag)', () => {
    const offenders = [...files("src"), "worker.ts"].filter((f) => /redirect\s*:\s*["']error["']/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
