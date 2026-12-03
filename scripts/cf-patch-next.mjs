/**
 * Pre-build patch for the Cloudflare (OpenNext) build. Idempotent; run by `npm run cf:build`.
 *
 * Next 16.5's NextNodeServer.getMiddlewareConfig() does a runtime `require()` of
 * .next/server/functions-config-manifest.json. Workers cannot require files at runtime, and
 * @opennextjs/cloudflare 1.20 does not patch this method yet, so every request fails.
 * The method only matters for Node.js middleware, which OZRAN does not use (src/middleware.ts is edge),
 * so on Workers it returns early. Behaviour on Node is unchanged.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const file = createRequire(import.meta.url).resolve("next/dist/server/next-server.js");
const src = readFileSync(file, "utf8");
const MARK = "/* ozran:cf-patch */";
if (src.includes(MARK)) {
  console.log("next-server.js already patched");
} else {
  const re = /(getMiddlewareConfig\(\)\s*\{\s*)if \(process\.env\.NEXT_MINIMAL\) return;/;
  if (!re.test(src)) {
    console.error("cf-patch-next: getMiddlewareConfig() not found; Next.js changed. Check whether the patch is still needed.");
    process.exit(1);
  }
  writeFileSync(file, src.replace(re, `$1if (process.env.NEXT_MINIMAL || ${MARK} globalThis.navigator?.userAgent === "Cloudflare-Workers") return;`));
  console.log("patched next-server.js getMiddlewareConfig for Workers");
}
