import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { ApiError, Errors, fail, logEvent, route } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { readBody } from "@/lib/server/read-body";
import { cached } from "@/lib/market/cache";
import { scanCard } from "@/lib/scan-share";
import { OFFICIAL_LINKS } from "@/lib/site-content";
import { NotAMintError, scanToken } from "@/lib/solana/scan-token";
import { peekWallet } from "@/lib/solana/scan-wallet";
import { formatNumber } from "@/lib/utils";
import { answer, botLocale, groupButton, plain, readMessage, scanButton, scanText, walletButton, walletText, zUpdate } from "@/lib/telegram/scan-bot";

/** The site's link to the bot. Its name comes from the deployment; without a bot, OZRAN's own Telegram channel opens. */
export const GET = route(async () => {
  const bot = process.env.TELEGRAM_SCAN_BOT ?? "";
  return NextResponse.redirect(/^[A-Za-z0-9_]{5,32}$/.test(bot) ? `https://t.me/${bot}` : OFFICIAL_LINKS.telegram, 302);
});

const MIN_SECRET = 32, MAX_BYTES = 256 * 1024, MAX_WAIT_MS = 25_000;
const late = () => new Promise<never>((_, no) => setTimeout(() => no(new Error("scan took too long")), MAX_WAIT_MS));

/**
 * Telegram calls this for each message to the scan bot. Off (404) unless the deployment set TELEGRAM_SCAN_SECRET, which
 * Telegram sends back in a header. The answer is the body of our response, so the bot's own key stays out of the Worker.
 * Reads the blockchain only: no session, no database, no signature. After the secret is checked the answer is always
 * 200: Telegram repeats a message that got an error, and one bad message would come back for hours.
 */
export async function POST(req: NextRequest) {
  try {
    const secret = process.env.TELEGRAM_SCAN_SECRET ?? "";
    const bot = process.env.TELEGRAM_SCAN_BOT ?? "";
    if (secret.length < MIN_SECRET || !bot) throw Errors.notFound("Webhook");
    const h = (v: string) => createHash("sha256").update(v).digest();
    if (!timingSafeEqual(h(req.headers.get("x-telegram-bot-api-secret-token") ?? ""), h(secret))) throw Errors.unauthorized();

    let update: unknown = null;
    try { update = JSON.parse(await readBody(req, MAX_BYTES, "Payload too large")); } catch { /* answered with nothing below */ }
    const m = zUpdate.safeParse(update).data?.message;
    const ask = m && readMessage(m, bot);
    // What kind of message and nothing about who or what: enough to see why the bot stayed quiet.
    if (m) logEvent("info", "scan bot", { chat: m.chat.type, ask: ask?.kind ?? "none", command: /^\//.test(m.text ?? ""), as: m.sender_chat ? "chat" : m.from?.is_bot ? "bot" : "person" });
    if (!m || !ask) return NextResponse.json({});

    const locale = botLocale(m.from?.language_code);
    const t = await getTranslations({ locale, namespace: "scanBot" });
    try {
      await enforceRateLimit(`scan-bot:${m.sender_chat?.id ?? m.from?.id ?? m.chat.id}`, 10, 60_000);
      if (ask.kind === "start") return NextResponse.json(answer(m, plain(t("start")), [groupButton(bot, t("addGroup"))]));
      if (ask.kind === "ask") return NextResponse.json(answer(m, plain(t("ask")), [], true));
      const { address } = ask;
      const data = await Promise.race([cached(`scan:token:mainnet:${address}`, 30_000, () => scanToken(address, "mainnet"), { staleOnError: false }), late()]);
      const [scanner, creator, common] = await Promise.all((["scanner.token", "creator", "common"] as const).map((namespace) => getTranslations({ locale, namespace })));
      const card = scanCard(data, locale, { scanner, creator, common } as unknown as Parameters<typeof scanCard>[2]);
      return NextResponse.json(answer(m, scanText(card), [scanButton(locale, address, t("open"))]));
    } catch (e) {
      // Somebody's wallet address in a group is not a question to the bot.
      if (ask.kind === "scan" && !ask.asked) return NextResponse.json({});
      if (e instanceof NotAMintError && ask.kind === "scan") {
        const { address } = ask;
        const w = await Promise.race([cached(`scan:peek:mainnet:${address}`, 30_000, () => peekWallet(address, "mainnet"), { staleOnError: false }), late()]).catch(() => undefined);
        if (w === undefined) return NextResponse.json(answer(m, plain(t("failed"))));
        if (!w) return NextResponse.json(answer(m, plain(t("notToken"))));
        const usd = w.valueUsd === null ? "" : ` (${new Intl.NumberFormat(locale, { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(w.valueUsd)})`;
        const last = w.lastActivity === null ? t("walletNever") : new Date(w.lastActivity * 1000).toLocaleDateString(locale, { dateStyle: "medium", timeZone: "UTC" });
        const rows = [{ label: t("walletBalance"), value: `${formatNumber(w.sol, locale)} SOL${usd}` }, { label: t("walletLast"), value: last }];
        return NextResponse.json(answer(m, walletText({ address, title: t("walletTitle"), note: t("walletNote"), rows }), [walletButton(locale, address, t("walletOpen"))]));
      }
      if (e instanceof ApiError && e.status === 429) return NextResponse.json(answer(m, plain(t("wait"))));
      logEvent("warn", "scan bot: scan failed", { error: (e as Error).message.slice(0, 200) });
      return NextResponse.json(answer(m, plain(t("failed"))));
    }
  } catch (err) {
    return fail(err, "/api/telegram/scan-bot");
  }
}
