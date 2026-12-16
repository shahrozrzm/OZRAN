import "server-only";
import { db } from "./db";
import { Errors } from "./api";

/** Loads an endpoint owned by the user, or 404 (another user's endpoint looks exactly like a missing one). */
export async function ownEndpoint(userId: string, id: string) {
  const ep = await db.webhookEndpoint.findFirst({ where: { id, userId } });
  if (!ep) throw Errors.notFound("Webhook endpoint");
  return ep;
}

export const endpointView = { id: true, url: true, description: true, events: true, active: true, failureStreak: true, disabledReason: true, createdAt: true, updatedAt: true } as const;
