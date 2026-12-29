/** Refusals of the money paths come in the reader's language, and the list cannot drift from the server (BUG-129). */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { REFUSALS, refusalKey } from "@/lib/client/refusals";
import en from "@/messages/en.json";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []));

it("every listed sentence is one the server says", () => {
  const server = [...files("src/app/api"), ...files("src/lib/server")].map((f) => readFileSync(f, "utf8")).join("\n");
  expect(Object.keys(REFUSALS).filter((m) => !server.includes(`("${m}"`))).toEqual([]);
});

it("every key has its text, and no text is left over", () => {
  expect([...new Set([...Object.values(REFUSALS), "orderNotSent"])].sort()).toEqual(Object.keys(en.errors.api.refusals).sort());
});

it("anything else is left as it is", () => {
  expect(refusalKey("constructor")).toBeNull();
  expect(refusalKey("Input and output must differ")).toBeNull();
});
