import { ownTokenWhere } from "@/lib/server/token-ref";
import { z } from "zod";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { onceMore } from "@/lib/server/db-errors";
import { requireActiveUser } from "@/lib/server/session";
import { limitAccountWrites } from "@/lib/server/write-limits";
import { rpc } from "@/lib/server/rpc";
import { audit } from "@/lib/server/audit";
import { zSignature } from "@/lib/server/validators";
import { readMintState } from "@/lib/server/token-onchain";
import { checkMintMore, type ParsedIx } from "@/lib/solana/mint-more";

/**
 * Records a management action the user signed in their wallet. The server only records it after
 * confirming on-chain that the transaction succeeded and the resulting state matches the action.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requireActiveUser();
  await limitAccountWrites(user.id);
  const { id } = await params;
  const body = await parseJson(req, z.discriminatedUnion("action", [
    z.object({ action: z.enum(["revoke_mint", "revoke_freeze", "make_immutable"]), signature: zSignature }),
    z.object({ action: z.literal("mint_more"), signature: zSignature, amount: z.string().regex(/^[1-9]\d{0,19}$/) }),
  ]));
  const { action, signature } = body;
  const token = await db.token.findFirst({ where: ownTokenWhere(id, user.id) });
  if (!token) throw Errors.notFound("Token");

  // One record per signature: a confirmed transaction (or one recorded for another user, token or action) is never
  // counted again. A FAILED attempt by the same user for the same action may be re-verified, e.g. after an RPC node lagged.
  const existing = await db.transaction.findUnique({ where: { signature_network: { signature, network: token.network } } });
  if (existing) {
    const m = (existing.meta ?? {}) as { mint?: string; action?: string };
    if (existing.status !== "FAILED" || existing.userId !== user.id || m.mint !== token.mint || m.action !== action) throw Errors.conflict("This transaction was already recorded");
  }

  let tx: { meta: { err: unknown; fee: number } | null; transaction: { message: { accountKeys: { pubkey: string; signer: boolean }[]; instructions: ParsedIx[] } } } | null = null;
  for (let i = 0; i < 5 && !tx; i++) {
    tx = await rpc(token.network, "getTransaction", [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]);
    if (!tx) await new Promise((r) => setTimeout(r, 2000));
  }
  if (!tx) throw Errors.badRequest("Transaction not found yet. Refresh in a few seconds.");
  const keys = tx.transaction.message.accountKeys;
  const signers = keys.filter((k) => k.signer).map((k) => k.pubkey);
  const owned = await db.wallet.findMany({ where: { userId: user.id, address: { in: signers } } });
  if (!owned.length || !keys.some((k) => k.pubkey === token.mint)) throw Errors.badRequest("Transaction does not belong to this token or your wallets");

  const state = await readMintState(token.network, token.mint, token.program);
  let ok_: boolean;
  if (body.action === "mint_more") {
    // The chain must show a mint of exactly this amount to this token, signed by the mint authority from the user's wallets.
    ok_ = !tx.meta?.err && !!state && checkMintMore(tx.transaction.message.instructions, { mint: token.mint, amount: body.amount, wallets: owned.map((w) => w.address) }) === null;
  } else {
    ok_ = !tx.meta?.err && !!state && (action === "revoke_mint" ? state.mintAuthority === null : action === "revoke_freeze" ? state.freezeAuthority === null : !state.isMutable);
  }
  await onceMore(() => db.transaction.upsert({
    where: { signature_network: { signature, network: token.network } },
    // Only reachable for a FAILED row of this user, token and action (checked above): record the new verdict.
    update: { status: ok_ ? "CONFIRMED" : "FAILED", error: ok_ ? null : "On-chain state does not reflect the action" },
    create: { userId: user.id, network: token.network, signature, kind: action === "make_immutable" ? "metadata_update" : action === "mint_more" ? "token_mint" : "authority_update", status: ok_ ? "CONFIRMED" : "FAILED", wallet: owned[0].address, feeLamports: BigInt(tx.meta?.fee ?? 0), meta: { mint: token.mint, action, ...(body.action === "mint_more" ? { amount: body.amount } : {}) }, error: ok_ ? null : "On-chain state does not reflect the action" },
  }));
  await audit({ action: `token.${action}`, category: "tx", actorId: user.id, targetType: "Token", targetId: token.id, meta: { signature, verified: !!ok_, ...(body.action === "mint_more" ? { amount: body.amount } : {}) } });
  if (!ok_) throw Errors.badRequest("The transaction did not change the on-chain state as expected");
  return ok({ verified: true, state });
});
