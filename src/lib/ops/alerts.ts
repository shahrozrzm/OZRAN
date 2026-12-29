import "server-only";
import { db } from "@/lib/server/db";
import { serverEnv } from "@/lib/env";
import { scrub } from "@/lib/errors/scrub";

/**
 * Operational alerts. One row per fingerprint while it is open (repeats bump count/lastSeen), so a failing check that
 * runs every few minutes produces one alert and one notification, not hundreds. A resolved alert that happens again
 * is reopened and notified again. Open critical alerts are re-notified at most every 6 hours.
 *
 * Notifications go to Telegram (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID) and to ADMIN_EMAILS via Resend, when set.
 * Text is scrubbed (addresses, keys, emails, tokens) and capped; no secret or private user data is ever sent.
 */
export type Severity = "info" | "warning" | "critical";
export type AlertCategory = "rpc" | "database" | "job" | "treasury" | "program" | "copy" | "errors" | "security" | "liquidity" | "emergency";
const RANK: Record<Severity, number> = { info: 0, warning: 1, critical: 2 };
const RENOTIFY_MS = 6 * 3600_000;

export interface AlertInput { fingerprint: string; severity: Severity; category: AlertCategory; title: string; detail?: string; reference?: string }

/** Pure: should this occurrence be sent out? Exported for tests. */
export function shouldNotify(prev: { status: string; severity: string; notifiedAt: Date | null } | null, next: Severity, now: number): boolean {
  if (next === "info") return false;
  if (!prev || prev.status === "resolved") return true;
  if (RANK[next] > RANK[prev.severity as Severity]) return true;
  return next === "critical" && prev.status === "open" && (!prev.notifiedAt || now - prev.notifiedAt.getTime() > RENOTIFY_MS);
}

/** Pure: the notification text (plain, scrubbed). */
export function formatAlert(a: AlertInput, at: Date, appUrl: string): string {
  const icon = a.severity === "critical" ? "🔴" : a.severity === "warning" ? "🟠" : "🔵";
  return [
    `${icon} OZRAN ${a.severity.toUpperCase()} · ${a.category}`,
    scrub(a.title, 200),
    a.detail ? scrub(a.detail, 800) : null,
    a.reference ? `ref: ${a.reference.slice(0, 120)}` : null,
    `at: ${at.toISOString()}`,
    `${appUrl.replace(/\/$/, "")}/app/admin?tab=ops`,
  ].filter(Boolean).join("\n");
}

export async function raiseAlert(a: AlertInput): Promise<{ id: string; notified: boolean }> {
  const now = new Date();
  const prev = await db.opsAlert.findUnique({ where: { fingerprint: a.fingerprint } });
  const notifyNow = shouldNotify(prev, a.severity, now.getTime());
  const severity = prev && prev.status !== "resolved" && RANK[prev.severity as Severity] > RANK[a.severity] ? prev.severity : a.severity;
  const data = { severity, category: a.category, title: scrub(a.title, 200), detail: a.detail ? scrub(a.detail, 2000) : null, reference: a.reference?.slice(0, 200) ?? null, lastSeen: now };
  const row = !prev
    ? await db.opsAlert.create({ data: { ...data, fingerprint: a.fingerprint } })
    : await db.opsAlert.update({
      where: { id: prev.id },
      data: prev.status === "resolved"
        ? { ...data, count: 1, firstSeen: now, status: "open", resolvedAt: null, resolvedById: null, acknowledgedAt: null, acknowledgedById: null }
        : { ...data, count: { increment: 1 } },
    });
  if (notifyNow) {
    const sent = await sendOps(formatAlert(a, now, serverEnv().appUrl)).catch((e) => { console.error("[ops] notify failed", (e as Error).message); return false; });
    if (sent) await db.opsAlert.update({ where: { id: row.id }, data: { notifiedAt: now } });
    return { id: row.id, notified: sent };
  }
  return { id: row.id, notified: false };
}

/** A check that passed: auto-resolve its open alert (kept in history). */
export async function clearAlert(fingerprint: string) {
  await db.opsAlert.updateMany({ where: { fingerprint, status: { not: "resolved" } }, data: { status: "resolved", resolvedAt: new Date(), resolvedById: null } });
}

/** Sends to every configured channel. Returns true if at least one accepted it. */
export async function sendOps(text: string): Promise<boolean> {
  const env = serverEnv();
  const jobs: Promise<boolean>[] = [];
  if (env.telegramBotToken && env.telegramChatId) {
    jobs.push(fetch(`https://api.telegram.org/bot${env.telegramBotToken}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({ chat_id: env.telegramChatId, text, disable_web_page_preview: true }),
    }).then((r) => r.ok).catch(() => false));
  }
  if (env.resendApiKey && env.emailFrom && env.adminEmails.length) {
    jobs.push(fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${env.resendApiKey}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({ from: env.emailFrom, to: env.adminEmails, subject: text.split("\n")[0].slice(0, 120), text }),
    }).then((r) => r.ok).catch(() => false));
  }
  if (!jobs.length) return false;
  return (await Promise.all(jobs)).some(Boolean);
}

export function channelsConfigured() {
  const env = serverEnv();
  return { telegram: !!(env.telegramBotToken && env.telegramChatId), email: !!(env.resendApiKey && env.emailFrom && env.adminEmails.length) };
}
