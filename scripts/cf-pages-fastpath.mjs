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
 * Output: .open-next/assets/__ozran/pages/<path>.ozhtml (an extension the asset server does not rewrite) and
 * .open-next/ozran-pages.json (imported by worker.ts). Public URLs: English pages without the /en prefix.
 * Also .open-next/ozran-build.json: the public build id and Mainnet switch for the /api/health fast path.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const LOCALES = ["en", "zh", "es", "ar", "fa", "ru", "fr"];
const DEFAULT = "en";
const SKIP_HEADERS = new Set(["x-next-cache-tags", "x-middleware-set-cookie"]);

const manifest = JSON.parse(readFileSync(join(root, ".next/prerender-manifest.json"), "utf8"));
const outDir = join(root, ".open-next/assets/__ozran/pages");
const pages = {};
let skipped = 0;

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
  pages[publicPath] = { a: asset, e: createHash("md5").update(body).digest("hex"), l: locale, r: rest, h: headers };
}

writeFileSync(join(root, ".open-next/ozran-pages.json"), JSON.stringify(pages));

// Public build facts for the GET /api/health fast path (fastHealth in edge-fast.ts): the same expressions as
// src/app/api/health/route.ts and src/lib/env.ts, read from the environment this build ran with, which is the one
// Next.js inlined into the route.
const buildFacts = { build: process.env.NEXT_PUBLIC_BUILD_SHA?.slice(0, 12) || "dev", mainnetEnabled: process.env.NEXT_PUBLIC_ENABLE_MAINNET === "true" };
writeFileSync(join(root, ".open-next/ozran-build.json"), JSON.stringify(buildFacts));
console.log(`cf-pages-fastpath: /api/health fast path reports build ${buildFacts.build}, mainnetEnabled ${buildFacts.mainnetEnabled}`);
console.log(`cf-pages-fastpath: ${Object.keys(pages).length} prerendered pages prepared for the Worker fast path (${skipped} skipped)`);
