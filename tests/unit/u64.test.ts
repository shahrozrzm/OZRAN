/**
 * Regression (reported on devnet, 2026-12-10): "Create pool" failed in the browser with
 * "e.readBigUInt64LE is not a function". The Buffer polyfill Next.js ships to browsers (buffer v5) has no BigInt
 * methods; Node's Buffer does, so server-side tests never saw it. These tests decode on-chain layouts with that very
 * polyfill installed as the global Buffer, and compare with Node.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { readI64LE, readU64LE, writeI64LE, writeU64LE } from "@/lib/solana/u64";
import { decodeConfig as decodeCpmmConfig, decodePool } from "@/lib/solana/cpmm";
import { decodePosition, decodeVault } from "@/lib/vault/program";

const BrowserBuffer = (createRequire(import.meta.url)("next/dist/compiled/buffer") as { Buffer: typeof Buffer }).Buffer;
const NodeBuffer = globalThis.Buffer;
const asBrowser = <T>(fn: () => T): T => { globalThis.Buffer = BrowserBuffer; try { return fn(); } finally { globalThis.Buffer = NodeBuffer; } };
afterEach(() => { globalThis.Buffer = NodeBuffer; });

const random = (n: number, seed: number) => { const b = new Uint8Array(n); let x = seed; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; } return b; };
const json = (v: unknown) => JSON.stringify(v, (_k, x) => typeof x === "bigint" ? `${x}n` : x && typeof x === "object" && "toBase58" in x ? (x as { toBase58(): string }).toBase58() : x);

describe("u64 helpers", () => {
  it("the browser Buffer really lacks the BigInt methods (why this exists)", () => {
    expect(typeof (BrowserBuffer.alloc(8) as unknown as { readBigUInt64LE?: unknown }).readBigUInt64LE).toBe("undefined");
  });

  it("match Node's Buffer at every offset, signed and unsigned, including extremes", () => {
    const b = random(64, 7);
    for (let o = 0; o <= 56; o++) {
      expect(readU64LE(b, o)).toBe(NodeBuffer.from(b).readBigUInt64LE(o));
      expect(readI64LE(b, o)).toBe(NodeBuffer.from(b).readBigInt64LE(o));
    }
    for (const v of [0n, 1n, 2n ** 63n, 2n ** 64n - 1n]) { const w = new Uint8Array(8); writeU64LE(w, v); expect(NodeBuffer.from(w).readBigUInt64LE(0)).toBe(v); }
    for (const v of [-(2n ** 63n), -1n, 0n, 2n ** 63n - 1n]) { const w = new Uint8Array(8); writeI64LE(w, v); expect(NodeBuffer.from(w).readBigInt64LE(0)).toBe(v); }
    expect(() => writeU64LE(new Uint8Array(8), -1n)).toThrow(RangeError);
    expect(() => writeU64LE(new Uint8Array(8), 2n ** 64n)).toThrow(RangeError);
  });

  it("respect the byte offset of a subarray view", () => {
    const b = random(32, 3);
    expect(readU64LE(b.subarray(5), 2)).toBe(NodeBuffer.from(b).readBigUInt64LE(7));
  });
});

describe("on-chain decoders with the browser Buffer", () => {
  const addr = Keypair.generate().publicKey;
  it("Raydium CPMM config and pool decode the same as in Node", () => {
    const cfg = random(236, 11);
    expect(json(asBrowser(() => decodeCpmmConfig(addr, cfg)))).toBe(json(decodeCpmmConfig(addr, cfg)));
    const pool = random(637, 13);
    expect(json(asBrowser(() => decodePool(addr, pool)))).toBe(json(decodePool(addr, pool)));
  });
  it("trading vault and position accounts decode the same as in Node", () => {
    const disc = (name: string) => createHash("sha256").update(`account:${name}`).digest().subarray(0, 8);
    const account = (name: string, n: number, seed: number) => { const b = random(n, seed); b.set(disc(name)); return b; };
    for (let seed = 1; seed <= 20; seed++) {
      const raw = account("Vault", 600, seed);
      expect(json(asBrowser(() => decodeVault(raw)))).toBe(json(decodeVault(raw)));
      const pos = account("Position", 200, seed + 100);
      expect(json(asBrowser(() => decodePosition(pos)))).toBe(json(decodePosition(pos)));
    }
  });
});

describe("guard", () => {
  it("no source file uses Buffer's BigInt methods (they do not exist in the browser)", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = path.join(dir, f);
        if (statSync(p).isDirectory()) { if (f !== "generated") walk(p); continue; }
        if (!/\.(ts|tsx)$/.test(f) || p.endsWith(path.join("solana", "u64.ts"))) continue;
        readFileSync(p, "utf8").split("\n").forEach((line, i) => { if (/\.(read|write)Big(U)?Int64(LE|BE)\(/.test(line)) hits.push(`${p}:${i + 1}`); });
      }
    };
    walk("src");
    expect(hits).toEqual([]);
  });
});
