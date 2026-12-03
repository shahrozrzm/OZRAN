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

/*
 * Same reason for the Prisma client generated for Workers (src/generated/prisma-workerd): it loads its query
 * compiler with `await import()`, which the Workers bundle cannot resolve at runtime. Turn both into static imports.
 */
const prismaClass = new URL("../src/generated/prisma-workerd/internal/class.ts", import.meta.url);
let cls = readFileSync(prismaClass, "utf8");
if (cls.includes(MARK)) {
  console.log("prisma-workerd client already patched");
} else {
  const rt = 'getRuntime: async () => await import("./query_compiler_fast_bg.js"),';
  const wasm = 'const { default: module } = await import("./query_compiler_fast_bg.wasm?module")';
  if (!cls.includes(rt) || !cls.includes(wasm)) {
    console.error("cf-patch-next: Prisma workerd client layout changed; check src/generated/prisma-workerd/internal/class.ts");
    process.exit(1);
  }
  cls = cls
    .replace(rt, "getRuntime: async () => __ozranQcRuntime,")
    .replace(wasm, "const module = __ozranQcWasm");
  // Insert after the generated header so its `// @ts-nocheck` stays at the top of the file.
  const at = cls.indexOf("\nimport ");
  cls = `${cls.slice(0, at)}\n${MARK}\nimport * as __ozranQcRuntime from "./query_compiler_fast_bg.js"\nimport __ozranQcWasm from "./query_compiler_fast_bg.wasm?module"${cls.slice(at)}`;
  writeFileSync(prismaClass, cls);
  console.log("patched prisma-workerd client to static imports");
}
