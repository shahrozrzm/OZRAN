/**
 * Post-build step for the Cloudflare build (BUG-061), run by `npm run cf:build` after `opennextjs-cloudflare build`.
 *
 * The code of an API route is loaded by the first request that needs it, and later requests of the same Worker instance
 * wait for that load. Cloudflare can stop the first request in the middle (error 1102, over its CPU time). Nothing then
 * finishes the load, and every later request for the route on that instance fails with "your Worker's code had hung": a
 * 500, for minutes. Seen live on /api/auth/session, where it makes a signed-in visitor look signed out.
 *
 * Loading a module never waits for the network, so it ends within the request that began it. A load found unfinished by
 * another request therefore belongs to a request that is gone, and is started again. This is done at the places that
 * remember a load: esbuild's module wrappers (__esm, __commonJS), Turbopack's module cache, Next's LazyModule and Prisma's
 * query compiler.
 *
 * The build stops if one of them no longer looks as expected.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const MARK = "/* ozran:load-recovery */";
// `ctx` is the ExecutionContext OpenNext keeps for each request; outside a request there is none and nothing changes.
const HELPERS = `${MARK}var __ozranReq=()=>globalThis[Symbol.for("__cloudflare-context__")]?.ctx,__ozranGone=o=>{if(!o)return!1;let c=__ozranReq();return!!c&&c!==o};`;
const N = "([\\w$]+)";

const EDITS = [
  { name: "esbuild __esm", count: 1,
    re: new RegExp(`var __esm=\\(${N},res,${N}\\)=>function\\(\\)\\{if\\(\\2\\)throw \\2\\[0\\];try\\{return \\1&&\\(res=\\(0,\\1\\[__getOwnPropNames\\(\\1\\)\\[0\\]\\]\\)\\(\\1=0\\)\\),res\\}catch\\(e\\)\\{throw \\2=\\[e\\],e\\}\\};`, "g"),
    to: () => "var __esm=(fn,res,err,busy,own)=>function(){if(err)throw err[0];if(!fn||busy&&!__ozranGone(own))return res;busy=1;own=__ozranReq();try{res=(0,fn[__getOwnPropNames(fn)[0]])(0);fn=busy=own=0;return res}catch(e){throw err=[e],e}};" },
  { name: "esbuild __commonJS", count: 1,
    re: new RegExp(`var __commonJS=\\(cb,${N}\\)=>function\\(\\)\\{try\\{return \\1\\|\\|\\(0,cb\\[__getOwnPropNames\\(cb\\)\\[0\\]\\]\\)\\(\\(\\1=\\{exports:\\{\\}\\}\\)\\.exports,\\1\\),\\1\\.exports\\}catch\\(e\\)\\{throw \\1=0,e\\}\\};`, "g"),
    to: () => "var __commonJS=(cb,mod,busy,own)=>function(){try{if(!mod||busy&&__ozranGone(own)){busy=1;own=__ozranReq();mod={exports:{}};(0,cb[__getOwnPropNames(cb)[0]])(mod.exports,mod);busy=own=0}return mod.exports}catch(e){throw mod=0,e}};" },
  // The runtime is in the bundle twice: for API routes and for pages.
  { name: "Turbopack getCachedModule", count: 2,
    re: new RegExp(`function getCachedModule\\(${N},${N}\\)\\{let ${N}=\\1\\.get\\(\\2\\);`, "g"),
    to: (_, cache, id, m) => `function getCachedModule(${cache},${id}){let ${m}=${cache}.get(${id});if(${m}&&__ozranGone(${m}.__ozranOwner)){${cache}.delete(${id});return}` },
  { name: "Turbopack instantiateModule", count: 2,
    re: new RegExp(`(let ${N}=createModuleWithDirection\\(${N}\\),${N}=\\2\\.exports;)(moduleCache\\d*\\.set\\(\\3,\\2\\);)`, "g"),
    to: (_, head, m, id, ex, set) => `${head}${m}.__ozranOwner=__ozranReq();${set}` },
  { name: "Turbopack instantiateModule end", count: 2,
    re: new RegExp(`return ${N}\\.loaded=!0,(?=\\1\\.namespaceObject&&)`, "g"),
    to: (_, m) => `return ${m}.loaded=!0,${m}.__ozranAsync||(${m}.__ozranOwner=void 0),` },
  { name: "Turbopack asyncModule", count: 2,
    re: new RegExp(`(function asyncModule\\(body,hasAwait\\)\\{let ${N}=this\\.m,)`, "g"),
    to: (_, head, m) => `function asyncModule(body,hasAwait){this.m.__ozranAsync=!0;let ${m}=this.m,` },
  { name: "Turbopack asyncResult", count: 2,
    re: new RegExp(`function asyncResult\\(${N}\\)\\{\\1\\?reject`, "g"),
    to: (_, e) => `function asyncResult(${e}){__ozranDone();${e}?reject` },
  { name: "Next LazyModule start", count: 1,
    re: new RegExp(`loadIfNeeded\\(\\)\\{if\\(this\\.state\\.status!=="uninitialized"\\)return;`, "g"),
    to: () => `loadIfNeeded(){if(this.state.status!=="uninitialized"&&!(this.state.status==="pending"&&__ozranGone(this.state.owner)))return;` },
  { name: "Next LazyModule pending", count: 1,
    re: new RegExp(`this\\.state=\\{status:"pending",promise:`, "g"),
    to: () => `this.state={status:"pending",owner:__ozranReq(),promise:` },
  // Prisma keeps the start of its query compiler for the whole instance, apart from the client (src/lib/server/shared-start.ts).
  { name: "Prisma query compiler lookup", count: 1,
    re: new RegExp(`return ${N}\\.activeProvider===void 0\\|\\|${N}\\[\\1\\.activeProvider\\]===void 0\\?`, "g"),
    to: (_, c, memo) => `return ${c}.activeProvider===void 0||${memo}[${c}.activeProvider]===void 0||__ozranGone(${memo}[${c}.activeProvider].__ozranOwner)?` },
  { name: "Prisma query compiler start", count: 1,
    re: new RegExp(`${N}\\.activeProvider!==void 0&&\\(${N}\\[\\1\\.activeProvider\\]=${N}\\)`, "g"),
    to: (_, c, memo, p) => `${c}.activeProvider!==void 0&&(${memo}[${c}.activeProvider]=${p},${p}.__ozranOwner=__ozranReq(),${p}.then(()=>{${p}.__ozranOwner=void 0},()=>{}))` },
];

export function patchLoadRecovery(source) {
  if (source.includes(MARK)) return source;
  let out = source;
  for (const { name, count, re, to } of EDITS) {
    const n = [...out.matchAll(re)].length;
    if (n !== count) throw new Error(`cf-load-recovery: "${name}" found ${n} times instead of ${count}; the build tools changed. Check scripts/cf-load-recovery.mjs.`);
    out = out.replace(re, to);
  }
  // `asyncResult` belongs to the module whose `this.m` asyncModule was called with.
  out = out.replace(new RegExp(`(this\\.m\\.__ozranAsync=!0;let ${N}=this\\.m,)`, "g"), (_, head, m) => `${head}__ozranDone=()=>{${m}.__ozranOwner=void 0},`);
  const at = out.indexOf("var __create=");
  if (at < 0) throw new Error("cf-load-recovery: start of the bundle's helpers not found.");
  return out.slice(0, at) + HELPERS + out.slice(at);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL("../.open-next/server-functions/default/handler.mjs", import.meta.url);
  const before = readFileSync(file, "utf8");
  const after = patchLoadRecovery(before);
  if (after === before) console.log("load recovery already in place");
  else { writeFileSync(file, after); console.log("patched handler.mjs: unfinished module loads are started again (BUG-061)"); }
}
