import { ownTokenWhere } from "@/lib/server/token-ref";
import { ok, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { readMintState } from "@/lib/server/token-onchain";

/** Live (uncached) on-chain authority state for a token the user created. */
export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user } = await requireUser();
  const { id } = await params;
  const token = await db.token.findFirst({ where: ownTokenWhere(id, user.id) });
  if (!token) throw Errors.notFound("Token");
  const state = await readMintState(token.network, token.mint, token.program);
  if (!state) throw Errors.notFound("Mint account");
  return ok({ state, readAt: new Date().toISOString() });
});
