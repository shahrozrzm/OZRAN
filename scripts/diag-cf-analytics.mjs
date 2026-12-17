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

async function cronLogs() {
  // What the scheduled jobs report: the "[cron] <job> <status> <body>" lines the Worker logs after each job.
  // Bodies are counts and flags; they are redacted anyway, and only grouped totals are printed.
  const tf = { from: now - HOURS * H, to: now }, groups = new Map();
  let total = 0, offset;
  for (let page = 0; page < 40; page++) {
    const r = await tele({ queryId: "ozran-diag-cron", view: "events", timeframe: tf, limit: 2000, ...(offset ? { offset, offsetDirection: "next" } : {}),
      parameters: { needle: { value: "[cron]", matchCase: true }, filters: [{ key: "$metadata.type", operation: "neq", type: "string", value: "cf-worker-event" }] } });
    if (r.status !== 200) { console.log("telemetry:", r.status, errs(r.j)); break; }
    const evs = r.j?.result?.events?.events ?? [];
    if (page === 0 && evs[0]) console.log("log event shape:", JSON.stringify(shape(evs[0])).slice(0, 1500));
    for (const e of evs) {
      const msg = String(e.$metadata?.message ?? e.source?.message ?? (Array.isArray(e.source?.message) ? e.source.message.join(" ") : "") ?? "");
      const m = msg.match(/\[cron\] (\S+) (\d+) ?(.*)$/s);
      if (!m) continue;
      total++;
      const body = redact(m[3]).replace(/"requestId":"[^"]*"/g, '"requestId":"…"').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>").slice(0, 160);
      const k = `${m[1]} ${m[2]} ${body}`;
      groups.set(k, (groups.get(k) ?? 0) + 1);
    }
    if (evs.length < 2000) break;
    offset = evs[evs.length - 1]?.$metadata?.id;
    if (!offset) break;
  }
  console.log(`== [cron] log lines, last ${HOURS} h: ${total}`);
  const rows = [...groups.entries()].sort((a, b) => b[1] - a[1]);
  for (const [k, n] of rows.slice(0, 60)) console.log(String(n).padStart(6), k);
}

await (MODE === "trials" ? trials() : MODE === "cron" ? cronLogs() : MODE === "probe" ? probe() : import("./diag-cf-analytics-full.mjs").then((m) => m.run({ cf, gql, tele, redact, errs, ACC, NAME, now, H, HOURS })));
