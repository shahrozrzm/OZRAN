import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("every part loaded with next/dynamic says what happens when its file cannot be downloaded", () => {
  const calls = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).flatMap((f) =>
    readFileSync(`src/${f}`, "utf8").split("\n").filter((l) => /\bdynamic\(/.test(l)).map((l) => `${f}: ${l}`));
  expect(calls.length).toBeGreaterThan(5);
  expect(calls.filter((l) => !/\.catch\((noDecoration|partMissing)\)/.test(l))).toEqual([]);
});
