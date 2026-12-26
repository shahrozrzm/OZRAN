// Read-only: every fetch invocation that ended in 5xx or was killed, the invocations just around it, and the error lines the
// Worker wrote. Prints times, route patterns, status, outcome, CPU, wall time and redacted messages. No addresses, headers,
// query strings, user agents, bodies or cookies (this repository is public).
const route = (p) => String(p || "").split("?")[0].replace(/[1-9A-HJ-NP-Za-km-z]{32,88}/g, ":addr").replace(/\/[^/]*\d[^/]*/g, "/:id").slice(0, 60);
export async function run({ pageEvents, redact, now, H, HOURS }) {
  const tf = { from: now - HOURS * H, to: now };
  const [inv, logs] = [await pageEvents("ozran-diag-err-inv", tf, { filters: [
    { key: "$metadata.type", operation: "eq", type: "string", value: "cf-worker-event" }, { key: "$workers.eventType", operation: "eq", type: "string", value: "fetch" }] }),
  await pageEvents("ozran-diag-err-log", tf, { filters: [
    { key: "$metadata.type", operation: "neq", type: "string", value: "cf-worker-event" }, { key: "$workers.eventType", operation: "eq", type: "string", value: "fetch" }] })];
  const rows = inv.map((e) => { const w = e.$workers ?? {}, r = w.event?.request ?? {}; return { t: e.timestamp, id: e.$metadata?.requestId, route: route(r.path ?? (r.url ? new URL(r.url).pathname : "")), status: w.event?.response?.status, outcome: w.outcome, cpu: w.cpuTimeMs, wall: w.wallTimeMs }; }).sort((a, b) => a.t - b.t);
  const bad = (x) => x.outcome !== "ok" && x.outcome !== "canceled" || x.status >= 500;
  const near = new Set(); rows.forEach((x, i) => { if (bad(x)) for (let k = i - 3; k <= i + 3; k++) near.add(k); });
  const byReq = new Map();
  for (const l of logs) { const id = l.$metadata?.requestId, m = redact(String(l.$metadata?.message ?? l.source?.message ?? l.$metadata?.error ?? "")).replace(/\d{1,3}(\.\d{1,3}){3}/g, "<ip>").replace(/\S+@\S+/g, "<mail>"); if (id && m) byReq.set(id, [...(byReq.get(id) ?? []), m.slice(0, 700)]); }
  console.log(`== ${rows.length} requests, ${rows.filter(bad).length} failed; around each failure (UTC, route, status, outcome, cpu, wall):`);
  const shown = new Map();
  rows.forEach((x, i) => { if (!near.has(i) || near.size > 400 && !bad(x)) return;
    console.log(`${bad(x) ? "!!" : "  "} ${new Date(x.t).toISOString().slice(5, 23)} ${x.route.padEnd(42)} ${x.status ?? "-"} ${x.outcome} ${x.cpu} ${x.wall}`);
    if (bad(x)) for (const m of byReq.get(x.id) ?? []) shown.set(m.replace(/"(requestId|time)":"[^"]*",?/g, ""), (shown.get(m.replace(/"(requestId|time)":"[^"]*",?/g, "")) ?? 0) + 1); });
  console.log("-- lines written by the failed requests:"); for (const [m, n] of [...shown].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(String(n).padStart(4), m);
}
