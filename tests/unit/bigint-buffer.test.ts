/**
 * bigint-buffer is replaced by vendor/bigint-buffer (overrides in package.json) to drop the native addon behind
 * GHSA-3gc7-fjrx-p6mg. The replacement must behave exactly like the original package: these 400 cases were recorded
 * from bigint-buffer@1.1.5's own code before the switch (tests/fixtures/bigint-buffer-1.1.5.json).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
type Case = { n: string; width: number; le: string; be: string; bytes: string; bigLE: string; bigBE: string };
const cases = JSON.parse(readFileSync("tests/fixtures/bigint-buffer-1.1.5.json", "utf8")) as Case[];

describe("bigint-buffer replacement", () => {
  const lib = require("bigint-buffer") as typeof import("bigint-buffer");

  it("is the vendored copy, with no native addon", () => {
    expect(require.resolve("bigint-buffer")).toMatch(/vendor[\\/]bigint-buffer[\\/]index\.js$/);
    expect((require("bigint-buffer/package.json") as { version: string }).version).toBe("1.1.5-ozran.1");
  });

  it("matches the original package on 400 recorded cases", () => {
    expect(cases).toHaveLength(400);
    for (const c of cases) {
      const n = BigInt(c.n);
      expect(lib.toBufferLE(n, c.width).toString("hex")).toBe(c.le);
      expect(lib.toBufferBE(n, c.width).toString("hex")).toBe(c.be);
      const bytes = Buffer.from(c.bytes, "hex");
      expect(lib.toBigIntLE(bytes).toString()).toBe(c.bigLE);
      expect(lib.toBigIntBE(bytes).toString()).toBe(c.bigBE);
    }
  });

  it("handles the inputs behind the advisory without reading out of bounds", () => {
    expect(lib.toBigIntLE(Buffer.alloc(0))).toBe(0n);
    expect(lib.toBigIntBE(Buffer.alloc(0))).toBe(0n);
    expect(lib.toBufferLE(1n, 0).length).toBe(0);
  });

  it("round-trips u64 values through @solana/buffer-layout-utils, as spl-token uses it", () => {
    const { u64 } = require("@solana/buffer-layout-utils") as { u64: () => { encode(v: bigint, b: Buffer, o: number): number; decode(b: Buffer, o: number): bigint } };
    const layout = u64();
    for (const v of [0n, 1n, 255n, 2n ** 32n, 123_456_789_012_345_678n, 2n ** 64n - 1n]) {
      const b = Buffer.alloc(8);
      layout.encode(v, b, 0);
      expect(layout.decode(b, 0)).toBe(v);
    }
  });
});
