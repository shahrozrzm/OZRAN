// Production health check for the scheduled "Uptime monitor" workflow. Read-only: it only sends GET requests.
// Exits 1 (GitHub then emails the repository owner about the failed run) when the site or a critical dependency is down,
// or when the live fee treasury differs from PLATFORM_FEE_TREASURY. Prints no secrets: it uses none.
const BASE = (process.env.SITE_URL || "https://ozran.nova-eb45ca.workers.dev").replace(/\/$/, "");
const TREASURY = process.env.PLATFORM_FEE_TREASURY || "";
const MAINNET_RPC = "https://api.mainnet-beta.solana.com";
const RENT_EXEMPT_MIN = 890_880;
const CRITICAL = ["database", "storage", "rpcDevnet", "rpcMainnet"];

async function get(path, timeoutMs = 20_000) {
  const res = await fetch(BASE + path, { signal: AbortSignal.timeout(timeoutMs), headers: { "user-agent": "ozran-uptime-monitor" } });
  return res;
}

export async function runChecks() {
  const problems = [], warnings = [], lines = [];
  for (const page of ["/", "/fa/app/trade"]) {
    try { const r = await get(page); lines.push(`${page}: HTTP ${r.status}`); if (r.status !== 200) problems.push(`${page} returned HTTP ${r.status}`); }
    catch (e) { problems.push(`${page} unreachable: ${e.message}`); }
  }
  try {
    const r = await get("/api/status");
    const body = await r.json();
    for (const c of body?.data?.checks ?? []) {
      lines.push(`status ${c.key}: ${c.state}${c.detail && c.state !== "operational" ? ` (${c.detail})` : ""}`);
      if (c.key.startsWith("copyExecutor")) {
        // Copy-trading executor (only listed while automation is on): it pays fees from its own SOL.
        const sol = /^\d+$/.test(c.detail ?? "") ? `${Number(c.detail) / 1e9} SOL` : c.detail ?? "unknown";
        if (c.state === "down") problems.push(`${c.key}: the executor cannot pay fees (${sol}); copy trading has stopped sending trades. Top it up.`);
        else if (c.state === "degraded") warnings.push(`${c.key}: executor balance is low (${sol}); top it up soon`);
        continue;
      }
      if (c.state === "down") (CRITICAL.includes(c.key) ? problems : warnings).push(`${c.key} is down${c.detail ? `: ${c.detail}` : ""}`);
    }
    for (const k of CRITICAL) if (!(body?.data?.checks ?? []).some((c) => c.key === k)) problems.push(`status check "${k}" missing`);
  } catch (e) { problems.push(`/api/status failed: ${e.message}`); }
  for (const network of ["mainnet", "devnet"]) {
    try {
      const body = await (await get(`/api/trade/fee?network=${network}`)).json();
      const fee = body?.data?.fee, reason = body?.data?.status?.reason;
      lines.push(`fee ${network}: ${fee ? `${fee.bps} bps -> ${fee.treasury}` : "none"} (${reason})`);
      if (!fee) warnings.push(`${network} swap fee is off (${reason})`);
      else if (TREASURY && fee.treasury !== TREASURY) problems.push(`${network} swap fee goes to ${fee.treasury}, not PLATFORM_FEE_TREASURY ${TREASURY}`);
    } catch (e) { problems.push(`fee check (${network}) failed: ${e.message}`); }
  }
  if (TREASURY) {
    try {
      const r = await fetch(MAINNET_RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: [TREASURY] }), signal: AbortSignal.timeout(15_000) });
      const lamports = (await r.json())?.result?.value;
      if (typeof lamports === "number") {
        lines.push(`mainnet treasury balance: ${lamports / 1e9} SOL`);
        if (lamports < RENT_EXEMPT_MIN) warnings.push(`Mainnet treasury holds ${lamports / 1e9} SOL; swap fees under 0.00089088 SOL are skipped until it is funded`);
      }
    } catch { /* a public RPC hiccup is not a site problem */ }
  }
  return { problems, warnings, lines };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let result = await runChecks();
  if (result.problems.length) {
    console.log("Problems found; checking again in 60 s to rule out a blip:", result.problems);
    await new Promise((r) => setTimeout(r, 60_000));
    result = await runChecks();
  }
  for (const l of result.lines) console.log(l);
  for (const w of result.warnings) console.log(`::warning::${w}`);
  for (const p of result.problems) console.log(`::error::${p}`);
  process.exit(result.problems.length ? 1 : 0);
}
