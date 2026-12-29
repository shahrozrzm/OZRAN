import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import { pageMetadata } from "@/lib/page-meta";
import { locales } from "@/i18n/routing";

const GROUPS = ["(site)", "(tokens)"].map((g) => join(process.cwd(), "src/app/[locale]", g));
const pages = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? pages(p) : n === "page.tsx" ? [p] : []; });

describe("public page metadata", () => {
  it("points canonical and language links at the page itself", () => {
    const m = pageMetadata({ locale: "fa", path: "/ozran", shareTitle: "x", image: "/og/ozran-token.png" });
    expect(m.alternates).toMatchObject({ canonical: "/fa/ozran", languages: { en: "/ozran", fa: "/fa/ozran", "x-default": "/ozran" } });
    expect(pageMetadata({ locale: "en", path: "", shareTitle: "x" }).alternates?.canonical).toBe("/");
    expect(Object.keys(m.alternates!.languages!)).toHaveLength(locales.length + 1);
  });

  it("is used by every public page, and every public page is in the sitemap", () => {
    const listed = sitemap().map((e) => new URL(e.url).pathname);
    for (const dir of GROUPS) for (const f of pages(dir)) {
      expect(readFileSync(f, "utf8"), f).toContain("pageMetadata(");
      const path = f.slice(dir.length).replace(/\/page\.tsx$/, "") || "/";
      if (!path.includes("[")) expect(listed, path).toContain(path);
    }
  });

  it("ships the sharing pictures", () => {
    for (const f of ["ozran.png", "ozran-token.png"]) expect(existsSync(join(process.cwd(), "public/og", f))).toBe(true);
  });
});
