import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DOC_SLUGS } from "@/lib/docs";

const root = "src/app/[locale]";
const routes = globSync("**/page.tsx", { cwd: root }).map((f) => f.split("/").slice(0, -1).filter((p) => !p.startsWith("(")));

/** A fixed address in the code that only a page for "any id" answers, or none at all. */
function wrong(path: string): boolean {
  const want = path.split("/").filter(Boolean);
  const hits = routes.filter((r) => r.length === want.length && !r[0]?.startsWith("[...") && r.every((p, i) => p === want[i] || p.startsWith("[")));
  const fits = (r: string[]) => r.every((p, i) => p === want[i] || want[i].includes("${") || (r[0] === "docs" ? (DOC_SLUGS as readonly string[]).includes(want[i]) : r[0] === "legal"));
  return !hits.some(fits);
}

describe("links inside the site", () => {
  it("go to pages that exist (BUG-157: \"New vault\" opened the page of a vault called \"new\")", () => {
    expect(routes.length).toBeGreaterThan(50);
    expect(wrong("/app/vaults/new")).toBe(true);
    expect(wrong("/app/vaults/${id}")).toBe(false);
    const bad: string[] = [];
    for (const f of globSync("src/{app,components,lib}/**/*.{ts,tsx}")) {
      for (const m of readFileSync(f, "utf8").matchAll(/(?:href=|href: |href=\{|push\(|replace\()["'`](\/(?!api\/)[^"'`?#]*)/g)) if (!m[1].includes(".") && wrong(m[1])) bad.push(`${f}: ${m[1]}`);
    }
    expect(bad).toEqual([]);
  });
});
