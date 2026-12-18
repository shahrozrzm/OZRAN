// Read-only (BUG-002): separates isolate start-up CPU from the jobs' own work in scheduled invocations.
// Same rules as diag-cf-analytics.mjs: aggregates only; ids, addresses, URLs replaced; nothing written anywhere.
//
// Method. Workers Logs give each invocation's CPU, but not whether it ran in a new isolate. Two read-only signals:
//   1. Job result vs CPU: each job logs "[cron] <job> <status> <first 200 chars of its response>". Runs whose result is
//      the same (non-zero numbers replaced by N, zeros kept, so "did nothing" stays distinct from "did work") did the same
//      work. If such runs still fall into two CPU groups, the difference is not the job's work.
//   2. First invocations of each Worker version: a new version always starts in new isolates, so its first invocations
//      are known cold starts.
export async function run({ pageEvents, redact, now, H, HOURS }) {
  const tf = { from: now - HOURS * H, to: now };
  const inv = await pageEvents("ozran-diag-cronwork-inv", tf, { filters: [{ key: "$metadata.type", operation: "eq", type: "string", value: "cf-worker-event" }] }, 60);
  const logs = await pageEvents("ozran-diag-cronwork-logs", tf, { filters: [
    { key: "$metadata.type", operation: "neq", type: "string", value: "cf-worker-event" },
    { key: "$workers.eventType", operation: "eq", type: "string", value: "scheduled" }] });
  const q = (a, f) => (a.length ? a[Math.min(a.length - 1, Math.floor(f * a.length))] : null);
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const HIGH = 150; // ms; the gap between the two groups (see the histograms printed below)
  const norm = (s) => redact(s).replace(/\b[1-9]\d*(\.\d+)?\b/g, "N").replace(/\s+/g, " ").slice(0, 140);
  const results = new Map(); // requestId -> [{ job, result }]
  for (const e of logs) {
    const msg = String(e.$metadata?.message ?? e.source?.message ?? "");
    const m = msg.match(/^\[cron\] (\S+) (\d+) ?([\s\S]*)$/);
    const rid = e.$metadata?.requestId;
    if (!m || !rid) continue;
    if (!results.has(rid)) results.set(rid, []);
    results.get(rid).push({ job: m[1], result: `${m[2]} ${norm(m[3])}` });
  }
  const sched = [], all = [];
  for (const e of inv) {
    const w = e.$workers ?? {};
    if (typeof w.cpuTimeMs !== "number") continue;
    const x = { t: e.timestamp, type: w.eventType, cron: w.event?.cron, outcome: w.outcome, cpu: w.cpuTimeMs, wall: w.wallTimeMs ?? 0, ver: String(w.scriptVersion?.id ?? "").slice(0, 8), rid: e.$metadata?.requestId,
      path: String(w.event?.request?.path ?? (w.event?.request?.url ? new URL(w.event.request.url).pathname : "")) };
    all.push(x);
    if (x.type === "scheduled") sched.push(x);
  }
  all.sort((a, b) => a.t - b.t);
  console.log(`== scheduled invocations, last ${HOURS} h: ${sched.length} (all invocations read: ${all.length}); job result lines: ${logs.length}`);

  console.log(`\n-- 1. CPU histogram per trigger (ok runs; 25 ms bins, count). A gap between two groups shows two populations.`);
  const byCron = new Map();
  for (const x of sched) { if (!byCron.has(x.cron)) byCron.set(x.cron, []); byCron.get(x.cron).push(x); }
  for (const [cron, xs] of [...byCron].sort()) {
    const h = new Map();
    for (const x of xs) if (x.outcome === "ok") { const b = Math.min(1000, Math.floor(x.cpu / 25) * 25); h.set(b, (h.get(b) ?? 0) + 1); }
    console.log(`${cron}: ${[...h].sort((a, b) => a[0] - b[0]).map(([b, n]) => `${b}:${n}`).join(" ")}`);
  }

  console.log(`\n-- 2. Per trigger: runs under ${HIGH} ms vs at or above (ok runs). share = part of the trigger's total CPU spent in the high group`);
  console.log("trigger | n | low: n p50 mean | high: n p50 mean | high share of CPU | killed");
  for (const [cron, xs] of [...byCron].sort()) {
    const ok = xs.filter((x) => x.outcome === "ok");
    const lo = ok.filter((x) => x.cpu < HIGH).map((x) => x.cpu).sort((a, b) => a - b), hi = ok.filter((x) => x.cpu >= HIGH).map((x) => x.cpu).sort((a, b) => a - b);
    const tot = sum(lo) + sum(hi);
    console.log(`${cron} | ${xs.length} | ${lo.length} ${q(lo, 0.5)} ${lo.length ? Math.round(sum(lo) / lo.length) : "-"} | ${hi.length} ${q(hi, 0.5)} ${hi.length ? Math.round(sum(hi) / hi.length) : "-"} | ${tot ? ((100 * sum(hi)) / tot).toFixed(0) : "-"}% | ${xs.length - ok.length}`);
  }

  console.log(`\n-- 3. Same job result, two CPU groups? (ok runs of a trigger that logged exactly one job; result: status + response, non-zero numbers = N)`);
  console.log("trigger | job | result | n | low n p50 | high n p50");
  const groups = new Map();
  for (const x of sched) {
    if (x.outcome !== "ok") continue;
    const r = results.get(x.rid) ?? [];
    if (r.length !== 1) continue;
    const k = `${x.cron} | ${r[0].job} | ${r[0].result}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(x.cpu);
  }
  for (const [k, a] of [...groups].sort((a, b) => b[1].length - a[1].length).slice(0, 30)) {
    const lo = a.filter((c) => c < HIGH).sort((x, y) => x - y), hi = a.filter((c) => c >= HIGH).sort((x, y) => x - y);
    console.log(`${k} | ${a.length} | ${lo.length} ${q(lo, 0.5)} | ${hi.length} ${q(hi, 0.5)}`);
  }
  // The every-minute trigger logs two jobs; group by the pair of results.
  const pair = new Map();
  for (const x of sched) {
    if (x.outcome !== "ok" || x.cron !== "* * * * *") continue;
    const r = (results.get(x.rid) ?? []).sort((a, b) => a.job.localeCompare(b.job));
    const k = r.map((y) => `${y.job}=${y.result}`).join(" + ") || "(no lines)";
    if (!pair.has(k)) pair.set(k, []);
    pair.get(k).push(x.cpu);
  }
  console.log("\n* * * * * | results of both jobs | n | low n p50 | high n p50");
  for (const [k, a] of [...pair].sort((a, b) => b[1].length - a[1].length).slice(0, 12)) {
    const lo = a.filter((c) => c < HIGH).sort((x, y) => x - y), hi = a.filter((c) => c >= HIGH).sort((x, y) => x - y);
    console.log(`${k} | ${a.length} | ${lo.length} ${q(lo, 0.5)} | ${hi.length} ${q(hi, 0.5)}`);
  }

  console.log("\n-- 4. Known cold starts: the first 3 invocations of each Worker version in the window (a new version always runs in new isolates)");
  const seen = new Map();
  for (const x of all) {
    const n = seen.get(x.ver) ?? 0;
    if (n === 0 && x === all[0]) { seen.set(x.ver, 99); continue; } // the version live at the window's start did not start here
    if (n >= 3) continue;
    seen.set(x.ver, n + 1);
    const what = x.type === "scheduled" ? `cron ${x.cron}` : `${x.type} ${redact(x.path).replace(/\/[^/]*\d[^/]*/g, "/:id").slice(0, 40)}`;
    console.log(`${new Date(x.t).toISOString().slice(0, 19)} v=${x.ver} #${n + 1} ${what} outcome=${x.outcome} cpu=${x.cpu} wall=${x.wall}`);
  }
  console.log("\n-- 5. First scheduled invocation of each trigger after each version appeared (cold unless a fetch already started an isolate on the same machine)");
  const firstSeen = new Map(), firstSched = new Map();
  for (const x of all) { if (!firstSeen.has(x.ver)) firstSeen.set(x.ver, x.t); }
  for (const x of [...sched].sort((a, b) => a.t - b.t)) {
    const k = `${x.ver} ${x.cron}`;
    if (firstSched.has(k) || x.t === all[0].t) continue;
    firstSched.set(k, x);
  }
  for (const [k, x] of [...firstSched].sort((a, b) => a[1].t - b[1].t)) {
    if (firstSeen.get(x.ver) === all[0].t) continue;
    console.log(`${new Date(x.t).toISOString().slice(0, 19)} v=${x.ver} ${x.cron} outcome=${x.outcome} cpu=${x.cpu} (${Math.round((x.t - firstSeen.get(x.ver)) / 1000)} s after the version's first invocation)`);
  }
}
