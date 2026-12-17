// Full read-only analysis for BUG-002 (see diag-cf-analytics.mjs for the rules: aggregates only, nothing written).
const q = (a, f) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(f * s.length))]; };
const st = (a) => ({ n: a.length, p50: q(a, 0.5), p90: q(a, 0.9), p99: q(a, 0.99), max: a.length ? Math.max(...a) : null, over10: a.filter((v) => v > 10).length });
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");
const route = (p) => String(p || "").replace(/\/(en|zh|es|ar|fa|ru)(?=\/|$)/, "/:locale").replace(/\/[^/]*\d[^/]*/g, "/:id").replace(/[1-9A-HJ-NP-Za-km-z]{32,88}/g, ":addr").split("/").slice(0, 6).join("/") || "/";
const uaClass = (ua, bot) => {
  if (bot) return "verified bot";
  ua = String(ua || "");
  if (!ua) return "(no user agent)";
  if (/HeadlessChrome|Playwright/i.test(ua)) return "headless browser (tests)";
  if (/^node$|undici|node-fetch|axios|python|Go-http|okhttp/i.test(ua)) return "script (node/python/go)";
  if (/^curl|wget/i.test(ua)) return "curl/wget (monitors, smoke)";
  if (/bot|crawl|spider|slurp|preview|monitor|uptime/i.test(ua)) return "other bot/monitor";
  if (/Mozilla/.test(ua)) return "browser";
  return "other";
};

export async function run({ cf, gql, tele, errs, ACC, NAME, now, H, HOURS }) {
  // 1. GraphQL: per day and status, last 30 days (complete counts, not sampled by us).
  const days = [];
  const from30 = new Date(now - 30 * 24 * H).toISOString(), to = new Date(now).toISOString();
  const d = await gql(`query($a:string,$n:string,$f:Time,$t:Time){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:2000,filter:{scriptName:$n,datetime_geq:$f,datetime_leq:$t},orderBy:[date_ASC]){sum{requests cpuTimeUs} quantiles{cpuTimeP50 cpuTimeP90 cpuTimeP99} dimensions{date status}}}}}`, { a: ACC, n: NAME, f: from30, t: to });
  if (d.error) console.log("graphql daily:", d.error);
  else {
    const rows = d.data.viewer.accounts[0].workersInvocationsAdaptive, byDay = new Map();
    for (const r of rows) { const x = byDay.get(r.dimensions.date) ?? { total: 0, killed: 0, exc: 0, okP50: null, okP90: null, okP99: null }; x.total += r.sum.requests; if (r.dimensions.status === "exceededResources") x.killed += r.sum.requests; if (r.dimensions.status === "scriptThrewException") x.exc += r.sum.requests; if (r.dimensions.status === "success") { x.okP50 = r.quantiles.cpuTimeP50 / 1000; x.okP90 = r.quantiles.cpuTimeP90 / 1000; x.okP99 = r.quantiles.cpuTimeP99 / 1000; } byDay.set(r.dimensions.date, x); }
    console.log("\n== 1. invocations per day (GraphQL, all traffic incl. cron): date total killed(1102) killed% exceptions | CPU ms of successful: p50 p90 p99");
    for (const [k, x] of byDay) { days.push([k, x]); console.log(`${k} ${String(x.total).padStart(6)} ${String(x.killed).padStart(5)} ${pct(x.killed, x.total).padStart(6)} ${String(x.exc).padStart(3)} | ${x.okP50?.toFixed(1)} ${x.okP90?.toFixed(0)} ${x.okP99?.toFixed(0)}`); }
  }
  // 2. GraphQL: per Worker version, last 7 days.
  const v = await gql(`query($a:string,$n:string,$f:Time,$t:Time){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:500,filter:{scriptName:$n,datetime_geq:$f,datetime_leq:$t}){sum{requests} quantiles{cpuTimeP50 cpuTimeP90} dimensions{scriptVersion status}}}}}`, { a: ACC, n: NAME, f: new Date(now - 7 * 24 * H).toISOString(), t: to });
  if (v.error) console.log("graphql versions:", v.error);
  else {
    const m = new Map();
    for (const r of v.data.viewer.accounts[0].workersInvocationsAdaptive) { const k = String(r.dimensions.scriptVersion).slice(0, 8); const x = m.get(k) ?? { total: 0, killed: 0, p50: null, p90: null }; x.total += r.sum.requests; if (r.dimensions.status === "exceededResources") x.killed += r.sum.requests; if (r.dimensions.status === "success") { x.p50 = r.quantiles.cpuTimeP50 / 1000; x.p90 = r.quantiles.cpuTimeP90 / 1000; } m.set(k, x); }
    console.log("\n== 2. per Worker version, last 7 days: version total killed killed% | success CPU p50 p90");
    for (const [k, x] of [...m].sort((a, b) => b[1].total - a[1].total)) console.log(`${k} ${String(x.total).padStart(6)} ${String(x.killed).padStart(5)} ${pct(x.killed, x.total).padStart(6)} | ${x.p50?.toFixed(1)} ${x.p90?.toFixed(0)}`);
  }

  // 3. Workers Logs: every invocation log in the window (head sampling is 1 by default; cookies are redacted by Cloudflare).
  const tf = { from: now - HOURS * H, to: now };
  const inv = [];
  let offset, pages = 0, typeFilter = true, bytes = 0;
  for (;;) {
    const filters = typeFilter ? [{ key: "$metadata.type", operation: "eq", type: "string", value: "cf-worker-event" }] : [];
    const r = await tele({ queryId: "ozran-diag-full", view: "events", timeframe: tf, limit: 2000, ...(offset ? { offset, offsetDirection: "next" } : {}), parameters: { filters } });
    if (r.status === 429) { await new Promise((x) => setTimeout(x, 5000)); continue; }
    if (r.status !== 200) { console.log("telemetry events:", r.status, errs(r.j)); break; }
    const evs = r.j?.result?.events?.events ?? [];
    bytes += r.j?.result?.statistics?.bytes_read ?? 0;
    if (!evs.length && pages === 0 && typeFilter) { typeFilter = false; continue; }
    for (const e of evs) {
      const w = e.$workers ?? {};
      if (typeof w.cpuTimeMs !== "number") continue;
      const req = w.event?.request;
      inv.push({ t: e.timestamp, outcome: w.outcome, cpu: w.cpuTimeMs, wall: w.wallTimeMs ?? 0, type: w.eventType, ver: String(w.scriptVersion?.id ?? "").slice(0, 8), cron: w.event?.cron,
        route: req ? `${req.method ?? "GET"} ${route(w.event?.request?.path ?? w.event?.path ?? (req.url ? new URL(req.url).pathname : ""))}` : `cron ${w.event?.cron ?? ""}`,
        status: w.event?.response?.status, ua: req ? uaClass(req.headers?.["user-agent"], req.cf?.verifiedBotCategory) : "cron" });
    }
    pages++;
    if (evs.length < 2000 || pages >= 120) break;
    offset = evs[evs.length - 1].$metadata?.id;
    if (!offset) break;
  }
  // Events may come back newest first; de-duplicate and sort by time.
  inv.sort((a, b) => a.t - b.t);
  console.log(`\n== 3. Workers Logs: ${inv.length} invocation logs in ${pages} pages (type filter ${typeFilter ? "on" : "off"}, ${(bytes / 1e6).toFixed(0)} MB scanned)`);
  if (!inv.length) return;
  console.log(`window covered: ${new Date(inv[0].t).toISOString()} .. ${new Date(inv[inv.length - 1].t).toISOString()}`);
  const killed = (x) => x.outcome === "exceededCpu" || x.outcome === "exceededResources";
  const outc = {}; for (const x of inv) outc[`${x.type}:${x.outcome}`] = (outc[`${x.type}:${x.outcome}`] ?? 0) + 1;
  console.log("outcomes:", JSON.stringify(outc));
  for (const t of [...new Set(inv.map((x) => x.type))]) {
    const ok = inv.filter((x) => x.type === t && x.outcome === "ok").map((x) => x.cpu);
    console.log(`CPU ms of successful ${t} invocations: ${JSON.stringify(st(ok))} → ${pct(ok.filter((c) => c > 10).length, ok.length)} of them used more than the Free plan's 10 ms and still succeeded`);
  }
  const kc = inv.filter(killed);
  console.log(`killed invocations: ${kc.length} (${pct(kc.length, inv.length)}); their CPU ms: ${JSON.stringify(st(kc.map((x) => x.cpu)))}; wall ms: ${JSON.stringify(st(kc.map((x) => x.wall)))}`);

  // 3a. who sends the traffic
  const byUa = {}; for (const x of inv) { const u = (byUa[x.ua] ??= { n: 0, killed: 0, cpu: [] }); u.n++; if (killed(x)) u.killed++; if (x.outcome === "ok") u.cpu.push(x.cpu); }
  console.log("\n== 3a. by client type: n killed killed% | ok CPU p50 p90");
  for (const [k, u] of Object.entries(byUa).sort((a, b) => b[1].n - a[1].n)) console.log(`${k.padEnd(30)} ${String(u.n).padStart(6)} ${String(u.killed).padStart(5)} ${pct(u.killed, u.n).padStart(6)} | ${q(u.cpu, 0.5)} ${q(u.cpu, 0.9)}`);

  // 3b. routes
  const byRoute = {}; for (const x of inv) { const r = (byRoute[x.route] ??= { n: 0, killed: 0, cpu: [], wall: [] }); r.n++; if (killed(x)) r.killed++; else if (x.outcome === "ok") { r.cpu.push(x.cpu); r.wall.push(x.wall); } }
  console.log("\n== 3b. top routes: n killed killed% | ok CPU ms p50 p90 p99 max over10% | ok wall p50");
  for (const [k, r] of Object.entries(byRoute).sort((a, b) => b[1].n - a[1].n).slice(0, 40)) { const s = st(r.cpu); console.log(`${k.slice(0, 52).padEnd(52)} ${String(r.n).padStart(5)} ${String(r.killed).padStart(4)} ${pct(r.killed, r.n).padStart(6)} | ${s.p50} ${s.p90} ${s.p99} ${s.max} ${pct(s.over10, s.n)} | ${q(r.wall, 0.5)}`); }
  console.log("routes with the most kills:", JSON.stringify(Object.entries(byRoute).filter(([, r]) => r.killed).sort((a, b) => b[1].killed - a[1].killed).slice(0, 15).map(([k, r]) => [k.slice(0, 50), r.killed, r.n])));

  // 3c. load per minute vs kills
  const minutes = new Map();
  for (const x of inv) { const m = Math.floor(x.t / 60000); const b = minutes.get(m) ?? { n: 0, cpu: 0, killed: 0, fetch: 0 }; b.n++; b.cpu += x.cpu; if (killed(x)) b.killed++; if (x.type === "fetch") b.fetch++; minutes.set(m, b); }
  const bands = [[0, 200], [200, 1000], [1000, 3000], [3000, 10000], [10000, 30000], [30000, Infinity]];
  console.log("\n== 3c. minutes grouped by total CPU used in that minute (all invocations): CPU ms/min band, minutes, invocations, killed, killed%, minutes with any kill");
  for (const [lo, hi] of bands) { const ms = [...minutes.values()].filter((b) => b.cpu >= lo && b.cpu < hi); const n = ms.reduce((s, b) => s + b.n, 0), k = ms.reduce((s, b) => s + b.killed, 0); console.log(`${String(lo).padStart(6)}-${hi === Infinity ? "inf" : hi}: ${String(ms.length).padStart(5)} min ${String(n).padStart(6)} inv ${String(k).padStart(5)} killed ${pct(k, n).padStart(6)} ${ms.filter((b) => b.killed).length} min with kills`);}
  const rbands = [[0, 5], [5, 20], [20, 60], [60, 150], [150, Infinity]];
  console.log("minutes grouped by fetch requests per minute: band, minutes, requests, killed, killed%");
  for (const [lo, hi] of rbands) { const ms = [...minutes.values()].filter((b) => b.fetch >= lo && b.fetch < hi); const n = ms.reduce((s, b) => s + b.n, 0), k = ms.reduce((s, b) => s + b.killed, 0); console.log(`${String(lo).padStart(4)}-${hi === Infinity ? "inf" : hi}: ${String(ms.length).padStart(5)} min ${String(n).padStart(6)} inv ${String(k).padStart(5)} killed ${pct(k, n).padStart(6)}`); }

  // 3d. kill bursts (kills less than 3 minutes apart)
  const bursts = [];
  for (const x of kc) { const b = bursts[bursts.length - 1]; if (b && x.t - b.end < 180000) { b.end = x.t; b.kills++; b.routes.add(x.route.split(" ")[1].split("/").slice(0, 3).join("/")); b.uas.add(x.ua); } else bursts.push({ start: x.t, end: x.t, kills: 1, routes: new Set([x.route.split(" ")[1].split("/").slice(0, 3).join("/")]), uas: new Set([x.ua]) }); }
  console.log(`\n== 3d. ${bursts.length} kill bursts (kills < 3 min apart). For each: start, minutes, kills, invocations in the burst, invocations killed%, CPU ms used in the 10 min before, client types`);
  for (const b of bursts.sort((a, c) => c.kills - a.kills).slice(0, 25).sort((a, c) => a.start - c.start)) {
    const inB = inv.filter((x) => x.t >= b.start && x.t <= b.end + 1000), pre = inv.filter((x) => x.t >= b.start - 600000 && x.t < b.start);
    console.log(`${new Date(b.start).toISOString().slice(5, 16)} ${((b.end - b.start) / 60000).toFixed(1).padStart(5)} ${String(b.kills).padStart(4)} ${String(inB.length).padStart(5)} ${pct(b.kills, inB.length).padStart(6)} pre10min cpu=${pre.reduce((s, x) => s + x.cpu, 0)}ms n=${pre.length} | ${[...b.uas].join(", ")}`);
  }
  // 3e. single kills outside bursts and kills of cheap requests
  console.log(`kills with CPU <= 15 ms: ${kc.filter((x) => x.cpu <= 15).length} of ${kc.length}; successful invocations with CPU > 15 ms in the same windows: ${inv.filter((x) => x.outcome === "ok" && x.cpu > 15 && bursts.some((b) => x.t >= b.start && x.t <= b.end)).length}`);

  // 3f. concurrency at kill time vs at successful requests (invocations whose [start, start+wall] overlap)
  const fetches = inv.filter((x) => x.type === "fetch");
  const conc = (x) => { let c = 0; for (const y of fetches) { if (y.t > x.t) break; if (y !== x && y.t + y.wall >= x.t) c++; } return c; };
  const sample = (a, n) => a.length <= n ? a : Array.from({ length: n }, (_, i) => a[Math.floor((i * a.length) / n)]);
  console.log(`\n== 3f. other fetch invocations in flight when a request started: killed ${JSON.stringify(st(sample(kc.filter((x) => x.type === "fetch"), 1500).map(conc)))}, successful ${JSON.stringify(st(sample(fetches.filter((x) => x.outcome === "ok"), 1500).map(conc)))}`);

  // 3g. what the Paid plan would change, from this data
  const okFetch = fetches.filter((x) => x.outcome === "ok");
  const over = (lim) => okFetch.filter((x) => x.cpu > lim).length;
  console.log(`\n== 3g. successful fetch invocations above a CPU limit: >10 ms ${pct(over(10), okFetch.length)}, >30 ms ${pct(over(30), okFetch.length)}, >100 ms ${pct(over(100), okFetch.length)}, >1000 ms ${pct(over(1000), okFetch.length)}, >30000 ms ${pct(over(30000), okFetch.length)}; max ${Math.max(...okFetch.map((x) => x.cpu))} ms`);
  const totalCpu = inv.reduce((s, x) => s + x.cpu, 0), excess = inv.reduce((s, x) => s + Math.max(0, x.cpu - 10), 0), big = inv.filter((x) => x.cpu > 100);
  console.log(`total CPU ${totalCpu} ms over ${inv.length} invocations (mean ${(totalCpu / inv.length).toFixed(1)} ms); CPU above 10 ms per invocation: ${pct(excess, totalCpu)} of all CPU; invocations > 100 ms (mostly fresh isolates): ${big.length} (${pct(big.length, inv.length)}) using ${pct(big.reduce((s, x) => s + x.cpu, 0), totalCpu)} of all CPU`);
  // 3h. where the CPU goes
  const sumBy = (f) => { const m = {}; for (const x of inv) { const k = f(x); (m[k] ??= { n: 0, cpu: 0, killed: 0 }); m[k].n++; m[k].cpu += x.cpu; if (killed(x)) m[k].killed++; } return Object.entries(m).sort((a, b) => b[1].cpu - a[1].cpu); };
  console.log("\n== 3h. CPU by invocation type: type n cpu_ms share killed");
  for (const [k, m] of sumBy((x) => (x.type === "scheduled" ? `cron ${x.cron}` : "fetch"))) console.log(`${k.padEnd(16)} ${String(m.n).padStart(6)} ${String(m.cpu).padStart(9)} ${pct(m.cpu, totalCpu).padStart(6)} ${m.killed}`);
  console.log("top 12 routes by total CPU: route n cpu_ms share");
  for (const [k, m] of sumBy((x) => x.route).slice(0, 12)) console.log(`${k.slice(0, 50).padEnd(50)} ${String(m.n).padStart(6)} ${String(m.cpu).padStart(9)} ${pct(m.cpu, totalCpu).padStart(6)}`);
  const organic = fetches.filter((x) => x.ua === "browser" || x.ua === "verified bot" || x.ua === "other bot/monitor");
  console.log(`fetch from real browsers and bots only: ${organic.length}, killed ${organic.filter(killed).length} (${pct(organic.filter(killed).length, organic.length)}); fetch from test tools (headless, scripts, curl, other): ${fetches.length - organic.length}, killed ${fetches.filter(killed).length - organic.filter(killed).length}`);
  const perDay = inv.length / Math.max(1 / 24, (inv[inv.length - 1].t - inv[0].t) / (24 * H));
  console.log(`invocations per day in this window: ${perDay.toFixed(0)}; CPU ms per day: ${(totalCpu / Math.max(1 / 24, (inv[inv.length - 1].t - inv[0].t) / (24 * H))).toFixed(0)} (Paid plan includes 10 M requests and 30 M CPU ms per month)`);
}
