import { z } from "zod";
import { addressIn } from "@/lib/address-in";
import { scanUrl, type ScanCard } from "@/lib/scan-share";
import type { IndicatorLevel } from "@/lib/solana/scan-token";
import { routing } from "@/i18n/routing";

/**
 * The Telegram bot that scans tokens: what a message asks for, and the answer. Pure; the route does the scan.
 * Only the fields used here are read from an update. Nothing about the person or the chat is stored.
 */
const zText = z.object({ text: z.string().max(8192).optional(), caption: z.string().max(8192).optional() });
export const zUpdate = z.object({
  message: zText.extend({
    message_id: z.number().int(),
    chat: z.object({ id: z.number().int(), type: z.string() }),
    from: z.object({ id: z.number().int(), is_bot: z.boolean().optional(), language_code: z.string().max(35).optional() }).optional(),
    /** Set when an administrator writes anonymously or somebody writes as a channel: `from` is then a stand-in bot. */
    sender_chat: z.object({ id: z.number().int() }).optional(),
    reply_to_message: zText.extend({ from: z.object({ username: z.string().optional() }).optional() }).optional(),
  }).optional(),
});
export type BotMessage = NonNullable<z.infer<typeof zUpdate>["message"]>;

export type BotAsk = { kind: "scan"; address: string; asked: boolean } | { kind: "start" } | { kind: "ask" } | null;

/** Without the invisible direction marks that Persian and Arabic texts carry: a command copied with them is still a command. */
const words = (m?: { text?: string; caption?: string }) => (m?.text ?? m?.caption ?? "").replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();

/** null = no answer. In a group the bot speaks only when it is called, or when somebody posts an address. */
export function readMessage(m: BotMessage, bot: string): BotAsk {
  if (m.from?.is_bot && !m.sender_chat) return null;
  const text = words(m).replace(/^\/scan(?=[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9]))/i, "/scan "); // the space forgotten
  const alone = m.chat.type === "private";
  const command = /^\/([a-z_]+)(?:@([A-Za-z0-9_]+))?(?=\s|$)/i.exec(text);
  if (command?.[2] && command[2].toLowerCase() !== bot.toLowerCase()) return null; // another bot in the same group
  const name = command?.[1].toLowerCase();
  if (name === "scan") {
    const address = addressIn(text) ?? addressIn(words(m.reply_to_message));
    return address ? { kind: "scan", address, asked: true } : { kind: "ask" };
  }
  if (name === "start" || name === "help") return alone || command?.[2] ? { kind: "start" } : null;
  if (command) return alone ? { kind: "start" } : null;
  const address = addressIn(text);
  // An answer to the bot's own question ("send the address") is meant for it, in a group too.
  if (address) return { kind: "scan", address, asked: alone || m.reply_to_message?.from?.username?.toLowerCase() === bot.toLowerCase() };
  return alone && text ? { kind: "start" } : null;
}

/** Telegram says "pt-br" or "zh-hans"; the site has seven languages. */
export function botLocale(code?: string): string {
  const short = (code ?? "").toLowerCase().split("-")[0];
  return (routing.locales as readonly string[]).includes(short) ? short : routing.defaultLocale;
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const MARK: Record<IndicatorLevel, string> = { ok: "🟢", info: "🔵", caution: "🟡", warning: "🔴", unknown: "⚪" };

export function scanText(card: ScanCard): string {
  return [`<b>${escape(card.title)}</b>`, `<code>${escape(card.mint)}</code>`, "", ...card.rows.map((r) => `${MARK[r.level]} ${escape(r.label)}: <b>${escape(r.value)}</b>`), "", `<i>${escape(card.note)}</i>`].join("\n");
}

/** A wallet's address: what one look at the chain tells. Its tokens can be thousands, so they are left to the site. */
export function walletText(w: { address: string; title: string; note: string; rows: { label: string; value: string }[] }): string {
  return [`<b>${escape(w.title)}</b>`, `<code>${escape(w.address)}</code>`, "", ...w.rows.map((r) => `${escape(r.label)}: <b>${escape(r.value)}</b>`), "", `<i>${escape(w.note)}</i>`].join("\n");
}
export const walletButton = (locale: string, address: string, label: string) => ({ text: label, url: scanUrl(locale, address, "mainnet", "wallet") });

export const scanButton = (locale: string, mint: string, label: string) => ({ text: label, url: scanUrl(locale, mint, "mainnet") });
export const groupButton = (bot: string, label: string) => ({ text: label, url: `https://t.me/${bot}?startgroup=scan` });

/** The answer goes back in the reply to Telegram's own request, so this server never needs the bot's key. */
export function answer(m: BotMessage, html: string, buttons: { text: string; url: string }[] = [], question = false) {
  return {
    method: "sendMessage", chat_id: m.chat.id, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true },
    ...(m.chat.type === "private" ? {} : { reply_parameters: { message_id: m.message_id, allow_sending_without_reply: true } }),
    // In a group the bot sees commands and replies to itself only, so the person's next message must be a reply.
    ...(question ? { reply_markup: { force_reply: true, selective: true } } : {}),
    ...(buttons.length ? { reply_markup: { inline_keyboard: buttons.map((b) => [b]) } } : {}),
  };
}
export const plain = escape;
