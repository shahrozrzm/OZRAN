// Summarises `wrangler tail --format json` output for the read-only production diagnostics workflow.
// Prints ONLY aggregates: outcomes, CPU and wall time per route prefix, response status codes, exception names with
// short redacted messages, and the Worker's own startup log line. No full URLs, query strings, IPs, headers or bodies
// (this repository is public). Grouped by Worker version, so one tail that spans a deploy shows before and after.
import { readFileSync } from "node:fs";

const src = readFileSync(process.argv[2] ?? "/tmp/tail.jsonl", "utf8");
// wrangler prints pretty (multi-line) JSON objects back to back: split them by brace depth.
const objs = [];
for (let i = 0, d = 0, st = -1, str = false, esc = false; i < src.length; i++) {
  const c = src[i];
  if (str) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') str = false; continue; }
  if (c === '"') { str = true; continue; }
  if (c === "{") { if (d === 0) st = i; d++; } else if (c === "}") { d--; if (d === 0 && st >= 0) { objs.push(src.slice(st, i + 1)); st = -1; } }
}
const redact = (s, n) => String(s).replace(/https?:\/\/\S+/g, "<url>").replace(/postgres(ql)?:\/\/\S+/g, "<db>")
  .replace(/[1-9A-HJ-NP-Za-km-z]{32,88}/g, "<addr>").replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, "<id>").slice(0, n);
const routeOf = (u) => new URL(u).pathname.replace(/\/[^/]*\d[^/]*/g, "/:id").split("/").slice(0, 6).join("/");
const stat = (a) => {
  const s = [...a].sort((x, y) => x - y), q = (f) => s[Math.min(s.length - 1, Math.floor(f * s.length))];
  return { n: s.length, p50: q(0.5), p90: q(0.9), max: s[s.length - 1], over10ms: s.filter((v) => v > 10).length };
};
const inc = (o, k) => (o[k] = (o[k] || 0) + 1);

const events = [];
let fields = "";
for (const l of objs) { try { const e = JSON.parse(l); events.push(e); if (!fields) fields = Object.keys(e).join(","); } catch { /* partial */ } }
events.sort((a, b) => (a.eventTimestamp ?? 0) - (b.eventTimestamp ?? 0));
console.log("event fields:", fields);
console.log("events:", events.length);

const byVersion = new Map();
for (const e of events) {
  const v = String(e.scriptVersion?.id ?? "unknown").slice(0, 8);
  if (!byVersion.has(v)) byVersion.set(v, []);
  byVersion.get(v).push(e);
}

for (const [v, list] of byVersion) {
  const first = new Date(list[0].eventTimestamp ?? 0).toISOString(), last = new Date(list[list.length - 1].eventTimestamp ?? 0).toISOString();
  console.log(`\n===== version ${v}: ${list.length} events, ${first} .. ${last}`);
  const out = {}, status = {}, exc = {}, logs = {}, startup = {}, cpu = {}, wall = {}, allCpu = [];
  const firsts = [], failed = [];
  const t0 = list[0].eventTimestamp ?? 0;
  for (const e of list) {
    const kind = e.event?.cron ? "cron" : e.event?.request ? "fetch" : e.event ? "other" : "unknown";
    inc(out, `${kind}:${e.outcome}`);
    for (const x of e.exceptions || []) inc(exc, `${x.name}: ${redact(x.message, 140)}`);
    for (const lg of e.logs || []) {
      let raw = (lg.message || []).map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ");
      if (raw.includes("[startup]")) { inc(startup, redact(raw, 300)); continue; }
      if (lg.level !== "error" && lg.level !== "warn") continue;
      try { const j = JSON.parse(raw); if (j && j.error) raw = `${j.msg || ""} ${j.path || ""} :: ${j.error}`; } catch { /* plain text */ }
      inc(logs, `${lg.level}: ${redact(raw, 300)}`);
    }
    if (typeof e.cpuTime === "number") allCpu.push(e.cpuTime);
    if (e.event?.request?.url) {
      const p = `${e.event.request.method ?? "GET"} ${routeOf(e.event.request.url)}`;
      inc(status, `${p} ${e.event.response?.status ?? "-"} ${e.outcome}`);
      if (typeof e.cpuTime === "number") (cpu[p] ||= []).push(e.cpuTime);
      if (typeof e.wallTime === "number") (wall[p] ||= []).push(e.wallTime);
      if (e.outcome !== "ok" || (e.event.response?.status ?? 0) >= 500) failed.push(`+${Math.round(((e.eventTimestamp ?? 0) - t0) / 1000)}s ${p} -> ${e.event.response?.status ?? "-"} ${e.outcome} cpu=${e.cpuTime}ms wall=${e.wallTime}ms`);
      if (firsts.length < 15) firsts.push(`${new Date(e.eventTimestamp).toISOString().slice(11, 19)} ${p} -> ${e.event.response?.status ?? "-"} ${e.outcome} cpu=${e.cpuTime}ms wall=${e.wallTime}ms`);
    }
  }
  if (allCpu.length) console.log("cpu ms (all events):", JSON.stringify(stat(allCpu)));
  console.log("outcomes:", JSON.stringify(out));
  console.log("first fetch events of this version (fresh isolates come first):\n  " + firsts.join("\n  "));
  const top = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1].length - a[1].length).slice(0, 25).map(([k, a]) => [k, stat(a)]));
  console.log("cpu ms by route:", JSON.stringify(top(cpu), null, 1));
  console.log("wall ms by route:", JSON.stringify(top(wall), null, 1));
  console.log("status by route:", JSON.stringify(Object.fromEntries(Object.entries(status).sort((a, b) => b[1] - a[1]).slice(0, 40)), null, 1));
  console.log(`failed requests (not ok or 5xx): ${failed.length}` + (failed.length ? "\n  " + failed.slice(0, 60).join("\n  ") : ""));
  console.log("exceptions:", JSON.stringify(exc, null, 1));
  console.log("startup logs:", JSON.stringify(startup, null, 1));
  console.log("error/warn logs (redacted):", JSON.stringify(Object.fromEntries(Object.entries(logs).sort((a, b) => b[1] - a[1]).slice(0, 25)), null, 1));
}
