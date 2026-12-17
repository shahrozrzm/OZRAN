/**
 * The Worker's page fast path (BUG-002): which requests it answers, and that a page shell gets the real parameter.
 * Anything it does not answer (null) goes through Next.js unchanged.
 */
import { describe, expect, it } from "vitest";
import { fastPage, type PageEntry } from "@/lib/server/edge-fast";
import { SHELL_PARAM } from "@/lib/page-shell";

const ADDR = "CZfxySAQgs22r3TNk7sVXLtwwE22NqP5BiuHseVe4FKd";
const shellHtml = `<html><body><a href="/fa/app/launchpad/curves/${SHELL_PARAM}">x</a><script>self.__next_f.push([1,"{\\"address\\":\\"${SHELL_PARAM}\\"}"])</script></body></html>`;
const files: Record<string, string> = {
  "fa/roadmap.ozhtml": "<html>roadmap fa</html>",
  "en/roadmap.ozhtml": "<html>roadmap en</html>",
  [`fa/app/launchpad/curves/${SHELL_PARAM}.ozhtml`]: shellHtml,
  [`fa/app/tokens/${SHELL_PARAM}.ozhtml`]: `<html>${SHELL_PARAM}</html>`,
};
const pages: Record<string, PageEntry> = {
  "/fa/roadmap": { a: "fa/roadmap.ozhtml", e: "abc", l: "fa", r: "/roadmap", h: {} },
  "/roadmap": { a: "en/roadmap.ozhtml", e: "def", l: "en", r: "/roadmap", h: {} },
  [`/fa/app/launchpad/curves/${SHELL_PARAM}`]: { a: `fa/app/launchpad/curves/${SHELL_PARAM}.ozhtml`, e: "1", l: "fa", r: `/app/launchpad/curves/${SHELL_PARAM}`, h: {}, s: 1, x: ["new"] },
  [`/fa/app/tokens/${SHELL_PARAM}`]: { a: `fa/app/tokens/${SHELL_PARAM}.ozhtml`, e: "2", l: "fa", r: `/app/tokens/${SHELL_PARAM}`, h: {}, s: 1, x: [] },
};
const assets = {
  async fetch(req: Request) {
    const path = new URL(req.url).pathname.replace("/__ozran/pages/", "");
    return files[path] ? new Response(files[path]) : new Response("missing", { status: 404 });
  },
};
const call = (path: string, headers: Record<string, string> = {}, method = "GET") => {
  const url = new URL(`https://ozran.test${path}`);
  return fastPage(new Request(url, { method, headers }), url, pages, assets);
};

describe("fastPage: prerendered pages", () => {
  it("answers a full page load with the prerendered HTML and the SSG headers", async () => {
    const res = (await call("/fa/roadmap", { cookie: "NEXT_LOCALE=fa" }))!;
    expect(await res.text()).toBe("<html>roadmap fa</html>");
    expect(res.headers.get("etag")).toBe('"abc"');
    expect(res.headers.get("x-opennext-cache")).toBe("HIT");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(res.headers.get("content-security-policy")).toBeTruthy();
  });

  it("sets the locale cookie when the visitor's differs", async () => {
    const res = (await call("/fa/roadmap"))!;
    expect(res.headers.get("set-cookie")).toMatch(/^NEXT_LOCALE=fa; Path=\//);
  });

  it("leaves to the app: queries, client navigations, other methods, unknown paths, English without the en cookie", async () => {
    expect(await call("/fa/roadmap?ref=ABCD")).toBeNull();
    expect(await call("/fa/roadmap", { rsc: "1" })).toBeNull();
    expect(await call("/fa/roadmap", { "next-router-prefetch": "1" })).toBeNull();
    expect(await call("/fa/roadmap", {}, "HEAD")).toBeNull();
    expect(await call("/fa/nope")).toBeNull();
    expect(await call("/roadmap")).toBeNull();
    expect(await call("/roadmap", { cookie: "NEXT_LOCALE=fa" })).toBeNull();
    expect(await call("/roadmap", { cookie: "NEXT_LOCALE=en" })).not.toBeNull();
  });
});

describe("fastPage: page shells", () => {
  it("serves the shell with the real parameter everywhere, as a dynamic page", async () => {
    const res = (await call(`/fa/app/launchpad/curves/${ADDR}`, { cookie: "NEXT_LOCALE=fa" }))!;
    const html = await res.text();
    expect(html).not.toContain(SHELL_PARAM);
    expect(html.split(ADDR).length - 1).toBe(2);
    expect(res.headers.get("cache-control")).toBe("private, no-cache, no-store, max-age=0, must-revalidate");
    expect(res.headers.get("etag")).toBeNull();
    expect(res.headers.get("link")).toContain(`/ru/app/launchpad/curves/${ADDR}>`);
    expect(res.headers.get("link")).not.toContain(SHELL_PARAM);
  });

  it("refuses values that are not plain, static routes beside the page, reserved values and the placeholder itself", async () => {
    for (const bad of ["a.b", "%3Cscript%3E", "a%22b", "x".repeat(97), ""]) expect(await call(`/fa/app/launchpad/curves/${bad}`)).toBeNull();
    expect(await call("/fa/app/launchpad/curves/new")).toBeNull();
    expect(await call("/fa/app/tokens/create")).toBeNull();
    expect(await call("/fa/app/tokens/new")).toBeNull();
    expect(await call(`/fa/app/launchpad/curves/${SHELL_PARAM}`)).toBeNull();
    expect(await call(`/fa/app/launchpad/curves/${ADDR}/more`)).toBeNull();
    expect(await call(`/fa/app/launchpad/curves/${ADDR}?x=1`)).toBeNull();
    expect(await call(`/fa/app/launchpad/curves/${ADDR}`, { rsc: "1" })).toBeNull();
  });

  it("accepts ids with letters, digits, '_' and '-'", async () => {
    const res = (await call("/fa/app/tokens/usd-coin_2"))!;
    expect(await res.text()).toBe("<html>usd-coin_2</html>");
  });
});
