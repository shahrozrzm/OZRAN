import { z } from "zod";
import { PublicKey } from "@solana/web3.js";
import { ok, parseJson, route, Errors, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { onceMore } from "@/lib/server/db-errors";
import { requireActiveUser } from "@/lib/server/session";
import { rpc } from "@/lib/server/rpc";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { proposalPda } from "@/lib/solana/squads";
import { zAddress, zSignature, zText } from "@/lib/server/validators";
import { zBaseAmount } from "@/lib/trade/validate";
import { loadVaultFor } from "@/lib/server/vaults";

/**
 * Attach OZRAN notes (category, memo, decoded transfer) to a proposal after its creation transaction
 * is confirmed and the proposal account exists on-chain. Status always comes from chain, not from here.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requireActiveUser();
  const { vault } = await loadVaultFor(user.id, (await params).id);
  if (!vault.multisig) throw Errors.badRequest("Not a multisig vault");
  const b = await parseJson(req, z.object({ signature: zSignature, transactionIndex: z.string().regex(/^\d{1,18}$/), recipient: zAddress, mint: zAddress.optional(), amount: zBaseAmount, category: zText(32).optional(), memo: zText(200).optional() }));
  const tx = await rpc<{ meta: { err: unknown } | null; transaction: { message: { accountKeys: { pubkey: string; signer: boolean }[] } } } | null>(vault.network, "getTransaction", [b.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]);
  if (!tx || tx.meta?.err) throw Errors.badRequest("Proposal transaction not confirmed");
  const pda = proposalPda(new PublicKey(vault.multisig), BigInt(b.transactionIndex)).toBase58();
  if (!tx.transaction.message.accountKeys.some((k) => k.pubkey === pda)) throw Errors.badRequest("Transaction did not create this proposal");
  const row = await onceMore(() => db.vaultTransaction.upsert({
    where: { vaultId_transactionIndex: { vaultId: vault.id, transactionIndex: BigInt(b.transactionIndex) } },
    update: {},
    create: { vaultId: vault.id, transactionIndex: BigInt(b.transactionIndex), proposerId: user.id, kind: b.mint ? "spl_transfer" : "sol_transfer", recipient: b.recipient, mint: b.mint, amount: b.amount, category: b.category, memo: b.memo, createSignature: b.signature },
  }));
  await onceMore(() => db.transaction.upsert({ where: { signature_network: { signature: b.signature, network: vault.network } }, update: {}, create: { userId: user.id, network: vault.network, signature: b.signature, kind: "vault_propose", status: "CONFIRMED", wallet: tx.transaction.message.accountKeys[0].pubkey, meta: { vault: vault.id, index: b.transactionIndex } } }));
  const members = await db.vaultMember.findMany({ where: { vaultId: vault.id, userId: { not: null } } });
  for (const m of members) if (m.userId && m.userId !== user.id) await notify(m.userId, "WALLET_ACTIVITY", { title: "notifications.vaultProposal.title", body: "notifications.vaultProposal.body", data: { vault: vault.name }, href: `/app/vaults/${vault.id}` });
  await audit({ action: "vault.proposal_created", category: "tx", actorId: user.id, targetType: "Vault", targetId: vault.id, meta: { index: b.transactionIndex, signature: b.signature } });
  return ok({ note: serialize(row) });
});
