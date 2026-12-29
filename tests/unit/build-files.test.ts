/** BUG-041: build files are kept by the browser, and a missing one never runs the app. */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { missingBuildFile } from "@/lib/server/edge-fast";

describe("build files", () => {
  it("a missing one is a small 404 that no browser keeps", async () => {
    const r = missingBuildFile("/_next/static/chunks/old.js")!;
    expect(r.status).toBe(404);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await r.text()).length).toBeLessThan(50);
  });
  it("everything else still goes to the app", () => {
    for (const p of ["/", "/fa/app", "/api/health", "/_next/image", "/_next/static", "/fa/_next/static/x.js", "/icons/none.png"]) expect(missingBuildFile(p), p).toBeNull();
  });
  it("only files whose name changes with their content are kept for good", () => {
    expect(existsSync("public/_headers")).toBe(true);
    const rules = readFileSync("public/_headers", "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#"));
    const paths = rules.map((l, i) => (l.startsWith("/") ? i : -1)).filter((i) => i >= 0);
    const forGood = paths.filter((i, n) => rules.slice(i, paths[n + 1]).some((l) => /immutable|max-age=\d{5,}/.test(l))).map((i) => rules[i]);
    expect(forGood).toEqual(["/_next/static/*"]);
  });
});
