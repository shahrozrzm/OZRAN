import "server-only";
import { createHmac } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { SERVED } from "@/lib/server/served";
import { Errors, logEvent } from "./api";
import { serverEnv } from "@/lib/env";

/**
 * Outbound webhooks.
 *
 * - Signing: `OZRAN-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`. Receivers should
 *   recompute it, compare in constant time and reject timestamps older than 5 minutes (replay).
 * - Secret: not stored. It is HMAC(SESSION_SECRET, endpoint id + secretVersion), shown to the owner once; rotating
 *   bumps the version. Changing SESSION_SECRET changes every webhook secret (documented in docs/DEVELOPER_API.md).
 * - Dedupe: (endpointId, eventId) is unique, so an event is queued at most once per endpoint; receivers should also
 *   dedupe on `OZRAN-Event-Id`, because a delivery can be retried after a timeout the receiver actually processed.
 * - Retries: 6 attempts at 0, 1 m, 5 m, 30 m, 2 h, 12 h. After 20 failed deliveries in a row the endpoint is
 *   switched off and the owner re-enables it.
 * - SSRF: https only, port 443, no IP literals, no local or internal names, redirects are not followed.
 */
export const WEBHOOK_EVENTS = ["token.created", "curve.migrated", "webhook.test"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
export const SUBSCRIBABLE_EVENTS = WEBHOOK_EVENTS.filter((e) => e !== "webhook.test");
export const MAX_ENDPOINTS = 5;
export const BACKOFF_MS = [0, 60_000, 300_000, 1_800_000, 7_200_000, 43_200_000];
export const DISABLE_AFTER = 20;
const TIMEOUT_MS = 10_000;

const BLOCKED_HOST = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|invalid|test|example)$/i;
const IP_LITERAL = /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\])$/i;

/** Returns a reason the URL is refused, or null when it may be used. */
export function webhookUrlProblem(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return "Not a valid URL"; }
  if (u.protocol !== "https:") return "Only https URLs are allowed";
  if (u.username || u.password) return "URLs with credentials are not allowed";
  if (u.port && u.port !== "443") return "Only the default https port is allowed";
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (IP_LITERAL.test(host) || /^[0-9a-f:]+$/i.test(host) && host.includes(":")) return "IP addresses are not allowed; use a host name";
  if (!host.includes(".") || BLOCKED_HOST.test(host)) return "Local or internal host names are not allowed";
  if (raw.length > 500) return "URL is too long";
  return null;
}

export function webhookSecret(endpointId: string, version: number, sessionSecret = serverEnv().sessionSecret) {
  if (!sessionSecret) throw new Error("SESSION_SECRET is not set");
  return "whsec_" + createHmac("sha256", sessionSecret).update(`ozran-webhook:${endpointId}:${version}`).digest("base64url");
}

export function signPayload(secret: string, body: string, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

/** Queues an event for every active endpoint of the user that subscribed to it. Never throws. */
export async function emitEvent(userId: string, event: Exclude<WebhookEvent, "webhook.test">, eventId: string, data: Record<string, unknown>) {
  try {
    const endpoints = await db.webhookEndpoint.findMany({ where: { userId, active: true, events: { has: event }, user: { status: { in: SERVED } } }, select: { id: true } });
    if (!endpoints.length) return 0;
    const payload = { id: eventId, type: event, createdAt: new Date().toISOString(), data } as Prisma.InputJsonValue;
    const r = await db.webhookDelivery.createMany({ data: endpoints.map((e) => ({ endpointId: e.id, eventId, event, payload })), skipDuplicates: true });
    return r.count;
  } catch (e) {
    logEvent("warn", "webhook enqueue failed", { event, eventId, error: (e as Error).message.slice(0, 200) });
    return 0;
  }
}

type Attempt = { ok: boolean; status: number | null; error: string | null };

async function send(endpoint: { id: string; url: string; secretVersion: number }, delivery: { eventId: string; event: string; payload: unknown }): Promise<Attempt> {
  const problem = webhookUrlProblem(endpoint.url);
  if (problem) return { ok: false, status: null, error: problem };
  const body = JSON.stringify(delivery.payload);
  try {
    const res = await fetch(endpoint.url, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        "content-type": "application/json", "user-agent": "OZRAN-Webhooks/1",
        "ozran-event": delivery.event, "ozran-event-id": delivery.eventId,
        "ozran-signature": signPayload(webhookSecret(endpoint.id, endpoint.secretVersion), body),
      },
      body,
    });
    // The receiver's body is never read or stored.
    await res.body?.cancel().catch(() => {});
    if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status, error: null };
    return { ok: false, status: res.status, error: res.status >= 300 && res.status < 400 ? "Redirects are not followed" : `HTTP ${res.status}` };
  } catch (e) {
    const name = (e as Error).name;
    return { ok: false, status: null, error: name === "TimeoutError" || name === "AbortError" ? "Timed out after 10 s" : "Could not connect" };
  }
}

async function record(d: { id: string; attempts: number; endpointId: string }, r: Attempt) {
  const attempts = d.attempts + 1;
  if (r.ok) {
    await db.$transaction([
      db.webhookDelivery.update({ where: { id: d.id }, data: { status: "delivered", attempts, lastStatus: r.status, lastError: null, deliveredAt: new Date() } }),
      db.webhookEndpoint.update({ where: { id: d.endpointId }, data: { failureStreak: 0 } }),
    ]);
    return;
  }
  const final = attempts >= BACKOFF_MS.length;
  await db.webhookDelivery.update({
    where: { id: d.id },
    data: { attempts, lastStatus: r.status, lastError: r.error?.slice(0, 300), status: final ? "failed" : "pending", nextAttemptAt: final ? new Date() : new Date(Date.now() + BACKOFF_MS[attempts]) },
  });
  if (final) {
    const ep = await db.webhookEndpoint.update({ where: { id: d.endpointId }, data: { failureStreak: { increment: 1 } }, select: { failureStreak: true } });
    if (ep.failureStreak >= DISABLE_AFTER) {
      await db.webhookEndpoint.update({ where: { id: d.endpointId }, data: { active: false, disabledReason: `Switched off after ${DISABLE_AFTER} failed deliveries in a row` } });
    }
  }
}

/**
 * Sends due deliveries. Each one is claimed first (nextAttemptAt pushed 2 minutes ahead with a conditional update), so
 * two overlapping runs never send the same delivery at the same time.
 */
export async function deliverDue(limit = 25) {
  const now = new Date();
  const due = await db.webhookDelivery.findMany({
    where: { status: "pending", nextAttemptAt: { lte: now }, endpoint: { active: true, user: { status: { in: SERVED } } } },
    orderBy: { nextAttemptAt: "asc" }, take: limit,
    include: { endpoint: { select: { id: true, url: true, secretVersion: true } } },
  });
  let sent = 0, failed = 0;
  for (const d of due) {
    const claim = await db.webhookDelivery.updateMany({ where: { id: d.id, status: "pending", nextAttemptAt: d.nextAttemptAt }, data: { nextAttemptAt: new Date(Date.now() + 120_000) } });
    if (!claim.count) continue;
    const r = await send(d.endpoint, d);
    await record(d, r);
    if (r.ok) sent++; else failed++;
  }
  return { due: due.length, sent, failed };
}

/** Sends a test event right away (not queued for retries) and records it in the delivery log. */
export async function sendTest(endpoint: { id: string; url: string; secretVersion: number }) {
  const eventId = `evt_test_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const payload = { id: eventId, type: "webhook.test", createdAt: new Date().toISOString(), data: { message: "Test event from OZRAN" } };
  const r = await send(endpoint, { eventId, event: "webhook.test", payload });
  await db.webhookDelivery.create({
    data: { endpointId: endpoint.id, eventId, event: "webhook.test", payload, status: r.ok ? "delivered" : "failed", attempts: 1, lastStatus: r.status, lastError: r.error, deliveredAt: r.ok ? new Date() : null },
  });
  return r;
}

export function assertWebhookUrl(url: string) {
  const p = webhookUrlProblem(url);
  if (p) throw Errors.badRequest(p);
}
