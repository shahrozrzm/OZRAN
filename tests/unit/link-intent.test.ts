import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { waitsForIntent } from "@/i18n/link-intent";

/** Every page under /app, read from the folders, with "some-id" in place of a parameter. */
function pages(dir = "src/app/[locale]/app", path = "/app", record = false): { path: string; record: boolean }[] {
  const here = existsSync(`${dir}/page.tsx`) ? [{ path, record }] : [];
  return here.concat(readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => {
    const param = d.name.startsWith("[");
    return pages(`${dir}/${d.name}`, `${path}/${param ? "some-id" : d.name}`, record || param);
  }));
}

describe("links that wait for interest", () => {
  const all = pages();
  it("covers every page of one record, and no other page, inside the app", () => {
    expect(all.filter((p) => p.record).length).toBeGreaterThan(7);
    expect(all.filter((p) => !p.record).length).toBeGreaterThan(25);
    for (const p of all) expect([p.path, waitsForIntent(p.path, "/app")]).toEqual([p.path, p.record]);
  });
  it("covers every link from a public page into the app and sign-in, and no public link", () => {
    for (const p of [...all.map((x) => x.path), "/auth", "/auth?next=/app"]) expect([p, waitsForIntent(p, "/about")]).toEqual([p, true]);
    for (const p of ["/", "/about", "/docs/fees", "/applications", "https://example.com/app", "#top"]) expect([p, waitsForIntent(p, "/")]).toEqual([p, false]);
  });
  it("ignores query and hash", () => {
    expect(waitsForIntent("/app/launchpad/new?x=1", "/app")).toBe(false);
    expect(waitsForIntent("/app/launchpad/curves/new?x=1", "/app")).toBe(false);
    expect(waitsForIntent("/app/market?q=/a", "/app")).toBe(false);
    expect(waitsForIntent("/app/market/abc?tab=1", "/app")).toBe(true);
  });
});
