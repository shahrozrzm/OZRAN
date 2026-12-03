import { z } from "zod";
import { ok, parseJson, route, Errors, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireActiveUser } from "@/lib/server/session";
import { zAddress, zSignature } from "@/lib/server/validators";
import { finalizeCreation } from "@/lib/server/token-creations";

/** Step 2: the wallet signed and sent the transaction. The server verifies it on-chain before recording anything. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requireActiveUser();
  const { id } = await params;
  const { signature, mint } = await parseJson(req, z.object({ signature: zSignature, mint: zAddress }));
  const c = await db.tokenCreation.findFirst({ where: { id, userId: user.id } });
  if (!c) throw Errors.notFound("Token creation");
  if (c.status === "CONFIRMED") return ok({ creation: serialize(c) });
  if (c.status !== "PREPARED" && !(c.status === "SUBMITTED" && c.signature === signature)) throw Errors.conflict(`This creation is already ${c.status.toLowerCase()}`);
  const dup = await db.token.findUnique({ where: { mint_network: { mint, network: c.network } } });
  if (dup) throw Errors.conflict("This mint is already registered");
  const submitted = await db.tokenCreation.update({ where: { id }, data: { status: "SUBMITTED", signature, mint } });
  const result = await finalizeCreation(submitted, { attempts: 4 });
  return ok({ creation: serialize(result) });
});
