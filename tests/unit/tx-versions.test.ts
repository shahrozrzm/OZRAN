/**
 * Solana has transactions of version 1, and a node refuses to show one to a caller that only names version 0. In a sample
 * of real Mainnet swaps more than half were version 1 (BUG-122), so every reader of transactions has to name it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "generated" ? [] : files(join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

it("every reader of transactions accepts version 1", () => {
  const readers = files("src").map((f) => ({ f, s: readFileSync(f, "utf8") })).filter((x) => /"getTransaction", \[/.test(x.s));
  expect(readers.length).toBeGreaterThan(8);
  const old = readers.filter(({ s }) => s.split(/"getTransaction", \[/).slice(1).some((c) => !/^[^\]]*maxSupportedTransactionVersion: 1\b/.test(c)));
  expect(old.map((x) => x.f)).toEqual([]);
});
