// Read-only Cloudflare analytics for BUG-002 (error 1102). Used by .github/workflows/production-analytics.yml.
// Reads (never writes) two Cloudflare APIs with the existing deploy token:
//   - GraphQL Analytics (workersInvocationsAdaptive): requests, invocation status and CPU quantiles per day/version;
//   - Workers Logs query API (observability is enabled in wrangler.jsonc): per-invocation outcome, CPU and wall time.
// Prints ONLY aggregates: counts, quantiles, route patterns with ids and addresses replaced. No IPs, headers, bodies,
// query strings or tokens (this repository is public).
const TOKEN = process.env.CLOUDFLARE_API_TOKEN, ACC = process.env.CLOUDFLARE_ACCOUNT_ID, NAME = process.env.WORKER_NAME || "ozran";
const MODE = process.env.MODE || "probe";
if (!TOKEN || !ACC) { console.log("CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID not set"); process.exit(1); }
const now = Date.now(), H = 3600_000;
const HOURS = Math.min(168, Number(process.env.HOURS || 168));
const redact = (s) => String(s).replace(/https?:\/\/[^\s"]+/g, "<url>").replace(/[1-9A-HJ-NP-Za-km-z]{32,88}/g, "<addr>")
  .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, "<id>").replace(/\b[a-z0-9]{20,}\b/g, "<id>");
const cf = async (path, body) => {
  const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch { /* not json */ }
  return { status: r.status, j };
};
const errs = (j) => redact(JSON.stringify(j?.errors ?? j?.messages ?? j ?? "").slice(0, 600));
const shape = (v, d = 0) => {
  if (d > 4) return "…";
  if (Array.isArray(v)) return v.length ? [shape(v[0], d + 1), `(${v.length})`] : [];
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).slice(0, 25).map(([k, x]) => [k, shape(x, d + 1)]));
  return typeof v;
};

async function gql(query, variables) {
  const { status, j } = await cf("/graphql", { query, variables });
  if (status !== 200 || j?.errors?.length) return { error: `HTTP ${status} ${errs(j)}` };
  return { data: j.data };
}
const tele = (body) => cf(`/accounts/${ACC}/workers/observability/telemetry/query`, body);

async function probe() {
  console.log(`== window: last ${HOURS} h`);
  const s = await gql(`query($a:string){viewer{accounts(filter:{accountTag:$a}){settings{workersInvocationsAdaptive{maxDuration maxNumberOfFields maxPageSize notOlderThan enabled}}}}}`, { a: ACC });
  console.log("graphql settings:", s.error ?? JSON.stringify(s.data?.viewer?.accounts?.[0]?.settings));
  const from = new Date(now - 24 * H).toISOString(), to = new Date(now).toISOString();
  const q = await gql(`query($a:string,$n:string,$f:Time,$t:Time){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:50,filter:{scriptName:$n,datetime_geq:$f,datetime_leq:$t}){sum{requests errors subrequests cpuTimeUs wallTime} quantiles{cpuTimeP50 cpuTimeP90 cpuTimeP99 cpuTimeP999 wallTimeP50 wallTimeP99} dimensions{status}}}}}`, { a: ACC, n: NAME, f: from, t: to });
  console.log("graphql 24h by status:", q.error ?? JSON.stringify(q.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive, null, 1));
  const tf = { from: now - HOURS * H, to: now };
  const keys = await cf(`/accounts/${ACC}/workers/observability/telemetry/keys`, { timeframe: tf, limit: 500 });
  if (keys.status !== 200) console.log("telemetry keys:", keys.status, errs(keys.j));
  else console.log("telemetry keys:", JSON.stringify((keys.j?.result ?? []).map((k) => `${k.key}:${k.type}`).filter((k) => /^\$(workers|metadata)\./.test(k)).slice(0, 120)));
  for (const filt of [[], [{ key: "$metadata.type", operation: "eq", type: "string", value: "cf-worker-event" }]]) {
    const r = await tele({ queryId: "ozran-diag", view: "calculations", timeframe: tf, parameters: {
      calculations: [{ operator: "count" }, { operator: "p50", key: "$workers.cpuTimeMs", keyType: "number", alias: "cpu_p50" }, { operator: "p99", key: "$workers.cpuTimeMs", keyType: "number", alias: "cpu_p99" }, { operator: "max", key: "$workers.cpuTimeMs", keyType: "number", alias: "cpu_max" }],
      groupBys: [{ type: "string", value: "$workers.outcome" }, { type: "string", value: "$workers.eventType" }], filters: filt, limit: 30 } });
    if (r.status !== 200) { console.log(`telemetry calc (filters ${filt.length}):`, r.status, errs(r.j)); continue; }
    const c = r.j?.result?.calculations ?? [];
    console.log(`telemetry calc shape (filters ${filt.length}):`, JSON.stringify(shape(r.j?.result)).slice(0, 1500));
    for (const calc of c) console.log(" calc", calc.alias ?? calc.calculation, JSON.stringify((calc.aggregates ?? []).map((a) => [a.groups?.map((g) => g.value).join("/"), a.value ?? a.count])).slice(0, 800));
  }
  const ev = await tele({ queryId: "ozran-diag", view: "events", timeframe: tf, limit: 2, parameters: { filters: [{ key: "$workers.outcome", operation: "eq", type: "string", value: "exceededCpu" }] } });
  console.log("telemetry events (exceededCpu) shape:", ev.status, ev.status === 200 ? JSON.stringify(shape(ev.j?.result)).slice(0, 2500) : errs(ev.j));
}

async function trials() {
  // QA trial requests carry an x-qa-trial header (no user data); list their outcomes for the last TRIAL_MIN minutes.
  const mins = Number(process.env.TRIAL_MIN || 60), tf = { from: now - mins * 60000, to: now };
  const r = await tele({ queryId: "ozran-diag-trials", view: "events", timeframe: tf, limit: 500, parameters: { filters: [
    { key: "$metadata.type", operation: "eq", type: "string", value: "cf-worker-event" },
    { key: "$workers.event.request.headers.x-qa-trial", operation: "exists", type: "string" }] } });
  if (r.status !== 200) { console.log("telemetry:", r.status, errs(r.j)); return; }
  const rows = (r.j?.result?.events?.events ?? []).map((e) => ({ t: e.timestamp, tag: e.$workers?.event?.request?.headers?.["x-qa-trial"], outcome: e.$workers?.outcome, status: e.$workers?.event?.response?.status, cpu: e.$workers?.cpuTimeMs, wall: e.$workers?.wallTimeMs, ver: String(e.$workers?.scriptVersion?.id ?? "").slice(0, 8) }));
  rows.sort((a, b) => a.t - b.t);
  for (const x of rows) console.log(`${new Date(x.t).toISOString().slice(11, 23)} ${String(x.tag).padEnd(6)} ${String(x.outcome).padEnd(12)} status=${x.status ?? "-"} cpu=${x.cpu} wall=${x.wall} v=${x.ver}`);
  const by = {}; for (const x of rows) { const k = `${String(x.tag).split("-")[0]}:${x.outcome}:${x.status ?? "-"}`; by[k] = (by[k] ?? 0) + 1; }
  console.log("summary:", JSON.stringify(by));
}

async function pageEvents(queryId, tf, parameters, maxPages = 40) {
  const out = [];
  let offset;
  for (let page = 0; page < maxPages; page++) {
    const r = await tele({ queryId, view: "events", timeframe: tf, limit: 2000, ...(offset ? { offset, offsetDirection: "next" } : {}), parameters });
    if (r.status !== 200) { console.log("telemetry:", r.status, errs(r.j)); break; }
    const evs = r.j?.result?.events?.events ?? [];
    out.push(...evs);
    if (evs.length < 2000) break;
    offset = evs[evs.length - 1]?.$metadata?.id;
    if (!offset) break;
  }
  return out;
}

async function cronLogs() {
  // What the scheduled jobs do: every log line written during a scheduled invocation (grouped, redacted), which jobs
  // logged in each invocation, and each invocation's outcome and CPU. Only grouped totals are printed.
  const tf = { from: now - HOURS * H, to: now };
  const norm = (m) => redact(m).replace(/"requestId":"[^"]*"/g, '"requestId":"…"').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>").replace(/\b\d+(\.\d+)?\b/g, "N").slice(0, 150);
  const logs = await pageEvents("ozran-diag-cron", tf, { filters: [
    { key: "$metadata.type", operation: "neq", type: "string", value: "cf-worker-event" },
    { key: "$workers.eventType", operation: "eq", type: "string", value: "scheduled" }] });
  const inv = await pageEvents("ozran-diag-cron-inv", tf, { filters: [
    { key: "$metadata.type", operation: "eq", type: "string", value: "cf-worker-event" },
    { key: "$workers.eventType", operation: "eq", type: "string", value: "scheduled" }] });
  console.log(`== scheduled invocations, last ${HOURS} h: ${inv.length}; log lines: ${logs.length}`);
  const msgOf = (e) => String(e.$metadata?.message ?? e.source?.message ?? "");
  const groups = new Map(), perReq = new Map();
  for (const e of logs) {
    const msg = msgOf(e), cron = e.$workers?.event?.cron ?? "?";
    const m = msg.match(/^\[cron\] (\S+) (\d+)/);
    const k = `${cron} | ${m ? `[cron] ${m[1]} ${m[2]}` : norm(msg)}`;
    groups.set(k, (groups.get(k) ?? 0) + 1);
    const rid = e.$metadata?.requestId;
    if (rid) { if (!perReq.has(rid)) perReq.set(rid, new Set()); perReq.get(rid).add(m ? m[1] : "other"); }
  }
  console.log("-- log lines by cron and message (top 50):");
  for (const [k, n] of [...groups.entries()].sort((a, b) => b[1] - a[1]).slice(0, 50)) console.log(String(n).padStart(6), k);
  console.log("-- failed jobs and error lines, one by one (UTC, wall time of the invocation):");
  const wall = new Map(inv.map((e) => [e.$metadata?.requestId, e.$workers?.wallTimeMs]));
  for (const e of [...logs].sort((x, y) => x.timestamp - y.timestamp)) {
    const msg = msgOf(e), m = msg.match(/^\[cron\] (\S+) ([45]\d\d)/), err = String(e.source?.error ?? e.$metadata?.error ?? "");
    if (!m && (/^\[cron\]/.test(msg) || !/error|failed/i.test(msg))) continue;
    console.log(`  ${new Date(e.timestamp).toISOString().slice(5, 23)} ${m ? `${m[1]} ${m[2]}` : redact(`${msg} ${err}`).replace(/\s+/g, " ").slice(0, 220)} wall ${wall.get(e.$metadata?.requestId) ?? "?"}`);
  }
  const outcome = new Map(), combos = new Map(), cpuBands = new Map();
  const band = (c) => c < 10 ? "<10" : c < 25 ? "10-25" : c < 50 ? "25-50" : c < 100 ? "50-100" : c < 200 ? "100-200" : c < 400 ? "200-400" : "400+";
  for (const e of inv) {
    const cron = e.$workers?.event?.cron ?? "?", o = e.$workers?.outcome ?? "?", cpu = Number(e.$workers?.cpuTimeMs ?? 0);
    const rid = e.$metadata?.requestId;
    const jobs = rid && perReq.has(rid) ? [...perReq.get(rid)].sort().join("+") : "(no lines)";
    outcome.set(`${cron} | ${o}`, (outcome.get(`${cron} | ${o}`) ?? 0) + 1);
    combos.set(`${cron} | ${o} | ${jobs}`, (combos.get(`${cron} | ${o} | ${jobs}`) ?? 0) + 1);
    const bk = `${cron} | ${o === "ok" ? "ok" : "not ok"}`;
    if (!cpuBands.has(bk)) cpuBands.set(bk, {});
    const b = cpuBands.get(bk); b[band(cpu)] = (b[band(cpu)] ?? 0) + 1;
  }
  console.log("-- outcome by cron:"); for (const [k, n] of [...outcome.entries()].sort()) console.log(String(n).padStart(6), k);
  console.log("-- which jobs logged, per invocation (cron | outcome | jobs):");
  for (const [k, n] of [...combos.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(String(n).padStart(6), k);
  // Invocations where a job did not log: look for exception or error fields in the invocation record itself.
  const errVals = new Map();
  const walk = (v, path, out) => {
    if (v && typeof v === "object") { for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k, out); return; }
    if (/error|exception|reason|diagnostic/i.test(path)) out.push(`${path}=${norm(String(v))}`);
  };
  let shown = false;
  for (const e of inv) {
    const rid = e.$metadata?.requestId, jobs = rid && perReq.has(rid) ? [...perReq.get(rid)].sort().join("+") : "(no lines)";
    if (e.$workers?.event?.cron !== "* * * * *" || jobs === "copy-automation+webhooks") continue;
    if (!shown && jobs === "copy-automation") { console.log("invocation shape (copy-automation only):", JSON.stringify(shape(e)).slice(0, 2500)); shown = true; }
    const out = []; walk(e, "", out);
    const k = `${jobs} | ${e.$workers?.outcome} | ${out.join(" ; ").slice(0, 300) || "(no error fields)"}`;
    errVals.set(k, (errVals.get(k) ?? 0) + 1);
  }
  console.log("-- error fields in per-minute invocations without a webhooks line:");
  for (const [k, n] of [...errVals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(String(n).padStart(6), k);
  // CPU by the set of jobs that logged (ok invocations only): shows what one more in-process job request costs.
  const q = (arr, f) => arr.length ? arr[Math.min(arr.length - 1, Math.floor(f * arr.length))] : null;
  const byCombo = new Map();
  for (const e of inv) {
    if (e.$workers?.outcome !== "ok") continue;
    const rid = e.$metadata?.requestId, jobs = rid && perReq.has(rid) ? [...perReq.get(rid)].sort().join("+") : "(no lines)";
    const k = `${e.$workers?.event?.cron} | ${jobs}`;
    if (!byCombo.has(k)) byCombo.set(k, []);
    byCombo.get(k).push(Number(e.$workers?.cpuTimeMs ?? 0));
  }
  console.log("-- CPU ms by jobs (ok): n p10 p25 p50 p75 p90 mean");
  for (const [k, arr] of [...byCombo.entries()].sort()) {
    arr.sort((x, y) => x - y);
    console.log(k, arr.length, [0.1, 0.25, 0.5, 0.75, 0.9].map((f) => q(arr, f)).join(" "), Math.round(arr.reduce((x, y) => x + y, 0) / arr.length));
  }
  console.log("-- CPU bands (ms) by cron:"); for (const [k, b] of [...cpuBands.entries()].sort()) console.log(k, JSON.stringify(b));
}

// Read-only: every Worker script on the account and its Cron Triggers (the Free plan allows 5 per account).
async function schedules() {
  const get = async (path) => { const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, { headers: { authorization: `Bearer ${TOKEN}` } }); let j = null; try { j = await r.json(); } catch { /* not json */ } return { status: r.status, j }; };
  const list = await get(`/accounts/${ACC}/workers/scripts`);
  if (list.status !== 200) { console.log("scripts:", list.status, errs(list.j)); return; }
  let total = 0;
  for (const s of list.j?.result ?? []) {
    const r = await get(`/accounts/${ACC}/workers/scripts/${encodeURIComponent(s.id)}/schedules`);
    const crons = (r.j?.result?.schedules ?? []).map((x) => x.cron);
    total += crons.length;
    console.log(`script ${s.id}: ${r.status === 200 ? `${crons.length} cron trigger(s) ${JSON.stringify(crons)}` : `schedules ${r.status} ${errs(r.j)}`}`);
  }
  console.log(`scripts: ${(list.j?.result ?? []).length}; cron triggers on the account: ${total}`);
}

await (MODE === "schedules" ? schedules() : MODE === "errors" ? import("./diag-cf-analytics-errors.mjs").then((m) => m.run({ pageEvents, redact, now, H, HOURS })) : MODE === "market" ? import("./diag-cf-analytics-market.mjs").then((m) => m.run({ pageEvents, now, H, HOURS })) : MODE === "bot" ? import("./diag-cf-analytics-bot.mjs").then((m) => m.run({ pageEvents, now, H, HOURS })) : MODE === "signin" ? import("./diag-cf-analytics-signin.mjs").then((m) => m.run({ pageEvents, now, H, HOURS })) : MODE === "timeline" ? import("./diag-cf-analytics-timeline.mjs").then((m) => m.run({ gql, ACC, NAME, now, H, HOURS })) : MODE === "cronwork" ? import("./diag-cf-analytics-cronwork.mjs").then((m) => m.run({ pageEvents, redact, now, H, HOURS })) : MODE === "trials" ? trials() : MODE === "cron" ? cronLogs() : MODE === "coldstart" ? import("./diag-cf-coldstart.mjs").then((m) => m.run({ tele, errs, now, H, HOURS, shape })) : MODE === "probe" ? probe() : import("./diag-cf-analytics-full.mjs").then((m) => m.run({ cf, gql, tele, redact, errs, ACC, NAME, now, H, HOURS })));
