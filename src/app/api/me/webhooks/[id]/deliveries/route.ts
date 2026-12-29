import { ok, route, serialize, decodeSegment } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { db } from "@/lib/server/db";
import { ownEndpoint } from "@/lib/server/webhook-routes";

/** The last 50 deliveries for one endpoint: event, status, attempts, receiver HTTP status, error, timing. */
export const GET = route(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const { user } = await requireUser();
  const ep = await ownEndpoint(user.id, decodeSegment((await params).id));
  const deliveries = await db.webhookDelivery.findMany({
    where: { endpointId: ep.id }, orderBy: { createdAt: "desc" }, take: 50,
    select: { id: true, eventId: true, event: true, status: true, attempts: true, lastStatus: true, lastError: true, nextAttemptAt: true, deliveredAt: true, createdAt: true },
  });
  return ok(serialize({ deliveries }));
});
