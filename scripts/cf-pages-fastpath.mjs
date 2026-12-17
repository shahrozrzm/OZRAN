/**
 * Post-build step for the Cloudflare build (run by `npm run cf:build` after `opennextjs-cloudflare build`).
 *
 * Prerendered pages (all SSG: built once, never revalidated) are copied into the Worker's static assets with a small
 * manifest, so the Worker entry can answer a full page load without running the Next.js pipeline (OpenNext adapter,
 * middleware, router, cache interceptor), which costs most of the Workers Free plan's 10 ms CPU budget per request.
 * See fastPage() in src/lib/server/edge-fast.ts for when the shortcut is used (otherwise nothing changes).
 *
 * The response stays byte-for-byte the same as OpenNext's cache hit: same HTML file (.next/server/app/<path>.html,
 * which OpenNext's cache is built from), same headers (from <path>.meta, minus the internal cache tags), same ETag
 * formula (md5 of the HTML, computed here once instead of on every request).
 *
 * Page shells (src/lib/page-shell.ts): a page prerendered with SHELL_PARAM as its last segment is recorded with
 * `s: 1` and `x`, the static routes beside it (e.g. /app/launchpad/new beside /app/launchpad/[id]), which must never
 * be answered from the shell. The Worker swaps SHELL_PARAM for the real value; see fastPage().
 *
 * Output: .open-next/assets/__ozran/pages/<path>.ozhtml (an extension the asset server does not rewrite) and
 * .open-next/ozran-pages.json (imported by worker.ts). Public URLs: English pages without the /en prefix.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const LOCALES = ["en", "zh", "es", "ar", "fa", "ru"];
const DEFAULT = "en";
const SKIP_HEADERS = new Set(["x-next-cache-tags", "x-middleware-set-cookie"]);
const SHELL_PARAM = /export const SHELL_PARAM = "([a-z0-9]+)"/.exec(readFileSync(join(root, "src/lib/page-shell.ts"), "utf8"))[1];
// Every app route without the locale segment, e.g. "/app/launchpad/[id]".
const appRoutes = Object.values(JSON.parse(readFileSync(join(root, ".next/app-path-routes-manifest.json"), "utf8")))
  .filter((r) => r.startsWith("/[locale]")).map((r) => r.slice("/[locale]".length) || "/");

/** Static names beside the dynamic route that `rest` (ending in SHELL_PARAM) was prerendered from. */
function shellSiblings(rest) {
  const prefix = rest.slice(0, -SHELL_PARAM.length);
  const own = appRoutes.filter((r) => r.startsWith(prefix) && /^\[[a-z]+\]$/i.test(r.slice(prefix.length)));
  if (own.length !== 1) throw new Error(`cf-pages-fastpath: no single dynamic route for shell ${rest}`);
  return appRoutes.filter((r) => r.startsWith(prefix) && !r.slice(prefix.length).includes("/") && !r.slice(prefix.length).startsWith("["))
    .map((r) => r.slice(prefix.length)).filter(Boolean);
}

const manifest = JSON.parse(readFileSync(join(root, ".next/prerender-manifest.json"), "utf8"));
const outDir = join(root, ".open-next/assets/__ozran/pages");
const pages = {};
let skipped = 0;
let shells = 0;

for (const [route, info] of Object.entries(manifest.routes)) {
  const m = /^\/([a-z]{2})(\/.*)?$/.exec(route);
  if (!m || !LOCALES.includes(m[1])) continue;
  // Only pages that are never revalidated: their cached copy is final for this build.
  if (info.initialRevalidateSeconds !== false) { skipped++; continue; }
  const html = join(root, ".next/server/app", `${route.slice(1)}.html`);
  const metaFile = join(root, ".next/server/app", `${route.slice(1)}.meta`);
  if (!existsSync(html)) { skipped++; continue; }
  const meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, "utf8")) : {};
  if (meta.status && meta.status !== 200) { skipped++; continue; }
  const headers = {};
  for (const [k, v] of Object.entries(meta.headers ?? {})) if (v !== undefined && !SKIP_HEADERS.has(k.toLowerCase())) headers[k] = String(v);

  const body = readFileSync(html, "utf8");
  const asset = `${route.slice(1)}.ozhtml`;
  mkdirSync(dirname(join(outDir, asset)), { recursive: true });
  writeFileSync(join(outDir, asset), body);

  const locale = m[1];
  const rest = m[2] ?? "";
  const publicPath = locale === DEFAULT ? (rest || "/") : route;
  const entry = { a: asset, e: createHash("md5").update(body).digest("hex"), l: locale, r: rest, h: headers };
  if (rest.endsWith(`/${SHELL_PARAM}`)) {
    if (body.split(SHELL_PARAM).length < 2) throw new Error(`cf-pages-fastpath: shell ${route} does not contain its parameter`);
    Object.assign(entry, { s: 1, x: shellSiblings(rest) });
    shells++;
  }
  pages[publicPath] = entry;
}

writeFileSync(join(root, ".open-next/ozran-pages.json"), JSON.stringify(pages));
console.log(`cf-pages-fastpath: ${Object.keys(pages).length} prerendered pages prepared for the Worker fast path, ${shells} of them shells (${skipped} skipped)`);
