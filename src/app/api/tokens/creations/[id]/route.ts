import { ok, route, Errors, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { finalizeCreation } from "@/lib/server/token-creations";

export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user } = await requireUser();
  const { id } = await params;
  const c = await db.tokenCreation.findFirst({ where: { id, userId: user.id } });
  if (!c) throw Errors.notFound("Token creation");
  const current = c.status === "SUBMITTED" ? await finalizeCreation(c) : c;
  const metadata = await db.tokenMetadata.findUnique({ where: { id: c.metadataId }, omit: { removedContent: true } });
  return ok({ creation: serialize(current), metadata });
});
