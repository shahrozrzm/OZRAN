/** The Telegram scan bot: what a message asks for, the answer, and who may call the route. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createTranslator } from "next-intl";
import en from "@/messages/en.json";
import zh from "@/messages/zh.json";
import es from "@/messages/es.json";
import ar from "@/messages/ar.json";
import fa from "@/messages/fa.json";
import ru from "@/messages/ru.json";
import fr from "@/messages/fr.json";
import { botLocale, readMessage, scanText, zUpdate, type BotMessage } from "@/lib/telegram/scan-bot";
import { isUserChange } from "@/lib/server/db-wake";

const MESSAGES = { en, zh, es, ar, fa, ru, fr } as Record<string, typeof en>;
vi.mock("next-intl/server", () => ({ getTranslations: async ({ locale, namespace }: { locale: string; namespace: string }) => createTranslator({ locale, messages: MESSAGES[locale] as never, namespace: namespace as never }) }));
const scan = vi.hoisted(() => vi.fn());
vi.mock("@/lib/solana/scan-token", () => ({ scanToken: scan, NotAMintError: class NotAMintError extends Error {} }));
const peek = vi.hoisted(() => vi.fn());
vi.mock("@/lib/solana/scan-wallet", () => ({ peekWallet: peek }));
import { NotAMintError } from "@/lib/solana/scan-token";
import { GET, POST } from "@/app/api/telegram/scan-bot/route";

const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const SECRET = "s".repeat(64);
let person = 100;
const msg = (text: string, over: Partial<BotMessage> = {}): BotMessage => ({ message_id: 7, chat: { id: 5, type: "private" }, from: { id: ++person, language_code: "en" }, text, ...over });
const group = { chat: { id: -9, type: "supergroup" } };
const data = (mint: string, name = "Bonk") => ({
  mint, network: "mainnet", metadata: { source: "metaplex", name, symbol: name }, scannedAt: "2026-12-29T12:00:00.000Z",
  indicators: [{ key: "mintAuthority", level: "ok", value: null }, { key: "freezeAuthority", level: "warning", value: "X" }, { key: "concentration", level: "caution", value: 40.47 }, { key: "liquidity", level: "ok", value: 5_480_000 }],
});
const post = (body: unknown, secret: string | null = SECRET) => POST(new NextRequest("https://ozran.ir/api/telegram/scan-bot", { method: "POST", headers: secret ? { "x-telegram-bot-api-secret-token": secret } : {}, body: typeof body === "string" ? body : JSON.stringify(body) }));
const say = async (m: BotMessage) => (await post({ update_id: 1, message: m })).json();

describe("what a message asks for", () => {
  const read = (m: BotMessage) => readMessage(m, "OZRANScanBot");
  it("scans an address, a link and the message that /scan answers", () => {
    expect(read(msg(BONK))).toEqual({ kind: "scan", address: BONK, asked: true });
    expect(read(msg(`look https://solscan.io/token/${BONK}`, group))).toEqual({ kind: "scan", address: BONK, asked: false });
    expect(read(msg(`/scan@ozranscanbot ${BONK}`, group))).toEqual({ kind: "scan", address: BONK, asked: true });
    expect(read(msg("/scan", { ...group, reply_to_message: { caption: `CA: ${BONK}` } }))).toEqual({ kind: "scan", address: BONK, asked: true });
    expect(read(msg("/scan hello"))).toEqual({ kind: "ask" });
  });
  it("stays quiet in groups unless it is called", () => {
    for (const t of ["hello", "/start", "/price", `/scan@OtherBot ${BONK}`]) expect(read(msg(t, group)), t).toBeNull();
    expect(read(msg("/start@OZRANScanBot", group))).toEqual({ kind: "start" });
    expect(read(msg(BONK, { from: { id: 1, is_bot: true } }))).toBeNull();
  });
  it("hears an anonymous administrator and somebody who writes as a channel, not other bots", () => {
    const stand = { id: 1087968824, is_bot: true };
    expect(read(msg(`/scan ${BONK}`, { ...group, from: stand, sender_chat: { id: -9 } }))).toEqual({ kind: "scan", address: BONK, asked: true });
    expect(read(msg(`/scan ${BONK}`, { ...group, from: stand }))).toBeNull();
  });
  it("takes the address in a reply to its own question, a copied command with direction marks, and a forgotten space", () => {
    expect(read(msg(BONK, { ...group, reply_to_message: { text: "Send the address", from: { username: "OZRANScanBot" } } }))).toEqual({ kind: "scan", address: BONK, asked: true });
    for (const t of [`\u2066/scan\u2069 ${BONK}`, `/scan${BONK}`, `/scan\n${BONK}`, `/SCAN  ${BONK}`]) expect(read(msg(t, group)), t).toEqual({ kind: "scan", address: BONK, asked: true });
  });
  it("explains itself in a private chat", () => { for (const t of ["/start", "/help", "/other", "hi"]) expect(read(msg(t)), t).toEqual({ kind: "start" }); });
  it("knows the site's languages", () => expect(["fa", "pt-br", "zh-hans", undefined, "__proto__"].map(botLocale)).toEqual(["fa", "en", "zh", "en", "en"]));
});

describe("POST /api/telegram/scan-bot", () => {
  beforeEach(() => { scan.mockReset(); peek.mockReset().mockResolvedValue(null); vi.stubEnv("TELEGRAM_SCAN_SECRET", SECRET); vi.stubEnv("TELEGRAM_SCAN_BOT", "OZRANScanBot"); });

  it("is off without its settings and refuses anybody but Telegram", async () => {
    expect((await post({}, null)).status).toBe(401);
    expect((await post({}, "wrong")).status).toBe(401);
    vi.stubEnv("TELEGRAM_SCAN_SECRET", "short");
    expect((await post({}, "short")).status).toBe(404);
    expect(scan).not.toHaveBeenCalled();
  });

  it.each(Object.keys(MESSAGES))("answers a scan in %s", async (locale) => {
    scan.mockResolvedValue(data(BONK));
    const mint = BONK.slice(0, -1) + Object.keys(MESSAGES).indexOf(locale).toString().replace("0", "9");
    scan.mockResolvedValue(data(mint));
    const r = await say(msg(mint, { from: { id: ++person, language_code: locale } }));
    expect(r).toMatchObject({ method: "sendMessage", chat_id: 5, parse_mode: "HTML" });
    expect(r.text).toContain(mint);
    expect(r.text.match(/🟢|🔴|🟡/g)).toHaveLength(4);
    expect(r.text).not.toMatch(/scanner\.|creator\.|scanBot|undefined/);
    const button = r.reply_markup.inline_keyboard[0][0];
    expect(button.url).toContain(`/app/scanner/token?address=${mint}`);
    expect(button.text).toBe(MESSAGES[locale].scanBot.open);
    for (const word of ["/start", "/scan"]) {
      const t = (await say(msg(word, { from: { id: ++person, language_code: locale } }))).text;
      expect(t).toContain("/scan");
      if (word === "/scan") expect(t).toContain("&lt;address&gt;");
    }
  });

  it("keeps a token's name from being read as markup", async () => {
    const card = { title: '<a href="https://bad.example">Free</a> & more', token: "", mint: BONK, note: "n", date: "", dir: "ltr" as const, rows: [] };
    expect(scanText(card)).toContain('&lt;a href="https://bad.example"&gt;Free&lt;/a&gt; &amp; more');
  });

  it("answers in the thread of the message in a group, and not at all when the address is no token", async () => {
    scan.mockRejectedValue(new NotAMintError("no"));
    const wallet = BONK.slice(0, -1) + "4x".slice(1);
    expect(await say(msg(wallet, group))).toEqual({});
    const r = await say(msg(`/scan ${wallet}`, group));
    expect(r.text).toContain("no token with this address");
    expect(r.reply_parameters.message_id).toBe(7);
  });

  it.each(Object.keys(MESSAGES))("tells what a wallet holds in %s, when it was asked", async (locale) => {
    scan.mockRejectedValue(new NotAMintError("no"));
    peek.mockResolvedValue({ sol: 12.5, valueUsd: 2500, lastActivity: 1_798_000_000 });
    const from = () => ({ id: ++person, language_code: locale });
    const wallet = BONK.slice(0, -2) + "w" + (Object.keys(MESSAGES).indexOf(locale) + 1);
    expect(await say(msg(wallet, { ...group, from: from() }))).toEqual({}); // somebody's wallet in a group is no question
    expect(peek).not.toHaveBeenCalled();
    const r = await say(msg(wallet, { from: from() }));
    expect(r.text).toContain(MESSAGES[locale].scanBot.walletTitle);
    expect(r.text).toMatch(/SOL \(.+\)/);
    expect(r.text).not.toMatch(/scanBot|undefined|NaN/);
    expect(r.reply_markup.inline_keyboard[0][0].url).toContain(`/${locale}/app/scanner/wallet?address=${wallet}&network=mainnet`);
  });

  it("does not call a wallet empty when the chain could not be read, and leaves out what it does not know", async () => {
    scan.mockRejectedValue(new NotAMintError("no"));
    peek.mockRejectedValueOnce(new Error("RPC down"));
    expect((await say(msg(BONK.slice(0, -2) + "x1"))).text).toContain("did not work");
    peek.mockResolvedValue({ sol: 0.1, valueUsd: null, lastActivity: null });
    const t = (await say(msg(BONK.slice(0, -2) + "x2"))).text;
    expect(t).toContain("0.1 SOL</b>");
    expect(t).toContain("none found");
  });

  it("answers 200 to a failed scan, to nonsense and to other kinds of update, so Telegram does not repeat them", async () => {
    scan.mockRejectedValue(new Error("RPC down"));
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log2 = vi.spyOn(console, "log").mockImplementation(() => {});
    expect((await say(msg(BONK.slice(0, -2) + "zz"))).text).toContain("did not work");
    for (const body of ["{", "null", { message: 4 }, { edited_message: msg(BONK) }, { message: msg(BONK, { chat: { id: "x" as never, type: "private" } }) }]) {
      const r = await post(body);
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({});
    }
    log.mockRestore(); log2.mockRestore();
  });

  it("asks for the address so that the person's next message reaches it in a group", async () => {
    expect((await say(msg("/scan@OZRANScanBot", group))).reply_markup).toEqual({ force_reply: true, selective: true });
  });

  it("answers an anonymous administrator, and writes no name, number or address to the log", async () => {
    const lines: string[] = [];
    const spies = (["log", "info", "warn", "error"] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a) => { lines.push(a.map(String).join(" ")); }));
    const mint = BONK.slice(0, -1) + "8";
    scan.mockResolvedValue(data(mint));
    const r = await say(msg(`/scan ${mint}`, { ...group, chat: { id: -100777, type: "supergroup" }, from: { id: 1087968824, is_bot: true }, sender_chat: { id: -100777 } }));
    spies.forEach((s) => s.mockRestore());
    expect(r.text).toContain(mint);
    expect(lines.join()).toContain('"chat":"supergroup"');
    expect(lines.join()).not.toMatch(new RegExp(`${mint}|100777|1087968824`));
  });

  it("limits one person to ten messages a minute", async () => {
    const from = { id: 999_001, language_code: "en" };
    for (let i = 0; i < 10; i++) expect((await say(msg("/start", { from }))).text).toContain("Send me");
    expect((await say(msg("/start", { from }))).text).toContain("Too many");
  });

  it("opens the bot from the site, or the channel when there is no usable bot name", async () => {
    const to = async () => (await GET(new NextRequest("https://ozran.ir/api/telegram/scan-bot"), { params: Promise.resolve({}) })).headers.get("location");
    expect(await to()).toBe("https://t.me/OZRANScanBot");
    for (const bad of ["", "x/../evil", "a b"]) { vi.stubEnv("TELEGRAM_SCAN_BOT", bad); expect(await to()).toBe("https://t.me/OZRANOfficial"); }
  });

  it("does not wake the database", () => expect(isUserChange("POST", "/api/telegram/scan-bot", 200)).toBe(false));
  it("reads only the fields it needs", () => expect(Object.keys(zUpdate.parse({ update_id: 1, message: { ...msg("x"), contact: { phone_number: "1" } } }).message!)).not.toContain("contact"));
});
