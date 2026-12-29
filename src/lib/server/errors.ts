import "server-only";
import { createHash } from "node:crypto";
import { db } from "./db";
import { serverEnv } from "@/lib/env";
import { scrub, scrubPath } from "@/lib/errors/scrub";

/** New kinds of browser reports kept in 24 hours. */
export const MAX_NEW_REPORTS = 300;

/** Same error, same group: message with numbers normalised, plus the first stack frame. */
function fingerprint(source: string, message: string, stack?: string | null) {
  const frame = (stack ?? "").split("\n").find((l) => l.trim().startsWith("at ")) ?? "";
  const norm = message.replace(/\d+/g, "N").slice(0, 300);
  return createHash("sha256").update(`${source}|${norm}|${frame.replace(/:\d+:\d+/g, "")}`).digest("hex").slice(0, 32);
}

/**
 * Records an error (never throws). The first occurrence of a new error emails the admins listed in
 * ADMIN_EMAILS when email is configured, so problems are noticed without anyone watching logs.
 */
export async function recordError(e: { source: "server" | "client" | "csp"; message: string; stack?: string | null; path?: string | null }) {
  try {
    const message = scrub(e.message || "Unknown error", 500);
    const stack = e.stack ? scrub(e.stack, 4000) : null;
    const path = e.path ? scrubPath(e.path) : null;
    const fp = fingerprint(e.source, message, stack);
    const existing = await db.errorEvent.findUnique({ where: { fingerprint: fp }, select: { id: true, resolvedAt: true } });
    if (existing) {
      // A resolved error that comes back is reopened, and treated as new for alerting.
      await db.errorEvent.update({ where: { id: existing.id }, data: { count: { increment: 1 }, lastSeen: new Date(), resolvedAt: null, path: path ?? undefined } });
      if (existing.resolvedAt) await alertAdmins(e.source, message, path, true);
      return;
    }
    // Anyone can send a browser report, so new kinds of them are bounded; errors of the server itself never are (BUG-083).
    if (e.source !== "server" && (await db.errorEvent.count({ where: { source: { in: ["client", "csp"] }, firstSeen: { gte: new Date(Date.now() - 86_400_000) } } })) >= MAX_NEW_REPORTS) return;
    await db.errorEvent.create({ data: { fingerprint: fp, source: e.source, message, stack, path } });
    await alertAdmins(e.source, message, path, false);
  } catch (err) {
    console.error("[errors] could not record error", err);
  }
}

async function alertAdmins(source: string, message: string, path: string | null, reopened: boolean) {
  const env = serverEnv();
  if (!env.resendApiKey || !env.emailFrom || !env.adminEmails.length) return;
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.emailFrom, to: env.adminEmails,
      subject: `OZRAN ${reopened ? "error is back" : "new error"} (${source})`,
      text: `${message}\n\nWhere: ${path ?? "unknown"}\n\nDetails: ${env.appUrl}/app/admin?tab=errors`,
    }),
  }).catch(() => {});
}
