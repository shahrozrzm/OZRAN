/**
 * BUG-061: Cloudflare can stop a request while it loads a route's code or starts the database client. Everything it began
 * must then be started again by the next request, and a load that is still running must not be started twice.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { sharedStart } from "@/lib/server/shared-start";
// @ts-expect-error -- a build script without types
import { patchLoadRecovery } from "../../scripts/cf-load-recovery.mjs";

const key = Symbol.for("__cloudflare-context__");
const g = globalThis as unknown as Record<symbol, unknown>;
const request = (ctx: object | undefined) => { g[key] = ctx && { ctx }; };

// The helpers as the build writes them (esbuild, Turbopack's runtime, Next's LazyModule), around a small app.
const RUNTIME = `function getCachedModule(moduleCache2,id3){let module2=moduleCache2.get(id3);if(module2?.error)throw module2.error;return module2}
function createModuleWithDirection(id){return{exports:{},error:void 0,id,loaded:!1}}
const moduleCache=new Map;
function asyncModule(body,hasAwait){let module2=this.m,done,p=new Promise(r=>{done=r});module2.exports=p;function asyncResult(err2){err2?reject(err2):done("exports")}body(asyncResult)}
function instantiateModule(id3,f){let module1=createModuleWithDirection(id3),exports3=module1.exports;moduleCache.set(id3,module1);try{f({m:module1,a:asyncModule})}catch(error3){throw module1.error=error3,error3}return module1.loaded=!0,module1.namespaceObject&&module1.exports!==module1.namespaceObject&&0,module1}
return{get:(id,f)=>(getCachedModule(moduleCache,id)??instantiateModule(id,f)).exports}`;
const BUNDLE = `var __create=Object.create;var __getOwnPropNames=Object.getOwnPropertyNames;var __esm=(fn2,res,err2)=>function(){if(err2)throw err2[0];try{return fn2&&(res=(0,fn2[__getOwnPropNames(fn2)[0]])(fn2=0)),res}catch(e){throw err2=[e],e}};var __commonJS=(cb,mod3)=>function(){try{return mod3||(0,cb[__getOwnPropNames(cb)[0]])((mod3={exports:{}}).exports,mod3),mod3.exports}catch(e){throw mod3=0,e}};
const api=(()=>{${RUNTIME}})(),pages=(()=>{${RUNTIME}})();
class LazyModule{constructor(e10,t10){this.load=e10,this.onLoad=t10,this.state={status:"uninitialized"}}loadIfNeeded(){if(this.state.status!=="uninitialized")return;let e10=this.load();this.state={status:"pending",promise:e10.then(e11=>this.state={status:"resolved",module:e11})}}async waitUntilLoaded(){this.loadIfNeeded();let e10=this.state;if(e10.status==="pending")e10=await e10.promise;return e10.module}}
const memo={},compiler=async t8=>{let r=t8.wasm,n;return t8.activeProvider===void 0||memo[t8.activeProvider]===void 0?(n=(async()=>r())(),t8.activeProvider!==void 0&&(memo[t8.activeProvider]=n)):n=memo[t8.activeProvider],await n};
return{__esm,__commonJS,api,pages,LazyModule,compiler};`;
type Mod = { m: { exports: unknown }; a: (this: unknown, body: (done: () => void) => void, hasAwait: boolean) => void };
type App = { compiler: (config: { activeProvider: string; wasm: () => Promise<string> }) => Promise<string>; __esm: (o: object) => () => void; __commonJS: (o: object) => () => unknown; api: { get(id: string, f: (c: Mod) => void): unknown }; LazyModule: new (load: () => Promise<unknown>, on: () => void) => { waitUntilLoaded(): Promise<unknown> } };
const build = (patched: boolean) => new Function(patched ? patchLoadRecovery(BUNDLE) : BUNDLE)() as App;
const settled = (p: Promise<unknown>) => Promise.race([p, new Promise((r) => setTimeout(r, 20, "hangs"))]);

/** A route whose code is an async module; `stop` leaves the load as a stopped request does. */
function route(app: App) {
  const state = { loads: 0, stop: false };
  const lazy = new app.LazyModule(() => app.api.get("route", (c) => { state.loads++; c.a((done) => { if (!state.stop) void Promise.resolve().then(() => done()); }, false); }) as Promise<unknown>, () => {});
  return { state, visit: () => settled(lazy.waitUntilLoaded()) };
}

describe("a request stopped while it loads code", () => {
  beforeEach(() => request(undefined));

  it("the build as it is leaves the route hanging; with the correction the next request loads it again", async () => {
    for (const [patched, then] of [[false, "hangs"], [true, "exports"]] as const) {
      const { state, visit } = route(build(patched));
      state.stop = true; request({}); expect(await visit()).toBe("hangs");
      state.stop = false; request({}); expect(await visit(), String(patched)).toBe(then);
    }
  });

  it("a load is not repeated by its own request, nor once it is finished", async () => {
    const { state, visit } = route(build(true));
    request({}); await Promise.all([visit(), visit()]);
    request({}); expect(await visit()).toBe("exports");
    expect(state.loads).toBe(1);
  });

  it("Prisma's query compiler is started again after a stopped request, and only then", async () => {
    for (const [patched, then] of [[false, "hangs"], [true, "second"]] as const) {
      const { compiler } = build(patched);
      const ask = (wasm: () => Promise<string>) => settled(compiler({ activeProvider: "postgresql", wasm }));
      request({}); expect(await ask(() => new Promise(() => {}))).toBe("hangs");
      request({}); expect(await ask(async () => "second")).toBe(then);
      if (patched) { request({}); expect(await ask(async () => "third")).toBe("second"); }
    }
  });

  it("module wrappers cut in the middle run again, finished ones do not, and cycles still see the unfinished module", () => {
    const { __esm, __commonJS } = build(true);
    let esm = 0, cjs = 0, cut = true;
    // The next request comes while the first run is unfinished: started from inside it, which leaves the same state.
    const init = __esm({ "a.js"() { esm++; if (cut) { request({}); cut = false; init(); } } });
    request({}); init(); expect(esm).toBe(2);
    init(); request({}); init(); expect(esm).toBe(2);
    const self: () => unknown = __commonJS({ "b.js"(exports: { seen?: boolean }) { cjs++; exports.seen = self() === exports; } });
    request({}); expect(self()).toEqual({ seen: true });
    request({}); self(); expect(cjs).toBe(1);
  });

  it("outside a request nothing is started twice", async () => {
    const { state, visit } = route(build(true));
    state.stop = true; request({}); await visit();
    request(undefined); expect(await visit()).toBe("hangs");
    expect(state.loads).toBe(1);
  });

  it("the build stops when the tools' output has changed, and a second run changes nothing", () => {
    expect(() => patchLoadRecovery(BUNDLE.replace("mod3.exports}catch", "mod3.exports}finally{}catch"))).toThrow(/__commonJS/);
    const once = patchLoadRecovery(BUNDLE);
    expect(patchLoadRecovery(once)).toBe(once);
  });
});

describe("a request stopped while it starts the database client", () => {
  it("the next request starts a new one; a started one is kept", () => {
    let me = {}, made = 0, ready = () => {};
    const get = sharedStart((r) => { made++; ready = r; return {}; }, () => me);
    const first = get();
    expect(get()).toBe(first); // the same request, still starting
    const late = ready;
    me = {}; const second = get();
    expect(second).not.toBe(first);
    late(); expect(get()).toBe(second);
    ready(); me = {}; expect(get()).toBe(second);
    expect(made).toBe(2);
  });
});
