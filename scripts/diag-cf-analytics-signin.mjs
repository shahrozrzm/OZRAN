// Read-only: where wallet sign-in stops for real visitors, from existing Workers Logs. Prints only time, page or route,
// status, kind of device and, for Phantom's return page, the NAMES of the parameters and Phantom's numeric error code.
// Never printed: IP addresses, user agents, wallet addresses, parameter values, cookies, tokens. Sends nothing to the site.
const device = (ua, bot) => {
  ua = String(ua || "");
  if (bot || /bot|crawl|spider|slurp|preview|monitor|uptime/i.test(ua)) return "bot";
  if (/HeadlessChrome|Playwright|ozran-qa/i.test(ua) || !/Mozilla/.test(ua)) return "tool";
  const os = /iPhone|iPad|iPod/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : "desktop";
  const app = /Phantom/i.test(ua) ? "Phantom-app" : /Telegram|Instagram|FBAN|FBAV|Line\//i.test(ua) ? "in-app" : /; wv\)/.test(ua) ? "webview" : /SamsungBrowser/.test(ua) ? "Samsung" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /CriOS|Chrome/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "other";
  return `${os}/${app}`;
};
const clean = (p) => p.replace(/[1-9A-HJ-NP-Za-km-z]{32,88}/g, ":addr").split("/").slice(0, 7).join("/");
export async function run({ pageEvents, now, H, HOURS }) {
  const evs = await pageEvents("ozran-diag-signin", { from: now - HOURS * H, to: now }, { filters: [{ key: "$metadata.type", operation: "eq", type: "string", value: "cf-worker-event" }] }, 80);
  const rows = [];
  // Same browser or not? Each different browser text gets a letter (A, B, …); the text itself is never printed. An iPhone's
  // home-screen app sends no "Version/", Safari does. `site`/`mode`/`dest`: how the page was opened (Sec-Fetch headers).
  const letters = new Map(); const letter = (ua) => { if (!letters.has(ua)) letters.set(ua, String.fromCharCode(65 + (letters.size % 26))); return letters.get(ua); };
  for (const e of evs) {
    const w = e.$workers ?? {}; const req = w.event?.request;
    if (!req || w.eventType !== "fetch") continue;
    let u; try { u = new URL(String(req.url ?? ""), "https://x.invalid"); } catch { continue; }
    const path = String(req.path || u.pathname);
    const d = device(req.headers?.["user-agent"], req.cf?.verifiedBotCategory);
    if (d === "bot" || d === "tool") continue;
    const search = new URLSearchParams(u.search || (typeof req.search === "string" ? req.search : ""));
    const names = /auth\/phantom/.test(path) ? [...new Set([...search.keys()].map((k) => (/^(step|data|nonce|phantom_encryption_public_key|errorCode|errorMessage)$/.test(k) ? k : "other")))].join(",") : "";
    const code = /auth\/phantom/.test(path) ? (search.get("errorCode") ?? "").replace(/[^-\d]/g, "").slice(0, 8) : "";
    // Phantom's own error sentence (public text from the wallet). Long letter-and-digit runs, which could be ids, are cut.
    const msg = code ? (search.get("errorMessage") ?? "").replace(/[A-Za-z0-9]{24,}/g, "…").replace(/[^\w .,:'()…-]/g, " ").slice(0, 160) : "";
    rows.push({ t: e.timestamp, m: req.method ?? "GET", p: clean(path), s: w.event?.response?.status ?? w.outcome, o: w.outcome, d, names, code, msg, b: `${letter(String(req.headers?.["user-agent"] || ""))}${/Version\//.test(req.headers?.["user-agent"] || "") ? "+Version" : "-noVersion"}${/Safari\//.test(req.headers?.["user-agent"] || "") ? "+Safari" : "-noSafari"}`, f: ["site", "mode", "dest"].map((k) => String(req.headers?.[`sec-fetch-${k}`] ?? "?").slice(0, 14)).join("/"), v: String(w.scriptVersion?.id ?? "").slice(0, 8), c: [req.headers?.["if-none-match"] ? "has-etag" : "", req.headers?.["cache-control"] ? `cc=${String(req.headers["cache-control"]).slice(0, 12)}` : "", req.headers?.referer ? `ref=${clean(new URL(String(req.headers.referer), "https://x.invalid").pathname)}` : ""].filter(Boolean).join(" ") });
  }
  rows.sort((a, b) => a.t - b.t);
  console.log(`== real visitors: ${rows.length} requests, last ${HOURS} h`);
  const by = {}; for (const r of rows) by[r.d] = (by[r.d] ?? 0) + 1; console.log("devices", JSON.stringify(by));
  // A page that asks for files of an earlier release (BUG-041): all that browser asked for, to the millisecond.
  const lost = rows.filter((r) => /\/_next\/static\//.test(r.p) && Number(r.s) === 404);
  console.log(`-- missing files of a page: ${lost.length} requests`);
  for (const d of new Set(lost.map((r) => r.b + r.d))) {
    const of = lost.filter((r) => r.b + r.d === d); const [from, to] = [of[0].t - 60_000, of.at(-1).t + 120_000];
    for (const r of rows.filter((x) => x.b + x.d === d && x.t >= from && x.t <= to).slice(0, 60)) console.log("  lost", new Date(r.t).toISOString().slice(11, 23), r.d, r.m, r.p, r.s, r.f, r.c, r.v);
  }
  const pick = rows.length <= 80 ? rows : rows.filter((r) => /Phantom-app/.test(r.d) || /auth|second-factor|csp-report|client-error|errors/.test(r.p) || !r.p.startsWith("/api/") || Number(r.s) >= 400 || r.o !== "ok");
  for (const r of pick.slice(-160)) console.log(new Date(r.t).toISOString().slice(5, 19), r.d.padEnd(18), r.m, r.p, r.s, r.o === "ok" ? "" : r.o, r.names && `[${r.names}]`, r.code && `errorCode=${r.code} "${r.msg}"`, r.b, r.f, r.v);
}
