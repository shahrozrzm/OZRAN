/**
 * QA API probe (run against a LOCAL dev server and local database only; never production writes).
 * Signs in two throwaway users (A, B) with keypairs generated here (never stored), then checks access control, IDOR,
 * validation, CSRF, replay, rate limits and error hygiene. Writes JSON results.
 * Usage: npx tsx qa-audit/2026-12-10/api-probe.ts <baseUrl> <out.json>
 */
import nacl from "tweetnacl";
import bs58 from "bs58";
import fs from "node:fs";

const base = process.argv[2] ?? "http://localhost:3000";
const outFile = process.argv[3] ?? "api-results.json";
type R = { id: string; area: string; action: string; expected: string; actual: string; status: "PASS" | "FAIL" | "BLOCKED" | "INFO" };
const results: R[] = [];
const rec = (id: string, area: string, action: string, expected: string, actual: string, pass: boolean | "INFO" | "BLOCKED") =>
  results.push({ id, area, action, expected, actual, status: pass === "INFO" ? "INFO" : pass === "BLOCKED" ? "BLOCKED" : pass ? "PASS" : "FAIL" });

async function call(method: string, path: string, o: { cookie?: string; body?: unknown; origin?: string | null; headers?: Record<string, string>; raw?: string } = {}) {
  const headers: Record<string, string> = { ...(o.headers ?? {}) };
  if (o.origin !== null) headers.Origin = o.origin ?? base;
  if (o.cookie) headers.Cookie = o.cookie;
  if (o.body !== undefined || o.raw !== undefined) headers["Content-Type"] = "application/json";
  const t0 = Date.now();
  const res = await fetch(base + path, { method, headers, body: o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined), redirect: "manual" });
  const text = await res.text();
  let json: unknown = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, text, json: json as Record<string, unknown> | null, ms: Date.now() - t0, headers: res.headers };
}

async function login(kp = nacl.sign.keyPair()) {
  const address = bs58.encode(kp.publicKey);
  const c = await call("POST", "/api/auth/wallet/challenge", { body: { address } });
  const data = (c.json as { data: { message: string; nonce: string } }).data;
  const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(data.message), kp.secretKey));
  const v = await fetch(`${base}/api/auth/wallet/verify`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ address, nonce: data.nonce, signature }) });
  const cookie = v.headers.get("set-cookie")?.split(";")[0] ?? "";
  return { kp, address, cookie, setCookie: v.headers.get("set-cookie") ?? "", nonce: data.nonce, message: data.message, signature, verifyStatus: v.status };
}

const FAKE = "clxxxxxxxxxxxxxxxxxxxxxxx";
const ADDR = "So11111111111111111111111111111111111111112";

async function main() {
  // ---------------------------------------------------------------- AUTH
  const A = await login();
  rec("AUTH-01", "auth", "wallet challenge + valid signature", "200 and session cookie", `${A.verifyStatus} cookie=${A.cookie ? "set" : "missing"}`, A.verifyStatus === 200 && !!A.cookie);
  const flags = A.setCookie.toLowerCase();
  rec("AUTH-02", "auth", "session cookie attributes", "HttpOnly; SameSite=Lax/Strict; Secure in production", A.setCookie.replace(/=([^;]{6})[^;]*/, "=$1…"), flags.includes("httponly") && /samesite=(lax|strict)/.test(flags));
  const replay = await call("POST", "/api/auth/wallet/verify", { body: { address: A.address, nonce: A.nonce, signature: A.signature } });
  rec("AUTH-03", "auth", "replay the same signed challenge", "rejected (4xx)", `${replay.status}`, replay.status >= 400 && replay.status < 500);
  const kpX = nacl.sign.keyPair(); const addrX = bs58.encode(kpX.publicKey);
  const cx = (await call("POST", "/api/auth/wallet/challenge", { body: { address: addrX } })).json as { data: { message: string; nonce: string } };
  const badSig = bs58.encode(nacl.sign.detached(new TextEncoder().encode(cx.data.message + "x"), kpX.secretKey));
  const inv = await call("POST", "/api/auth/wallet/verify", { body: { address: addrX, nonce: cx.data.nonce, signature: badSig } });
  rec("AUTH-04", "auth", "signature over a different message", "401/400", `${inv.status}`, inv.status === 401 || inv.status === 400);
  const other = nacl.sign.keyPair();
  const wrongKey = bs58.encode(nacl.sign.detached(new TextEncoder().encode(cx.data.message), other.secretKey));
  const inv2 = await call("POST", "/api/auth/wallet/verify", { body: { address: addrX, nonce: cx.data.nonce, signature: wrongKey } });
  rec("AUTH-05", "auth", "signature by another key for this address", "401/400", `${inv2.status}`, inv2.status === 401 || inv2.status === 400);
  const garbage = await call("POST", "/api/auth/wallet/challenge", { body: { address: "not-an-address" } });
  rec("AUTH-06", "auth", "challenge for an invalid address", "400", `${garbage.status}`, garbage.status === 400);
  const sess = await call("GET", "/api/auth/session", { cookie: A.cookie });
  rec("AUTH-07", "auth", "GET /api/auth/session with cookie", "200, user present, no token hash or secrets", `${sess.status} keys=${Object.keys((sess.json?.data as object) ?? {}).join(",")}`, sess.status === 200 && !/tokenHash|secret|password/i.test(sess.text));
  const noSess = await call("GET", "/api/me");
  rec("AUTH-08", "auth", "GET /api/me without cookie", "401", `${noSess.status}`, noSess.status === 401);
  const forged = await call("GET", "/api/me", { cookie: "ozran_session=forged-token-value" });
  rec("AUTH-09", "auth", "GET /api/me with a forged cookie", "401", `${forged.status}`, forged.status === 401);
  // logout invalidates the server session
  const L = await login();
  await call("POST", "/api/auth/logout", { cookie: L.cookie });
  const after = await call("GET", "/api/me", { cookie: L.cookie });
  rec("AUTH-10", "auth", "reuse cookie after logout", "401 (session revoked server-side)", `${after.status}`, after.status === 401);
  const google = await call("GET", "/api/auth/google");
  rec("AUTH-11", "auth", "GET /api/auth/google (start OAuth)", "redirect to Google if configured, otherwise a clear error", `${google.status} ${google.headers.get("location")?.slice(0, 60) ?? google.text.slice(0, 120)}`, "INFO");
  const cb = await call("GET", "/api/auth/google/callback?code=x&state=forged");
  rec("AUTH-12", "auth", "Google callback with forged state", "rejected / redirected with error, no session", `${cb.status} set-cookie=${cb.headers.get("set-cookie") ? "yes" : "no"} loc=${cb.headers.get("location")?.slice(0, 80) ?? ""}`, !/ozran_session=[^;]{10}/.test(cb.headers.get("set-cookie") ?? ""));

  // ---------------------------------------------------------------- UNAUTHENTICATED ACCESS
  const inv0 = JSON.parse(fs.readFileSync("qa-audit/2026-12-10/inventory/inventory.json", "utf8")) as { apis: { route: string; methods: string[]; requireUser: boolean; permissions: string[] }[] };
  const fill = (r: string) => r.replace(/\[id\]/g, FAKE).replace(/\[address\]/g, ADDR).replace(/\[network\]/g, "devnet").replace(/\[name\]/g, "x.png");
  let n = 0;
  for (const a of inv0.apis) {
    if (!a.requireUser && a.permissions.length === 0) continue;
    for (const m of a.methods) {
      const r = await call(m, fill(a.route), { body: m === "GET" || m === "DELETE" ? undefined : {} });
      n++;
      rec(`UNAUTH-${String(n).padStart(3, "0")}`, "access", `${m} ${a.route} without session`, "401", `${r.status}`, r.status === 401);
    }
  }

  // ---------------------------------------------------------------- ADMIN APIs as a normal user
  n = 0;
  for (const a of inv0.apis.filter((x) => x.permissions.length)) {
    for (const m of a.methods) {
      const r = await call(m, fill(a.route), { cookie: A.cookie, body: m === "GET" || m === "DELETE" ? undefined : {} });
      n++;
      rec(`ADMINZ-${String(n).padStart(3, "0")}`, "authorization", `${m} ${a.route} as an ordinary user`, "403", `${r.status}`, r.status === 403);
    }
  }

  // ---------------------------------------------------------------- CSRF
  const csrf = await call("PATCH", "/api/me/profile", { cookie: A.cookie, origin: "https://evil.example", body: { displayName: "x" } });
  rec("CSRF-01", "csrf", "PATCH profile with a foreign Origin", "403", `${csrf.status}`, csrf.status === 403);
  const csrf2 = await call("PATCH", "/api/me/profile", { cookie: A.cookie, origin: null, headers: { "Sec-Fetch-Site": "cross-site" }, body: { displayName: "x" } });
  rec("CSRF-02", "csrf", "PATCH profile, no Origin, Sec-Fetch-Site: cross-site", "403", `${csrf2.status}`, csrf2.status === 403);
  const csrf3 = await call("PATCH", "/api/me/profile", { cookie: A.cookie, origin: null, body: { displayName: "QA no-origin" } });
  rec("CSRF-03", "csrf", "PATCH profile with cookie, no Origin, no Sec-Fetch-Site (non-browser client)", "documented: allowed (browsers always send one of the two on cross-site POST)", `${csrf3.status}`, "INFO");

  // ---------------------------------------------------------------- VALIDATION / XSS
  const bad = await call("PATCH", "/api/me/profile", { cookie: A.cookie, raw: "{not json" });
  rec("VAL-01", "validation", "malformed JSON body", "400 with a clear message", `${bad.status} ${bad.text.slice(0, 100)}`, bad.status === 400);
  const longName = await call("PATCH", "/api/me/profile", { cookie: A.cookie, body: { displayName: "x".repeat(500) } });
  rec("VAL-02", "validation", "displayName of 500 chars (limit 64)", "400", `${longName.status}`, longName.status === 400);
  const badUser = await call("PATCH", "/api/me/profile", { cookie: A.cookie, body: { username: "Ab<script>" } });
  rec("VAL-03", "validation", "username with markup", "400", `${badUser.status}`, badUser.status === 400);
  const xss = await call("PATCH", "/api/me/profile", { cookie: A.cookie, body: { displayName: "<img src=x onerror=alert(1)>" } });
  const me = await call("GET", "/api/me", { cookie: A.cookie });
  rec("XSS-01", "xss", "store <img onerror> in displayName", "rejected, or stored as text and never rendered as HTML (checked in browser separately)", `${xss.status} stored=${JSON.stringify((me.json?.data as { user?: { profile?: { displayName?: string } } })?.user?.profile?.displayName ?? me.text.match(/displayName":"([^"]*)/)?.[1] ?? "?").slice(0, 60)}`, "INFO");
  const badUrl = await call("PATCH", "/api/me/profile", { cookie: A.cookie, body: { avatarUrl: "javascript:alert(1)" } });
  rec("VAL-04", "validation", "avatarUrl = javascript: URL", "400", `${badUrl.status}`, badUrl.status === 400);
  const errShape = await call("GET", `/api/tokens/${FAKE}`, { cookie: A.cookie });
  rec("ERR-01", "error hygiene", "GET a missing token as owner-less user", "404 JSON, no stack trace", `${errShape.status} ${errShape.text.slice(0, 100)}`, errShape.status === 404 && !/at .*\(|stack/i.test(errShape.text));

  // ---------------------------------------------------------------- IDOR: B against A's resources
  const B = await login();
  const wl = await call("POST", "/api/watchlists", { cookie: A.cookie, body: { name: "QA A list" } });
  const wlId = ((wl.json?.data as { watchlist?: { id: string } })?.watchlist?.id) ?? (wl.text.match(/"id":"([^"]+)"/)?.[1] ?? "");
  rec("IDOR-00", "idor", "A creates a watchlist", "201/200", `${wl.status} id=${wlId ? "yes" : "no"}`, wl.status < 300 && !!wlId);
  if (wlId) {
    const r1 = await call("DELETE", `/api/watchlists/${wlId}`, { cookie: B.cookie });
    rec("IDOR-01", "idor", "B deletes A's watchlist", "403/404, list survives", `${r1.status}`, r1.status === 403 || r1.status === 404);
    const r2 = await call("POST", `/api/watchlists/${wlId}/items`, { cookie: B.cookie, body: { assetId: ADDR } });
    rec("IDOR-02", "idor", "B adds an item to A's watchlist", "403/404", `${r2.status}`, r2.status === 403 || r2.status === 404);
    const still = await call("GET", "/api/watchlists", { cookie: A.cookie });
    rec("IDOR-03", "idor", "A's watchlist still present", "present", still.text.includes(wlId) ? "present" : "missing", still.text.includes(wlId));
  }
  const al = await call("POST", "/api/price-alerts", { cookie: A.cookie, body: { assetId: ADDR, targetUsd: 1 } });
  const alId = al.text.match(/"id":"([^"]+)"/)?.[1] ?? "";
  rec("IDOR-04", "idor", "A creates a price alert", "2xx", `${al.status}`, al.status < 300);
  if (alId) { const r = await call("DELETE", `/api/price-alerts/${alId}`, { cookie: B.cookie }); rec("IDOR-05", "idor", "B deletes A's price alert", "403/404", `${r.status}`, r.status === 403 || r.status === 404); }
  const ww = await call("POST", "/api/watched-wallets", { cookie: A.cookie, body: { address: ADDR, label: "QA", notify: false } });
  const wwId = ww.text.match(/"id":"([^"]+)"/)?.[1] ?? "";
  if (wwId) {
    const r = await call("PATCH", `/api/watched-wallets/${wwId}`, { cookie: B.cookie, body: { label: "pwned" } });
    rec("IDOR-06", "idor", "B renames A's watched wallet", "403/404", `${r.status}`, r.status === 403 || r.status === 404);
  } else rec("IDOR-06", "idor", "B renames A's watched wallet", "403/404", `setup failed ${ww.status} ${ww.text.slice(0, 80)}`, "BLOCKED");
  const fo = await call("POST", "/api/copy-trade/follows", { cookie: A.cookie, body: { address: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", network: "devnet", label: "QA", sizing: "fixed", fixedLamports: "1000000", ratioBps: 100, maxLamports: "10000000", slippageBps: 100, copySells: false, enabled: true } });
  const foId = fo.text.match(/"id":"([^"]+)"/)?.[1] ?? "";
  rec("IDOR-07", "idor", "A follows a leader (devnet)", "2xx", `${fo.status} ${fo.status >= 300 ? fo.text.slice(0, 100) : ""}`, fo.status < 300);
  if (foId) { const r = await call("DELETE", `/api/copy-trade/follows/${foId}`, { cookie: B.cookie }); rec("IDOR-08", "idor", "B deletes A's follow", "403/404", `${r.status}`, r.status === 403 || r.status === 404); }
  const proj = await call("POST", "/api/projects", { cookie: A.cookie, body: { name: "QA Project", tokenName: "QA", tokenSymbol: "QA", network: "devnet", description: "QA audit project created on a local database only, never on production.", roadmap: [], team: [], tokenomics: [] } });
  const projId = proj.text.match(/"id":"([^"]+)"/)?.[1] ?? "";
  rec("IDOR-09", "idor", "A creates a draft project", "2xx", `${proj.status} ${proj.status >= 300 ? proj.text.slice(0, 120) : ""}`, proj.status < 300);
  if (projId) {
    const g = await call("GET", `/api/projects/${projId}`, { cookie: B.cookie });
    rec("IDOR-10", "idor", "B reads A's DRAFT project", "403/404 (drafts are private)", `${g.status}`, g.status === 403 || g.status === 404);
    const p = await call("PATCH", `/api/projects/${projId}`, { cookie: B.cookie, body: { name: "pwned", tokenName: "x", tokenSymbol: "x", network: "devnet", description: "x".repeat(50) } });
    rec("IDOR-11", "idor", "B edits A's project", "403/404", `${p.status}`, p.status === 403 || p.status === 404);
    const d = await call("DELETE", `/api/projects/${projId}`, { cookie: B.cookie });
    rec("IDOR-12", "idor", "B deletes A's project", "403/404", `${d.status}`, d.status === 403 || d.status === 404);
    const s = await call("POST", `/api/projects/${projId}/submit`, { cookie: B.cookie, body: {} });
    rec("IDOR-13", "idor", "B submits A's project for review", "403/404", `${s.status}`, s.status === 403 || s.status === 404);
    const u = await call("GET", `/api/projects/${projId}`);
    rec("IDOR-14", "idor", "anonymous reads A's DRAFT project", "401/403/404", `${u.status}`, [401, 403, 404].includes(u.status));
    const own = await call("PATCH", `/api/projects/${projId}`, { cookie: A.cookie, body: { name: "QA Project 2", tokenName: "QA", tokenSymbol: "QA", network: "devnet", description: "QA audit project created on a local database only, never on production.", tokenomics: [{ label: "a", percent: 50 }] } });
    rec("VAL-05", "validation", "tokenomics that do not total 100%", "400", `${own.status}`, own.status === 400);
  }
  const sessions = await call("GET", "/api/me/sessions", { cookie: A.cookie });
  const sid = sessions.text.match(/"id":"([^"]+)"/)?.[1] ?? "";
  if (sid) { const r = await call("DELETE", `/api/me/sessions/${sid}`, { cookie: B.cookie }); const ok = await call("GET", "/api/me", { cookie: A.cookie }); rec("IDOR-15", "idor", "B revokes A's session", "403/404 and A still signed in", `${r.status}, A=${ok.status}`, (r.status === 403 || r.status === 404) && ok.status === 200); }
  const ses = sessions.text;
  rec("DATA-01", "data exposure", "GET /api/me/sessions content", "no token or token hash", /tokenHash|"token"/.test(ses) ? "contains token fields" : "no token fields", !/tokenHash|"token"/.test(ses));

  // ---------------------------------------------------------------- RPC proxy / SSRF / uploads / cron
  const rpcBad = await call("POST", "/api/rpc/devnet", { body: { jsonrpc: "2.0", id: 1, method: "requestAirdrop", params: [ADDR, 1] } });
  rec("RPC-01", "rpc proxy", "requestAirdrop through the proxy", "refused (method allow-list)", `${rpcBad.status} ${rpcBad.text.slice(0, 80)}`, rpcBad.status >= 400);
  const rpcNet = await call("POST", "/api/rpc/http%3A%2F%2F169.254.169.254", { body: { jsonrpc: "2.0", id: 1, method: "getSlot" } });
  rec("SSRF-01", "ssrf", "RPC proxy with a URL as network", "400/404, no outbound call", `${rpcNet.status}`, rpcNet.status >= 400 && rpcNet.status < 500);
  const rpcOk = await call("POST", "/api/rpc/devnet", { body: { jsonrpc: "2.0", id: 1, method: "getSlot" } });
  rec("RPC-02", "rpc proxy", "getSlot through the proxy (devnet)", "200 with a slot", `${rpcOk.status} ${rpcOk.text.slice(0, 60)}`, rpcOk.status === 200);
  const cron1 = await call("POST", "/api/cron/copy-automation", { body: {} });
  const cron2 = await call("POST", "/api/cron/price-alerts", { headers: { Authorization: "Bearer guess" }, body: {} });
  rec("CRON-01", "cron", "cron endpoints without / with a wrong key", "401/403", `${cron1.status}, ${cron2.status}`, cron1.status >= 401 && cron1.status <= 404 && cron2.status >= 401 && cron2.status <= 404);
  const svg = new FormData(); svg.append("file", new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: "image/svg+xml" }), "x.svg");
  const up = await fetch(base + "/api/uploads", { method: "POST", headers: { Cookie: A.cookie, Origin: base }, body: svg });
  rec("UPLOAD-01", "uploads", "upload an SVG containing <script>", "rejected (SVG not accepted) or served with a safe content type", `${up.status} ${(await up.text()).slice(0, 100)}`, up.status >= 400);
  const fake = new FormData(); fake.append("file", new Blob(["#!/bin/sh\necho hi"], { type: "image/png" }), "x.png");
  const up2 = await fetch(base + "/api/uploads", { method: "POST", headers: { Cookie: A.cookie, Origin: base }, body: fake });
  rec("UPLOAD-02", "uploads", "upload a shell script labelled image/png", "rejected (content sniffing)", `${up2.status} ${(await up2.text()).slice(0, 100)}`, up2.status >= 400);
  const big = new FormData(); big.append("file", new Blob([new Uint8Array(12 * 1024 * 1024)], { type: "image/png" }), "big.png");
  const up3 = await fetch(base + "/api/uploads", { method: "POST", headers: { Cookie: A.cookie, Origin: base }, body: big });
  rec("UPLOAD-03", "uploads", "upload 12 MB", "413/400", `${up3.status}`, up3.status === 413 || up3.status === 400);
  const upAnon = await fetch(base + "/api/uploads", { method: "POST", headers: { Origin: base }, body: fake });
  rec("UPLOAD-04", "uploads", "upload without session", "401", `${upAnon.status}`, upAnon.status === 401);
  const trav = await call("GET", "/api/uploads/..%2F..%2F.env");
  rec("UPLOAD-05", "uploads", "path traversal in upload name", "400/404, never file content", `${trav.status} ${/DATABASE_URL|SECRET/.test(trav.text) ? "LEAK" : "no leak"}`, trav.status >= 400 && !/DATABASE_URL|SECRET/.test(trav.text));

  // ---------------------------------------------------------------- SQLi-style input (Prisma parameterises; check robust handling)
  const sq = await call("GET", `/api/market/search?q=${encodeURIComponent("' OR 1=1 --")}`);
  rec("SQLI-01", "injection", "search q = ' OR 1=1 --", "2xx/4xx, no 500, no DB error text", `${sq.status}`, sq.status < 500 && !/prisma|syntax error|SQL/i.test(sq.text));
  const sq2 = await call("GET", `/api/projects?search=${encodeURIComponent("'; DROP TABLE \"User\"; --")}`, { cookie: A.cookie });
  rec("SQLI-02", "injection", "projects search with SQL payload", "no 500, no DB error text", `${sq2.status}`, sq2.status < 500 && !/prisma|syntax error/i.test(sq2.text));

  // ---------------------------------------------------------------- Rate limiting
  const statuses: number[] = [];
  for (let i = 0; i < 40; i++) statuses.push((await call("POST", "/api/auth/wallet/challenge", { body: { address: ADDR }, headers: { "x-forwarded-for": "203.0.113.77" } })).status);
  const first429 = statuses.indexOf(429);
  rec("RL-01", "rate limit", "40 challenge requests from one IP", "429 before 40", first429 >= 0 ? `first 429 at request ${first429 + 1}` : `no 429 (${[...new Set(statuses)].join(",")})`, first429 >= 0);
  const errs: number[] = [];
  for (let i = 0; i < 40; i++) errs.push((await call("POST", "/api/errors", { body: { message: "qa", url: "/", digest: null }, headers: { "x-forwarded-for": "203.0.113.78" } })).status);
  rec("RL-02", "rate limit", "40 error reports from one IP", "429 before 40", errs.includes(429) ? `first 429 at ${errs.indexOf(429) + 1}` : `no 429 (${[...new Set(errs)].join(",")})`, errs.includes(429));

  // ---------------------------------------------------------------- trade endpoints on devnet deployment
  const sw = await call("POST", "/api/trade/swap", { body: {} });
  rec("TRADE-01", "trading", "POST /api/trade/swap with empty body", "4xx/503 with a clear message (no 500)", `${sw.status} ${sw.text.slice(0, 100)}`, sw.status < 500 || sw.status === 503);
  const q = await call("GET", `/api/trade/quote?inputMint=${ADDR}&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=1000000&slippageBps=50`);
  rec("TRADE-02", "trading", "GET /api/trade/quote SOL→USDC", "200 from Jupiter or a clear upstream error", `${q.status} ${q.text.slice(0, 100)}`, "INFO");

  fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
  const c = (s: string) => results.filter((r) => r.status === s).length;
  console.log(`total ${results.length}  PASS ${c("PASS")}  FAIL ${c("FAIL")}  INFO ${c("INFO")}  BLOCKED ${c("BLOCKED")}`);
  for (const r of results.filter((r) => r.status !== "PASS")) console.log(r.status, r.id, r.action, "=>", r.actual);
}
main().catch((e) => { console.error(e); process.exit(1); });
