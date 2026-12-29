/**
 * The workflows hold deploy keys, so a changed tag of somebody else's action must not run with them: each action is
 * named by its commit. Every workflow also says what its GitHub token may do.
 */
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const DIR = ".github/workflows";
const files = readdirSync(DIR).filter((f) => f.endsWith(".yml"));

it.each(files)("%s names actions by commit and limits its token", (f) => {
  const text = readFileSync(`${DIR}/${f}`, "utf8");
  const loose = [...text.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]).filter((u) => !u.startsWith("./") && !/@[0-9a-f]{40}$/.test(u));
  expect(loose).toEqual([]);
  const permissions = text.match(/^permissions:\n((?: {2}\S.*\n)+)/m)?.[1];
  expect(permissions).toBeTruthy();
  expect(permissions).toContain("contents: read");
});
