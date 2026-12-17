// Read-only BUG-002 analysis: how much CPU a fresh isolate costs, compared with a warm one.
// A fresh isolate runs worker.ts's top level once, which logs "[startup] Next.js warm-up: …". Workers Logs attaches that
// line to the invocation that started the isolate (same $metadata.requestId), so every invocation is either "fresh"
// (it started an isolate) or "warm". Prints only aggregates (see diag-cf-analytics.mjs for the rules).
const q = (a, f) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(f * s.length))]; };
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");
const route = (p) => String(p || "").replace(/\/(en|zh|es|ar|fa|ru)(?=\/|$)/, "/:locale").replace(/\/[^/]*\d[^/]*/g, "/:id").replace(/[1-9A-HJ-NP-Za-km-z]{32,88}/g, ":addr").split("/").slice(0, 5).join("/") || "/";

export async function run({ tele, errs, now, H, HOURS, shape }) {
  const CHUNK = 3 * H; // the events API pages at most ~8000 events per query: read the window in pieces
  async function events(queryId, filters) {
    const out = [];
    for (let t = now - HOURS * H; t < now; t += CHUNK) {
      const tf = { from: t, to: Math.min(now, t + CHUNK) };
      let offset;
      for (let page = 0; page < 10; page++) {
        const r = await tele({ queryId, view: "events", timeframe: tf, limit: 2000, ...(offset ? { offset, offsetDirection: "next" } : {}), parameters: { filters } });
        if (r.status !== 200) { console.log("telemetry:", r.status, errs(r.j)); return out; }
        const evs = r.j?.result?.events?.events ?? [];
        out.push(...evs);
        if (evs.length < 2000) break;
        offset = evs[evs.length - 1]?.$metadata?.id;
        if (!offset) break;
      }
    }
    return out;
  }

  const startup = await events("ozran-diag-startup", [
    { key: "$metadata.type", operation: "neq", type: "string", value: "cf-worker-event" },
    { key: "$metadata.message", operation: "includes", type: "string", value: "[startup] Next.js warm-up" }]);
  const inv = await events("ozran-diag-inv-all", [{ key: "$metadata.type", operation: "eq", type: "string", value: "cf-worker-event" }]);
  console.log(`== window: last ${HOURS} h · invocations ${inv.length} · startup log lines ${startup.length}`);
  if (!startup.length) {
    // Is the line missing, or only the filter? Full-text search over the last 24 h, no other filter.
    for (const needle of ["warm-up", "[startup]", "Next.js warm"]) {
      const r = await tele({ queryId: "ozran-diag-needle", view: "events", timeframe: { from: now - 24 * H, to: now }, limit: 20, parameters: { needle: { value: needle, isRegex: false, matchCase: false } } });
      const evs = r.j?.result?.events?.events ?? [];
      console.log(`needle "${needle}": HTTP ${r.status} · ${evs.length} events${r.status !== 200 ? " · " + errs(r.j) : ""}`);
      if (evs[0]) console.log("  sample shape:", JSON.stringify(shape(evs[0])).slice(0, 1200));
      for (const e of evs.slice(0, 3)) console.log("  sample message:", String(e.$metadata?.message ?? e.source?.message ?? "").slice(0, 160), "· type", e.$metadata?.type, "· eventType", e.$workers?.eventType, "· requestId", e.$metadata?.requestId ? "yes" : "no");
    }
    console.log("no startup lines found with the filter: cannot classify");
    return;
  }
  console.log("startup line shape:", JSON.stringify(shape(startup[0])).slice(0, 1500));
  const warmupResult = new Map();
  for (const e of startup) {
    const m = String(e.$metadata?.message ?? "").replace(/\[startup\] Next\.js warm-up: /, "");
    const k = /failed/.test(m) ? "a warm-up path failed" : (m.match(/ 204/g) ?? []).length === 5 ? "5/5 warmed" : `other (${(m.match(/ 204/g) ?? []).length}/5)`;
    warmupResult.set(k, (warmupResult.get(k) ?? 0) + 1);
  }
  console.log("warm-up result per fresh isolate:", JSON.stringify(Object.fromEntries(warmupResult)));
  const fresh = new Set(startup.map((e) => e.$metadata?.requestId).filter(Boolean));
  const matched = inv.filter((e) => fresh.has(e.$metadata?.requestId)).length;
  console.log(`startup lines with a requestId: ${fresh.size}; matched to an invocation in the window: ${matched}`);

  const groupOf = (e) => {
    const w = e.$workers ?? {};
    if (w.eventType === "scheduled") return `cron ${w.event?.cron ?? "?"}`;
    const p = (() => { try { return new URL(w.event?.request?.url ?? "").pathname; } catch { return ""; } })();
    if (p.startsWith("/_next/") || /\.(js|css|png|svg|ico|webmanifest|txt|xml|woff2?)$/.test(p)) return "fetch static asset";
    return p.startsWith("/api/") ? "fetch API" : "fetch page";
  };
  const rows = new Map();
  for (const e of inv) {
    const g = groupOf(e), f = fresh.has(e.$metadata?.requestId) ? "fresh" : "warm";
    const k = `${g} | ${f}`;
    const x = rows.get(k) ?? { n: 0, killed: 0, other: 0, cpu: [], wall: [], killedCpu: [] };
    const o = e.$workers?.outcome, cpu = Number(e.$workers?.cpuTimeMs ?? 0), wall = Number(e.$workers?.wallTimeMs ?? 0);
    x.n++;
    if (o === "exceededCpu" || o === "exceededResources") { x.killed++; x.killedCpu.push(cpu); }
    else if (o !== "ok") x.other++;
    else { x.cpu.push(cpu); x.wall.push(wall); }
    rows.set(k, x);
  }
  console.log("\n-- by kind and isolate state: n | killed killed% | other outcomes | ok CPU ms p10 p50 p90 max | ok wall ms p50 | CPU ms of killed p50");
  for (const [k, x] of [...rows].sort()) {
    console.log(`${k.padEnd(34)} ${String(x.n).padStart(6)} | ${String(x.killed).padStart(4)} ${pct(x.killed, x.n).padStart(6)} | ${String(x.other).padStart(3)} | ${[0.1, 0.5, 0.9].map((f) => q(x.cpu, f)).join(" ")} ${x.cpu.length ? Math.max(...x.cpu) : "-"} | ${q(x.wall, 0.5)} | ${q(x.killedCpu, 0.5)}`);
  }
  // Share of fresh isolates per kind, and the CPU they use.
  console.log("\n-- share of invocations that started a fresh isolate, and their share of CPU (ok invocations):");
  const kinds = [...new Set([...rows.keys()].map((k) => k.split(" | ")[0]))].sort();
  let totalCpu = 0, freshCpu = 0;
  for (const g of kinds) {
    const fr = rows.get(`${g} | fresh`) ?? { n: 0, cpu: [] }, wa = rows.get(`${g} | warm`) ?? { n: 0, cpu: [] };
    const fc = fr.cpu.reduce((a, b) => a + b, 0), wc = wa.cpu.reduce((a, b) => a + b, 0);
    totalCpu += fc + wc; freshCpu += fc;
    console.log(`${g.padEnd(24)} fresh ${pct(fr.n, fr.n + wa.n).padStart(6)} of ${fr.n + wa.n} invocations · CPU fresh ${Math.round(fc)} ms (${pct(fc, fc + wc)}) · warm ${Math.round(wc)} ms`);
  }
  console.log(`all kinds: fresh-isolate invocations use ${pct(freshCpu, totalCpu)} of all CPU of ok invocations (${Math.round(totalCpu)} ms)`);
  // Warm cron runs alone: what the jobs themselves cost once the code is loaded.
  console.log("\n-- cron runs that started a fresh isolate (isolate reuse between runs):");
  for (const cron of ["* * * * *", "*/5 * * * *"]) {
    const list = inv.filter((e) => e.$workers?.event?.cron === cron).sort((a, b) => a.timestamp - b.timestamp);
    let fr = 0; for (const e of list) if (fresh.has(e.$metadata?.requestId)) fr++;
    console.log(`${cron}: ${list.length} runs, ${fr} started a fresh isolate (${pct(fr, list.length)})`);
  }
  // Top API routes: fresh vs warm.
  console.log("\n-- top API/page routes: route | fresh n, ok CPU p50 | warm n, ok CPU p50, killed%");
  const rt = new Map();
  for (const e of inv) {
    const w = e.$workers ?? {}; if (w.eventType === "scheduled") continue;
    const p = (() => { try { return new URL(w.event?.request?.url ?? "").pathname; } catch { return ""; } })();
    if (p.startsWith("/_next/")) continue;
    const k = `${w.event?.request?.method ?? "?"} ${route(p)}`, f = fresh.has(e.$metadata?.requestId);
    const x = rt.get(k) ?? { fn: 0, fcpu: [], wn: 0, wcpu: [], wk: 0 };
    if (f) { x.fn++; if (w.outcome === "ok") x.fcpu.push(Number(w.cpuTimeMs ?? 0)); }
    else { x.wn++; if (w.outcome === "ok") x.wcpu.push(Number(w.cpuTimeMs ?? 0)); else if (/exceeded/.test(String(w.outcome))) x.wk++; }
    rt.set(k, x);
  }
  for (const [k, x] of [...rt].sort((a, b) => b[1].fn + b[1].wn - a[1].fn - a[1].wn).slice(0, 15)) {
    console.log(`${k.padEnd(46)} | ${String(x.fn).padStart(4)} ${String(q(x.fcpu, 0.5)).padStart(5)} | ${String(x.wn).padStart(5)} ${String(q(x.wcpu, 0.5)).padStart(5)} ${pct(x.wk, x.wn).padStart(6)}`);
  }
}
