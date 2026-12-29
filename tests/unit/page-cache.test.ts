import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fastPage, freshPage, PAGE_CACHE_CONTROL, type PageEntry } from "@/lib/server/edge-fast";

// BUG-029: with "stale-while-revalidate", Chrome's service worker showed the page of the release before, without its files.
const OPENNEXT = "s-maxage=31536000, stale-while-revalidate=2592000";
const pages: Record<string, PageEntry> = { "/fa/about": { a: "x.html", e: "abc", l: "fa", r: "/about", h: {} } };

describe("pages are never reused without asking the server", () => {
  it("on the shortcut for prerendered pages", async () => {
    const url = new URL("https://ozran.test/fa/about");
    const res = await fastPage(new Request(url), url, pages, { fetch: async () => new Response("<html></html>") });
    expect(res?.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
    expect(res?.headers.get("etag")).toBe('"abc"');
  });

  it("English pages take the shortcut only when nothing asks for another language", async () => {
    const url = new URL("https://ozran.test/about");
    const en: Record<string, PageEntry> = { "/about": { a: "x.html", e: "abc", l: "en", r: "/about", h: {} } };
    const ask = (headers: Record<string, string>) => fastPage(new Request(url, { headers }), url, en, { fetch: async () => new Response("<html></html>") });
    const crawler = await ask({});
    expect(crawler?.status).toBe(200);
    expect(crawler?.headers.get("set-cookie")).toMatch(/^NEXT_LOCALE=en; Path=\/; /); // as the app answers it
    expect((await ask({ cookie: "NEXT_LOCALE=en", "accept-language": "fa" }))?.status).toBe(200);
    expect(await ask({ "accept-language": "fa" })).toBeNull();
    expect(await ask({ "accept-language": "en" })).toBeNull();
    expect(await ask({ cookie: "NEXT_LOCALE=fa" })).toBeNull();
  });

  it("on pages answered by the app, also when their headers cannot be changed", async () => {
    const plain = freshPage(new Response("page", { headers: { "cache-control": OPENNEXT, etag: '"1"' } }));
    expect(plain.headers.get("cache-control")).toBe(PAGE_CACHE_CONTROL);
    const locked = new Response("page", { status: 404, headers: { "cache-control": OPENNEXT, etag: '"1"' } });
    Object.defineProperty(locked.headers, "set", { value: () => { throw new TypeError("immutable"); } });
    const copy = freshPage(locked);
    expect([copy.status, copy.headers.get("cache-control"), copy.headers.get("etag"), await copy.text()]).toEqual([404, PAGE_CACHE_CONTROL, '"1"', "page"]);
  });

  it("leaves other answers alone", () => {
    for (const cc of ["private, no-cache, no-store, max-age=0, must-revalidate", "public, max-age=31536000, immutable"]) {
      const res = new Response("", { headers: { "cache-control": cc } });
      expect(freshPage(res)).toBe(res);
      expect(res.headers.get("cache-control")).toBe(cc);
    }
    expect(freshPage(new Response("")).headers.get("cache-control")).toBeNull();
  });

  it("the Worker uses it for everything outside the API", () => {
    expect(readFileSync("worker.ts", "utf8")).toContain("?? freshPage(await handler.fetch(request, env, ctx))");
  });
});
