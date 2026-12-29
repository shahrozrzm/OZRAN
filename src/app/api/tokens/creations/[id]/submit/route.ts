import { z } from "zod";
import { ok, parseJson, route, Errors, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { requireActiveUser } from "@/lib/server/session";
import { zAddress, zSignature } from "@/lib/server/validators";
import { finalizeCreation } from "@/lib/server/token-creations";

/** Step 2: the wallet signed and sent the transaction. The server verifies it on-chain before recording anything. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requireActiveUser();
  await enforceRateLimit(`token-submit:${user.id}`, 30, 60_000); // each one reads the chain several times
  const { id } = await params;
  const { signature, mint } = await parseJson(req, z.object({ signature: zSignature, mint: zAddress }));
  const c = await db.tokenCreation.findFirst({ where: { id, userId: user.id } });
  if (!c) throw Errors.notFound("Token creation");
  if (c.status === "CONFIRMED") return ok({ creation: serialize(c) });
  // The mint given at prepare is the one the recovery job looks for on chain; the transaction must create that mint.
  if (c.status === "PREPARED" && c.mint && c.mint !== mint) throw Errors.conflict("This creation was prepared for another mint");
  const retry = c.status === "SUBMITTED" && c.signature === signature && c.mint === mint;
  if (c.status !== "PREPARED" && !retry) throw Errors.conflict(`This creation is already ${c.status.toLowerCase()}`);
  const dup = await db.token.findUnique({ where: { mint_network: { mint, network: c.network } } });
  if (dup) throw Errors.conflict("This mint is already registered");
  // Claimed atomically: of two submits with different transactions (two tabs, a re-signed retry), only the first is
  // kept; the second cannot overwrite the signature and mint that are being verified.
  const claimed = await db.tokenCreation.updateMany({
    where: { id, OR: [{ status: "PREPARED", mint }, { status: "PREPARED", mint: null }, { status: "SUBMITTED", signature, mint }] },
    data: { status: "SUBMITTED", signature, mint },
  });
  if (claimed.count === 0) throw Errors.conflict("This creation was already submitted with another transaction");
  const submitted = await db.tokenCreation.findUniqueOrThrow({ where: { id } });
  const result = await finalizeCreation(submitted, { attempts: 4 });
  return ok({ creation: serialize(result) });
});
