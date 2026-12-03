import { z } from "zod";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireActiveUser } from "@/lib/server/session";
import { rpc } from "@/lib/server/rpc";
import { audit } from "@/lib/server/audit";
import { zSignature } from "@/lib/server/validators";
import { readMintState } from "@/lib/server/token-onchain";

/**
 * Records a management action the user signed in their wallet. The server only records it after
 * confirming on-chain that the transaction succeeded and the resulting state matches the action.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requireActiveUser();
  const { id } = await params;
  const { action, signature } = await parseJson(req, z.object({ action: z.enum(["revoke_mint", "revoke_freeze", "make_immutable"]), signature: zSignature }));
  const token = await db.token.findFirst({ where: { id, creatorId: user.id } });
  if (!token) throw Errors.notFound("Token");

  let tx: { meta: { err: unknown; fee: number } | null; transaction: { message: { accountKeys: { pubkey: string; signer: boolean }[] } } } | null = null;
  for (let i = 0; i < 5 && !tx; i++) {
    tx = await rpc(token.network, "getTransaction", [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
    if (!tx) await new Promise((r) => setTimeout(r, 2000));
  }
  if (!tx) throw Errors.badRequest("Transaction not found yet. Refresh in a few seconds.");
  const keys = tx.transaction.message.accountKeys;
  const signers = keys.filter((k) => k.signer).map((k) => k.pubkey);
  const owned = await db.wallet.findMany({ where: { userId: user.id, address: { in: signers } } });
  if (!owned.length || !keys.some((k) => k.pubkey === token.mint)) throw Errors.badRequest("Transaction does not belong to this token or your wallets");

  const state = await readMintState(token.network, token.mint, token.program);
  const ok_ = !tx.meta?.err && state && (action === "revoke_mint" ? state.mintAuthority === null : action === "revoke_freeze" ? state.freezeAuthority === null : !state.isMutable);
  await db.transaction.upsert({
    where: { signature_network: { signature, network: token.network } },
    update: {},
    create: { userId: user.id, network: token.network, signature, kind: action === "make_immutable" ? "metadata_update" : "authority_update", status: ok_ ? "CONFIRMED" : "FAILED", wallet: owned[0].address, feeLamports: BigInt(tx.meta?.fee ?? 0), meta: { mint: token.mint, action }, error: ok_ ? null : "On-chain state does not reflect the action" },
  });
  await audit({ action: `token.${action}`, category: "tx", actorId: user.id, targetType: "Token", targetId: token.id, meta: { signature, verified: !!ok_ } });
  if (!ok_) throw Errors.badRequest("The transaction did not change the on-chain state as expected");
  return ok({ verified: true, state });
});
