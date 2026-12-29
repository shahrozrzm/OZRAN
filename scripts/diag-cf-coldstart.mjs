// Read-only BUG-002 analysis: how much CPU a fresh isolate costs, compared with a warm one.
// A fresh isolate runs worker.ts's top level once, which logs "[startup] Next.js warm-up: …". Workers Logs attaches that
// line to the invocation that started the isolate (same $metadata.requestId), so every invocation is either "fresh"
// (it started an isolate) or "warm". Prints only aggregates (see diag-cf-analytics.mjs for the rules).
import { appendFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";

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
    console.log("no startup lines found with the filter: cannot classify fresh isolates directly; per-day analysis instead");
    perDay(inv, now);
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

// Per day and kind, kill clustering, and the share of heavy cron runs (a fresh isolate loads the route code: 150+ ms).
function perDay(inv, now) {
  const kindOf = (e) => {
    const w = e.$workers ?? {};
    // "cron slots": the monitor's and curve upkeep's own triggers (BUG-002 option 2), if deployed.
    if (w.eventType === "scheduled") return w.event?.cron === "* * * * *" ? "cron 1min" : w.event?.cron === "*/5 * * * *" ? "cron 5min" : "cron slots";
    const ua = String(w.event?.request?.headers?.["user-agent"] ?? "");
    if (w.event?.request?.cf?.verifiedBotCategory || /HeadlessChrome|Playwright|^node$|undici|node-fetch|axios|python|Go-http|^curl|wget|ozran-qa/i.test(ua) || !/Mozilla/.test(ua)) return "fetch tools/monitors";
    return "fetch browsers";
  };
  const days = new Map();
  for (const e of inv) {
    const d = new Date(e.timestamp).toISOString().slice(5, 10), k = kindOf(e);
    const key = `${d} ${k}`;
    const x = days.get(key) ?? { n: 0, killed: 0, cpu: [], heavy: 0, sum: 0 };
    x.n++;
    const o = e.$workers?.outcome, cpu = Number(e.$workers?.cpuTimeMs ?? 0);
    x.sum += cpu;
    if (/exceeded/.test(String(o))) x.killed++; else if (o === "ok") { x.cpu.push(cpu); if (cpu >= 150) x.heavy++; }
    days.set(key, x);
  }
  console.log("\n-- per day and kind: n | killed killed% | ok CPU p50 p90 | ok runs >= 150 ms (share) | CPU ms total (all outcomes)");
  for (const [k, x] of [...days].sort()) console.log(`${k.padEnd(28)} ${String(x.n).padStart(6)} | ${String(x.killed).padStart(4)} ${pct(x.killed, x.n).padStart(6)} | ${q(x.cpu, 0.5)} ${q(x.cpu, 0.9)} | ${x.heavy} (${pct(x.heavy, x.cpu.length)}) | ${Math.round(x.sum)}`);
  // Hourly view of the scheduled runs over the last 36 h (to line changes up with deploy times).
  const hours = new Map(), since = Date.now() - 36 * 3600_000;
  for (const e of inv) {
    if (e.timestamp < since) continue;
    const k = `${new Date(e.timestamp).toISOString().slice(5, 13)}h ${e.$workers?.eventType !== "scheduled" ? (kindOf(e) === "fetch browsers" ? "browser" : "tools") : kindOf(e).slice(5)}`;
    const x = hours.get(k) ?? { n: 0, killed: 0, cpu: [] };
    x.n++; if (/exceeded/.test(String(e.$workers?.outcome))) x.killed++; else if (e.$workers?.outcome === "ok") x.cpu.push(Number(e.$workers?.cpuTimeMs ?? 0));
    hours.set(k, x);
  }
  console.log("\n-- invocations per hour (UTC) and kind, last 36 h: n killed | ok CPU p25 p50 p90 | ok >= 150 ms");
  for (const [k, x] of [...hours].sort()) console.log(`${k.padEnd(18)} ${String(x.n).padStart(3)} ${String(x.killed).padStart(3)} | ${q(x.cpu, 0.25)} ${q(x.cpu, 0.5)} ${q(x.cpu, 0.9)} | ${x.cpu.filter((c) => c >= 150).length}`);
  // Kill clustering: is a cron run more likely to be killed right after a killed run?
  for (const cron of ["* * * * *", "*/5 * * * *"]) {
    const list = inv.filter((e) => e.$workers?.event?.cron === cron).sort((a, b) => a.timestamp - b.timestamp);
    let k = 0, kk = 0, prevK = 0, okThenK = 0, prevOk = 0;
    for (let i = 0; i < list.length; i++) {
      const killed = /exceeded/.test(String(list[i].$workers?.outcome));
      if (killed) k++;
      if (i) { const pk = /exceeded/.test(String(list[i - 1].$workers?.outcome)); if (pk) { prevK++; if (killed) kk++; } else { prevOk++; if (killed) okThenK++; } }
    }
    console.log(`cron ${cron}: ${list.length} runs, killed ${pct(k, list.length)} · P(killed | previous run killed) ${pct(kk, prevK)} (${kk}/${prevK}) · P(killed | previous ok) ${pct(okThenK, prevOk)} (${okThenK}/${prevOk})`);
  }
  // Fetch requests in the 3 minutes after a killed cron run vs other times (do cron kills spill over to users?).
  const cronKills = inv.filter((e) => e.$workers?.eventType === "scheduled" && /exceeded/.test(String(e.$workers?.outcome))).map((e) => e.timestamp).sort((a, b) => a - b);
  const near = (t) => { let lo = 0, hi = cronKills.length; while (lo < hi) { const m = (lo + hi) >> 1; if (cronKills[m] < t) lo = m + 1; else hi = m; } return (lo > 0 && t - cronKills[lo - 1] <= 180000) || (lo < cronKills.length && cronKills[lo] - t <= 180000); };
  let nN = 0, kN = 0, nF = 0, kF = 0;
  for (const e of inv) { if (e.$workers?.eventType === "scheduled") continue; const killed = /exceeded/.test(String(e.$workers?.outcome)); if (near(e.timestamp)) { nN++; if (killed) kN++; } else { nF++; if (killed) kF++; } }
  console.log(`fetch within 3 min of a killed cron run: ${nN} requests, killed ${pct(kN, nN)} · other fetch: ${nF}, killed ${pct(kF, nF)}`);
  // Killed invocations: at what CPU were they stopped?
  const kc = inv.filter((e) => /exceeded/.test(String(e.$workers?.outcome))).map((e) => Number(e.$workers?.cpuTimeMs ?? 0));
  const bands = { "<=10": 0, "11-15": 0, "16-50": 0, "51-200": 0, ">200": 0 };
  for (const c of kc) bands[c <= 10 ? "<=10" : c <= 15 ? "11-15" : c <= 50 ? "16-50" : c <= 200 ? "51-200" : ">200"]++;
  console.log("CPU at which killed invocations stopped (ms):", JSON.stringify(bands));
  // Average size of one invocation log event (for the Workers Logs ingestion estimate).
  const sz = inv.slice(0, 2000).reduce((a, e) => a + JSON.stringify(e).length, 0) / Math.max(1, Math.min(2000, inv.length));
  console.log(`average invocation event size: ${Math.round(sz)} bytes (JSON as returned by the query API; ingestion size may differ)`);
  guardRails(inv, now, kindOf);
  const visitorLines = visitorSummary(inv, now - 24 * 3600_000, now, kindOf);
  console.log(`\n${visitorLines.join("\n")}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\`\`\`\n${visitorLines.join("\n")}\n\`\`\`\n`);
}

// Guard rails for the Free-plan test period (docs/BUG002_FINAL_REPORT.md §5), over the last 24 h of the window.
// Switch to the Paid plan when real-browser kills are above 1 % or more than 2 five-minute runs in a row are killed.
// Tester reports are the third condition; they are not in the logs. Prints counts and route shapes only (no IP, no UA).
function guardRails(inv, now, kindOf) {
  const killed = (e) => /exceeded/.test(String(e.$workers?.outcome));
  const last = inv.filter((e) => e.timestamp >= now - 24 * 3600_000);
  const by = {};
  for (const e of last) { const x = (by[kindOf(e)] ??= { n: 0, k: 0 }); x.n++; if (killed(e)) x.k++; }
  // Longest run of killed runs, per 5-minute-family trigger (the 5-minute trigger and, if deployed, each slot trigger).
  let longest = 0, endedAt = 0, longestCron = "";
  const family = [...new Set(last.filter((x) => x.$workers?.eventType === "scheduled" && x.$workers?.event?.cron !== "* * * * *").map((x) => x.$workers?.event?.cron))];
  for (const cron of family) {
    let streak = 0;
    for (const e of last.filter((x) => x.$workers?.event?.cron === cron).sort((a, b) => a.timestamp - b.timestamp)) {
      if (!killed(e)) { streak = 0; continue; }
      if (++streak > longest) { longest = streak; endedAt = e.timestamp; longestCron = cron; }
    }
  }
  const routes = new Map();
  for (const e of last) {
    if (kindOf(e) !== "fetch browsers" || !killed(e)) continue;
    const p = (() => { try { return new URL(e.$workers?.event?.request?.url ?? "").pathname; } catch { return ""; } })();
    routes.set(route(p), (routes.get(route(p)) ?? 0) + 1);
  }
  const from = new Date(now - 24 * 3600_000).toISOString().slice(0, 16), to = new Date(now).toISOString().slice(0, 16);
  const lines = [`-- guard rails (Free plan test period), ${from} → ${to} UTC`];
  for (const k of ["fetch browsers", "fetch tools/monitors", "cron 1min", "cron 5min", ...(by["cron slots"] ? ["cron slots"] : [])]) {
    const x = by[k] ?? { n: 0, k: 0 };
    lines.push(`${k.padEnd(22)} ${String(x.n).padStart(6)} invocations, killed ${x.k} (${pct(x.k, x.n)})`);
  }
  lines.push(`longest run of killed 5-minute jobs: ${longest}${longest ? ` (trigger "${longestCron}", ended ${new Date(endedAt).toISOString().slice(0, 16)} UTC)` : ""}`);
  if (routes.size) lines.push(`real-browser kills by route: ${JSON.stringify(Object.fromEntries([...routes].sort((a, b) => b[1] - a[1])))}`);
  const br = by["fetch browsers"] ?? { n: 0, k: 0 }, reasons = [];
  if (br.n && br.k / br.n > 0.01) reasons.push(`real-browser kills ${pct(br.k, br.n)} > 1 %${br.n < 100 ? ` (small sample: ${br.n} requests)` : ""}`);
  if (longest > 2) reasons.push(`${longest} killed 5-minute runs in a row > 2`);
  lines.push(reasons.length ? `GUARD RAILS: THRESHOLD CROSSED: ${reasons.join("; ")}` : "GUARD RAILS: OK (no log threshold crossed; tester reports are checked separately)");
  console.log(`\n${lines.join("\n")}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\`\`\`\n${lines.join("\n")}\n\`\`\`\n`);
}

// Visitors over [from, to): real-browser requests only (kindOf "fetch browsers"). A visitor is one network address,
// turned into a SHA-256 hash with a random salt made for this run only. The address, the hash and the salt are never
// printed, written or kept: only counts leave this function, so two runs cannot be linked to each other.
// Limits: several people behind one address count as one; one person on two networks (phone data, VPN) counts as two;
// a test run with a desktop or phone browser profile looks like a real browser and is counted too.
export function visitorSummary(inv, from, to, kindOf, salt = randomBytes(32)) {
  const VISIT_GAP = 30 * 60_000;
  const id = (ip) => createHash("sha256").update(salt).update(String(ip)).digest("base64url");
  const times = new Map(), hourly = new Map();
  let requests = 0, noAddress = 0, pageLoads = 0;
  for (const e of inv) {
    if (e.timestamp < from || e.timestamp >= to || kindOf(e) !== "fetch browsers") continue;
    requests++;
    const req = e.$workers?.event?.request ?? {}, h = req.headers ?? {};
    const path = (() => { try { return new URL(req.url ?? "").pathname; } catch { return ""; } })();
    const mode = String(h["sec-fetch-mode"] ?? "");
    if ((req.method ?? "GET") === "GET" && !path.startsWith("/api/") && (mode ? mode === "navigate" : /text\/html/.test(String(h.accept ?? "")))) pageLoads++;
    const ip = h["cf-connecting-ip"] ?? h["x-real-ip"];
    if (!ip) { noAddress++; continue; }
    const v = id(ip);
    (times.get(v) ?? times.set(v, []).get(v)).push(e.timestamp);
    const hour = `${new Date(e.timestamp).toISOString().slice(5, 13)}h`;
    (hourly.get(hour) ?? hourly.set(hour, new Set()).get(hour)).add(v);
  }
  let visits = 0;
  for (const list of times.values()) {
    list.sort((a, b) => a - b);
    visits += 1 + list.slice(1).filter((t, i) => t - list[i] > VISIT_GAP).length;
  }
  const span = `${new Date(from).toISOString().slice(0, 16)} → ${new Date(to).toISOString().slice(0, 16)} UTC`;
  const lines = [`-- visitors (real browsers only; counts only, no address is printed or kept), ${span}`];
  lines.push(`unique visitors: ${times.size} · visits (a new visit after 30 min without requests): ${visits} · full page loads: ${pageLoads} · requests: ${requests}${noAddress ? ` (${noAddress} without an address, not counted as visitors)` : ""}`);
  const hours = [...hourly].sort(([a], [b]) => a.localeCompare(b)).map(([k, set]) => `${k} ${set.size}`);
  lines.push(`visitors per hour (UTC): ${hours.length ? hours.join(", ") : "none"}`);
  lines.push("note: a visitor is one network address; a test run with a desktop or phone browser profile is counted as a visitor too");
  return lines;
}
