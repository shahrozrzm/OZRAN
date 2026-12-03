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

/*
 * @opennextjs/cloudflare 1.20 inlines Turbopack chunk loading through a helper it names `requireChunk`.
 * Next 16.5's Turbopack runtime already has its own `requireChunk(chunkPath, sourceModuleId)`, so the
 * injected helper replaces it and chunk loading breaks ("module factory is not available", "a3.then is not a function").
 * Give the injected helper a unique name.
 */
const onPlugin = createRequire(import.meta.url).resolve("@opennextjs/cloudflare/package.json").replace(/package\.json$/, "dist/cli/build/patches/plugins/turbopack.js");
let plugin = readFileSync(onPlugin, "utf8");
if (plugin.includes("__ozranRequireChunk")) {
  console.log("OpenNext turbopack plugin already patched");
} else {
  const fixLine = "  requireChunk(chunkPath)\n";
  const decl = "function requireChunk(chunkPath) {";
  if (!plugin.includes(fixLine) || !plugin.includes(decl)) {
    console.error("cf-patch-next: OpenNext turbopack plugin changed; check whether the requireChunk rename is still needed.");
    process.exit(1);
  }
  plugin = plugin.replace(fixLine, "  __ozranRequireChunk(chunkPath)\n").replace(decl, "function __ozranRequireChunk(chunkPath) {");
  writeFileSync(onPlugin, plugin);
  console.log("patched OpenNext turbopack plugin (requireChunk -> __ozranRequireChunk)");
}

/*
 * Next 16.5 emits the wasm compile helper as an anonymous function expression
 * (`async function(b){ ... return await WebAssembly.compileStreaming(c) }`), which OpenNext's
 * `replaceCompileModuleRule` (function declarations only) does not match. workerd has no
 * `WebAssembly.compileStreaming`, so Prisma's query compiler fails to load. Add a rule for the
 * anonymous form that loads the chunk with OpenNext's `loadWasmChunk` instead.
 */
plugin = readFileSync(onPlugin, "utf8");
if (plugin.includes("ozranAnonCompileRule = `\nrule:\n  all:\n    - pattern:\n        context: (async")) {
  console.log("OpenNext wasm anonymous-compile rule already present");
} else {
  const anchor = "        ...applyRule(replaceInstantiateModuleRule, root).edits,\n";
  if (!plugin.includes(anchor)) {
    console.error("cf-patch-next: OpenNext wasm patch changed; check whether the anonymous compile rule is still needed.");
    process.exit(1);
  }
  const rule = `const ozranAnonCompileRule = \`
rule:
  all:
    - pattern:
        context: (async function($PATH) { $$$BODY })
        selector: function_expression
    - has:
        field: body
        has:
          kind: return_statement
          has:
            pattern: WebAssembly.compileStreaming($$$)
            stopBy: end
fix: |-
  async function($PATH) {
    return loadWasmChunk($PATH);
  }
\`;
`;
  plugin = plugin
    .replace(anchor, () => `${anchor}        ...applyRule(ozranAnonCompileRule, root).edits,\n`)
    .replace("export function patchTurbopackWasmChunkCode(", () => `${rule}export function patchTurbopackWasmChunkCode(`);
  writeFileSync(onPlugin, plugin);
  console.log("patched OpenNext wasm plugin (anonymous compileStreaming helper)");
}
