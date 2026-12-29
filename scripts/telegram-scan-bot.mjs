/**
 * Run by the deployment (docs/TELEGRAM_SCAN_BOT.md).
 *   name              prints the bot's public user name
 *   connect <site>    checks the live answer, then points the bot at <site> and sets its command and descriptions
 * The key comes from TELEGRAM_SCAN_BOT_TOKEN and is never printed: errors show only Telegram's own description.
 */
import { readFileSync } from "node:fs";

const { TELEGRAM_SCAN_BOT_TOKEN: key = "", TELEGRAM_SCAN_SECRET: secret = "", TELEGRAM_SCAN_BOT: bot = "" } = process.env;
const [mode, site] = process.argv.slice(2);
const LOCALES = ["en", "fa", "ar", "es", "fr", "ru", "zh"];
const stop = (msg) => { console.error(`::error::Telegram scan bot: ${msg}`); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Three tries: a connection to Telegram that breaks once is common. What Telegram itself refuses is not repeated. */
async function api(method, body = {}, needed = true) {
  const failed = (msg) => (needed ? stop(msg) : console.log(`::warning::Telegram scan bot: ${msg}`));
  let r;
  for (let i = 0; i < 3 && !r; i++) {
    if (i) await sleep(3_000);
    r = await fetch(`https://api.telegram.org/bot${key.trim()}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) }).then((x) => x.json()).catch(() => null);
  }
  if (!r) return failed(`${method}: no answer from Telegram`);
  if (!r.ok) return failed(`${method}: ${r.error_code} ${r.description}`);
  return r.result;
}

if (mode === "name") {
  console.log((await api("getMe")).username);
} else if (mode === "connect") {
  const url = `${site}/api/telegram/scan-bot`;
  // The site must answer before Telegram is pointed at it. Nothing is sent to anybody: the answer comes back to us.
  const probe = { message: { message_id: 1, chat: { id: 1, type: "private" }, from: { id: 1, language_code: "en" }, text: "/scan DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" } };
  let last = "";
  for (let i = 0; i < 8; i++) {
    if (i) await sleep(8_000);
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(probe), signal: AbortSignal.timeout(40_000) });
      const text = (await r.json()).text ?? "";
      last = `${r.status} ${text.slice(0, 200)}`;
      if (r.ok && text.includes("<b>")) { console.log(`live answer:\n${text}`); last = ""; break; }
    } catch (e) { last = e.message; }
  }
  if (last) stop(`the site did not answer a test scan (${last})`);

  await api("setWebhook", { url, secret_token: secret, allowed_updates: ["message"], max_connections: 20 });
  for (const l of LOCALES) {
    const t = JSON.parse(readFileSync(new URL(`../src/messages/${l}.json`, import.meta.url), "utf8")).scanBot;
    const lang = l === "en" ? {} : { language_code: l }; // English is what every other language sees
    await api("setMyCommands", { commands: [{ command: "scan", description: t.command }], ...lang }, false);
    await api("setMyShortDescription", { short_description: t.about, ...lang }, false);
    await api("setMyDescription", { description: t.start.split("\n\n")[0].slice(0, 512), ...lang }, false);
  }
  const info = await api("getWebhookInfo");
  console.log(`@${bot} connected: ${info.url}, waiting ${info.pending_update_count}, last error: ${info.last_error_message ?? "none"}`);
} else stop("use: name | connect <site>");
