import { ownTokenWhere } from "@/lib/server/token-ref";
import { ok, route, Errors, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";

export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user } = await requireUser();
  const { id } = await params;
  const token = await db.token.findFirst({ where: ownTokenWhere(id, user.id), include: { metadata: { omit: { removedContent: true } }, creation: true } });
  if (!token) throw Errors.notFound("Token");
  const history = await db.transaction.findMany({ where: { userId: user.id, network: token.network, OR: [{ signature: token.createSignature }, { meta: { path: ["mint"], equals: token.mint } }] }, orderBy: { createdAt: "desc" }, take: 50 });
  return ok(serialize({ token, history }));
});
