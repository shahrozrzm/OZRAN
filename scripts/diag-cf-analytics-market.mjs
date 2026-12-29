// Read-only (BUG-019): how often provider-backed API routes answer 502 in real traffic, from existing Workers Logs.
// Same rules as diag-cf-analytics.mjs: aggregates only; no IPs, headers, query strings, bodies or tokens are printed;
// route patterns have ids and addresses replaced; nothing is written anywhere. It sends no request to the site.
//
// What it shows:
//   1. every API route with any 5xx in the window: requests and status counts, split real browsers vs test tools;
//   2. for 502s: hour, Worker version, wall time (a 429 retry adds at least 500 ms), and whether the same URL (compared
//      in memory, never printed) was requested shortly before (a burst of identical requests).
const route = (p) => String(p || "").replace(/\/(en|zh|es|ar|fa|ru)(?=\/|$)/, "/:locale").replace(/[1-9A-HJ-NP-Za-km-z]{32,88}/g, ":addr").replace(/\/[^/]*\d[^/]*/g, "/:id").split("/").slice(0, 6).join("/") || "/";
const uaClass = (ua, bot) => {
  if (bot) return "bot";
  ua = String(ua || "");
  if (/HeadlessChrome|Playwright/i.test(ua) || /^node$|undici|node-fetch|axios|python|Go-http|okhttp|^curl|wget/i.test(ua) || !ua) return "tool";
  if (/bot|crawl|spider|slurp|preview|monitor|uptime/i.test(ua)) return "bot";
  if (/Mozilla/.test(ua)) return "browser";
  return "tool";
};
const q = (a, f) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(f * s.length))]; };

export async function run({ pageEvents, now, H, HOURS }) {
  const tf = { from: now - HOURS * H, to: now };
  const evs = await pageEvents("ozran-diag-market", tf, { filters: [{ key: "$metadata.type", operation: "eq", type: "string", value: "cf-worker-event" }] }, 80);
  const rows = [];
  for (const e of evs) {
    const w = e.$workers ?? {};
    const req = w.event?.request;
    if (!req || w.eventType !== "fetch") continue;
    let path = String(req.path ?? ""), url = String(req.url ?? "");
    if (!path && url) { try { path = new URL(url).pathname; } catch { /* not a URL */ } }
    if (!path.startsWith("/api/")) continue;
    rows.push({ t: e.timestamp, path, url, route: `${req.method ?? "GET"} ${route(path)}`, status: w.event?.response?.status, outcome: w.outcome,
      wall: w.wallTimeMs ?? 0, ver: String(w.scriptVersion?.id ?? "").slice(0, 8), ua: uaClass(req.headers?.["user-agent"], req.cf?.verifiedBotCategory),
      qa: !!req.headers?.["x-qa-trial"] });
  }
  // The Jupiter key: how often it was refused or used up, so that the keyless address was asked instead (status and path only).
  try {
    const notes = await pageEvents("ozran-diag-jupkey", tf, { filters: [{ key: "$metadata.type", operation: "eq", type: "string", value: "cf-worker" }] }, 40);
    const n = new Map(); let read = 0;
    for (const e of notes) {
      read++;
      const m = /\[jupiter\] (\d{3}) with the API key on (\/[a-z0-9/]{1,40})/i.exec(JSON.stringify(e.source ?? e.$metadata?.message ?? ""));
      if (m) n.set(`${m[1]} ${m[2]}`, (n.get(`${m[1]} ${m[2]}`) ?? 0) + 1);
    }
    console.log(`== Jupiter key: log lines read ${read}; asked again without the key: ${JSON.stringify(Object.fromEntries(n))}`);
  } catch (e) { console.log("== Jupiter key: log lines could not be read:", String(e?.message ?? e).slice(0, 160)); }
  const money = new Map();
  for (const r of rows) if (/^\/api\/(trade|tokens\/prepare|tokens\/creations|vaults|rpc\/mainnet)/.test(r.path)) { const x = money.get(r.route) ?? {}; const st = String(r.status ?? r.outcome); x[st] = (x[st] ?? 0) + 1; money.set(r.route, x); }
  console.log("== money routes, all statuses:"); for (const [k, x] of money) console.log(`${k.padEnd(42)} ${JSON.stringify(x)}`);
  rows.sort((a, b) => a.t - b.t);
  // When each one ran, to tell a person's trade from our own unsigned checks. Time, route, status, kind of client only.
  console.log("== swaps, records, orders and creations, one by one (UTC):");
  for (const r of rows) if (/^\/api\/(trade\/(swap|record|limit|dca|history)|tokens\/prepare|tokens\/creations|vaults)/.test(r.path)) console.log(`  ${new Date(r.t).toISOString().slice(5, 19)} ${r.route.padEnd(40)} ${r.status ?? r.outcome} ${r.ua}`);
  console.log(`== API fetch invocations read: ${rows.length} (window ${HOURS} h)`);
  if (!rows.length) return;
  console.log(`covered: ${new Date(rows[0].t).toISOString()} .. ${new Date(rows[rows.length - 1].t).toISOString()}`);
  const qa = rows.filter((r) => r.qa).length;
  if (qa) console.log(`QA trial requests (x-qa-trial header) left out: ${qa}`);
  const real = rows.filter((r) => !r.qa);

  // 1. Routes with any 5xx.
  const byRoute = new Map();
  for (const r of real) {
    const x = byRoute.get(r.route) ?? { n: 0, browser: 0, s: {}, sb: {} };
    x.n++; if (r.ua === "browser") x.browser++;
    const k = String(r.status ?? r.outcome);
    x.s[k] = (x.s[k] ?? 0) + 1;
    if (r.ua === "browser") x.sb[k] = (x.sb[k] ?? 0) + 1;
    byRoute.set(r.route, x);
  }
  console.log("\n== 1. API routes with any 5xx: route | requests (from browsers) | statuses, all | statuses, browsers only");
  for (const [k, x] of [...byRoute].sort((a, b) => b[1].n - a[1].n)) {
    if (!Object.keys(x.s).some((s) => /^5/.test(s))) continue;
    console.log(`${k.padEnd(42)} ${String(x.n).padStart(5)} (${x.browser}) | ${JSON.stringify(x.s)} | ${JSON.stringify(x.sb)}`);
  }
  const market = real.filter((r) => r.path.startsWith("/api/market/"));
  const m502 = market.filter((r) => r.status === 502);
  console.log(`\nmarket routes: ${market.length} requests, ${m502.length} answered 502 (${market.length ? ((100 * m502.length) / market.length).toFixed(2) : "-"}%); from browsers: ${market.filter((r) => r.ua === "browser").length} requests, ${m502.filter((r) => r.ua === "browser").length} 502`);

  // 2. The 502s in detail.
  const all502 = real.filter((r) => r.status === 502);
  console.log(`\n== 2. every 502 on an API route: ${all502.length}`);
  const hour = new Map(), ver = new Map();
  for (const r of all502) {
    const h = new Date(r.t).toISOString().slice(0, 13);
    hour.set(h, (hour.get(h) ?? 0) + 1);
    ver.set(r.ver, (ver.get(r.ver) ?? 0) + 1);
  }
  console.log("by hour (UTC):", JSON.stringify(Object.fromEntries(hour)));
  console.log("by Worker version:", JSON.stringify(Object.fromEntries(ver)));
  const walls = all502.map((r) => r.wall);
  console.log(`wall ms of 502s: p50 ${q(walls, 0.5)} p90 ${q(walls, 0.9)} max ${walls.length ? Math.max(...walls) : "-"}; at least 500 ms (a 429 retry ran): ${walls.filter((w) => w >= 500).length}`);
  const okWalls = market.filter((r) => r.status === 200).map((r) => r.wall);
  console.log(`wall ms of 200s on market routes: p50 ${q(okWalls, 0.5)} p90 ${q(okWalls, 0.9)}; at least 500 ms: ${okWalls.filter((w) => w >= 500).length} of ${okWalls.length}`);
  // Burst check: was the same URL (query included; compared in memory only) requested in the 3 s before?
  const lastByUrl = new Map();
  let burst = 0, burstAny = 0;
  const prevAny = [];
  for (const r of real) {
    if (r.status === 502) {
      const p = lastByUrl.get(r.url);
      if (p !== undefined && r.t - p <= 3000) burst++;
      if (prevAny.some((t) => r.t - t <= 3000 && r.t - t >= 0)) burstAny++;
    }
    if (r.path.startsWith("/api/market/")) { lastByUrl.set(r.url, r.t); prevAny.push(r.t); if (prevAny.length > 50) prevAny.shift(); }
  }
  console.log(`502s with the same URL requested in the 3 s before: ${burst}; with any market request in the 3 s before: ${burstAny}`);
  // 3. Before and after a cut time (default: the 429-retry deploy, 2026-12-17 16:33 UTC), and per day.
  const cut = Date.parse(process.env.MARKET_CUT || "2026-12-17T16:33:00Z");
  const side = (a) => {
    const m = a.filter((r) => r.path.startsWith("/api/market/"));
    const s = m.filter((r) => r.path === "/api/market/search");
    const b = m.filter((r) => r.ua === "browser");
    const any502 = a.filter((r) => r.status === 502).length;
    return `market ${m.length} (502: ${m.filter((r) => r.status === 502).length}); search ${s.length} (502: ${s.filter((r) => r.status === 502).length}); market from browsers ${b.length} (502: ${b.filter((r) => r.status === 502).length}); 502 on any API route: ${any502}; hours ${(a.length ? (a[a.length - 1].t - a[0].t) / H : 0).toFixed(1)}`;
  };
  console.log(`\n== 3. before / after ${new Date(cut).toISOString()}`);
  console.log("before:", side(real.filter((r) => r.t < cut)));
  console.log("after: ", side(real.filter((r) => r.t >= cut)));
  const day = new Map();
  for (const r of real) {
    if (!r.path.startsWith("/api/market/")) continue;
    const d = new Date(r.t).toISOString().slice(0, 10);
    const x = day.get(d) ?? { n: 0, e: 0, search: 0, browser: 0 };
    x.n++; if (r.status === 502) x.e++; if (r.path === "/api/market/search") x.search++; if (r.ua === "browser") x.browser++;
    day.set(d, x);
  }
  console.log("market per day (UTC): day requests 502 search browser");
  for (const [d, x] of day) console.log(`${d} ${String(x.n).padStart(5)} ${String(x.e).padStart(4)} ${String(x.search).padStart(5)} ${String(x.browser).padStart(5)}`);
  const mr = new Map();
  for (const r of real.filter((x) => x.path.startsWith("/api/market/") && x.t >= cut)) { const k = r.route; const x = mr.get(k) ?? {}; const st = String(r.status ?? r.outcome); x[st] = (x[st] ?? 0) + 1; mr.set(k, x); }
  console.log("market routes after the cut, all statuses:");
  for (const [k, x] of mr) console.log(`${k.padEnd(42)} ${JSON.stringify(x)}`);

  // Each 502 on its own line: time, route, client class, wall, version (no URL, no query).
  console.log("\nlist (time UTC, route, client, wall ms, version):");
  for (const r of all502.slice(-80)) console.log(`${new Date(r.t).toISOString().slice(5, 19)} ${r.route.padEnd(36)} ${r.ua.padEnd(7)} ${String(r.wall).padStart(5)} ${r.ver}`);
}
