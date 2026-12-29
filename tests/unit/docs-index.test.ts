import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

const files = ["docs", "docs/infrastructure"].flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".md")).map((f) => join(d, f)));

describe("documentation", () => {
  it("docs/README.md lists every page", () => {
    const index = readFileSync("docs/README.md", "utf8");
    expect(readdirSync("docs").filter((f) => f.endsWith(".md") && f !== "README.md" && !index.includes(`(${f})`))).toEqual([]);
  });
  it("links between pages and to files in the repository lead somewhere", () => {
    const broken = ["README.md", ...files].flatMap((f) => [...readFileSync(f, "utf8").matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)].map((m) => m[1])
      .filter((to) => !/^[a-z]+:/i.test(to) && !existsSync(join(dirname(f), decodeURI(to)))).map((to) => `${f} → ${to}`));
    expect(broken).toEqual([]);
  });
});
