// Production health check for the scheduled "Uptime monitor" workflow. Read-only: it only sends GET requests.
// Exits 1 (GitHub then emails the repository owner about the failed run) when the site or a critical dependency is down,
// or when the live fee treasury differs from PLATFORM_FEE_TREASURY. Tells the owner on Telegram when the two TELEGRAM_*
// secrets are set. Prints no secrets.
const BASE = (process.env.SITE_URL || "https://ozran.nova-eb45ca.workers.dev").replace(/\/$/, "");
const TREASURY = process.env.PLATFORM_FEE_TREASURY || "";
const MAINNET_RPC = "https://api.mainnet-beta.solana.com";
/** The minimum balance of a plain account, when the network does not answer (it was lowered to 329,600 in 2026). */
const RENT_MIN_FALLBACK = 890_880;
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
      const ask = async (method, params) => (await (await fetch(MAINNET_RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(15_000) })).json())?.result;
      const lamports = (await ask("getBalance", [TREASURY]))?.value;
      const answer = lamports < RENT_MIN_FALLBACK ? await ask("getMinimumBalanceForRentExemption", [0]).catch(() => null) : null;
      const min = typeof answer === "number" ? answer : RENT_MIN_FALLBACK;
      if (typeof lamports === "number") {
        lines.push(`mainnet treasury balance: ${lamports / 1e9} SOL`);
        if (lamports < min) warnings.push(`Mainnet treasury holds ${lamports / 1e9} SOL; swap fees under ${min / 1e9} SOL are skipped until it is funded`);
      }
    } catch { /* a public RPC hiccup is not a site problem */ }
  }
  return { problems, warnings, lines };
}

/** The Telegram text for this run, or null when there is nothing to tell. `before` is the conclusion of the last run. */
export function telegramText({ problems }, before, at = new Date()) {
  const time = `at: ${at.toISOString().slice(0, 16)}Z\n${BASE}`;
  if (problems.length) return `🔴 OZRAN: ${problems.length} problem(s)\n${problems.slice(0, 8).map((p) => `- ${p.slice(0, 200)}`).join("\n")}\n${time}`;
  return before === "failure" ? `🟢 OZRAN works again\n${time}` : null;
}

/**
 * Sends to the owner's chat, in up to three attempts: a single one was lost to a network error on 2026-12-24. Never throws
 * and never prints an error's message: the address contains the bot's token. Only its name and code are told.
 */
export async function sendTelegram(text, token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID, waitMs = 5_000) {
  if (!token || !chat) return "not set";
  let state = "";
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, waitMs));
    try {
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
      });
      if (r.ok) return "sent";
      state = `refused (HTTP ${r.status})`;
      if (r.status < 500 && r.status !== 429) return state; // wrong token or chat: trying again changes nothing
    } catch (e) { state = `failed (${e.name}, ${e.cause?.code ?? e.cause?.name ?? "no code"})`; }
  }
  return state;
}

if (import.meta.url === `file://${process.argv[1]}` && process.env.TEST_MESSAGE === "true") {
  const state = await sendTelegram("🔵 OZRAN: test message. Alerts reach this chat.");
  console.log(`Telegram: ${state}`);
  process.exit(state === "sent" ? 0 : 1);
} else if (import.meta.url === `file://${process.argv[1]}`) {
  let result = await runChecks();
  if (result.problems.length) {
    console.log("Problems found; checking again in 60 s to rule out a blip:", result.problems);
    await new Promise((r) => setTimeout(r, 60_000));
    result = await runChecks();
  }
  for (const l of result.lines) console.log(l);
  for (const w of result.warnings) console.log(`::warning::${w}`);
  for (const p of result.problems) console.log(`::error::${p}`);
  const text = telegramText(result, process.env.LAST_CONCLUSION);
  // A message that did not arrive fails the run too: it shows in GitHub, and the next run tells the owner again.
  let lost = false;
  if (text) {
    const state = await sendTelegram(text);
    lost = state !== "sent" && state !== "not set";
    console.log(lost ? `::error::Telegram message not delivered: ${state}` : `Telegram: ${state}`);
  }
  process.exit(result.problems.length || lost ? 1 : 0);
}
