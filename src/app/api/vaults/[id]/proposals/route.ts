import { z } from "zod";
import { PublicKey } from "@solana/web3.js";
import { ok, parseJson, route, Errors, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { onceMore } from "@/lib/server/db-errors";
import { requireActiveUser } from "@/lib/server/session";
import { limitAccountWrites } from "@/lib/server/write-limits";
import { rpc } from "@/lib/server/rpc";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { noteMatches, proposalPda } from "@/lib/solana/squads";
import { zAddress, zSignature, zText } from "@/lib/server/validators";
import { zBaseAmount } from "@/lib/trade/validate";
import { loadVaultFor, readProposalAction, vaultMemberAccounts } from "@/lib/server/vaults";

/**
 * Attach OZRAN notes (category, memo, decoded transfer) to a proposal after its creation transaction
 * is confirmed and the proposal account exists on-chain. Status always comes from chain, not from here. Only the wallet
 * that created the proposal may describe it, and only with the transfer the chain holds (BUG-080).
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requireActiveUser();
  await limitAccountWrites(user.id);
  const { vault, wallets } = await loadVaultFor(user.id, (await params).id);
  if (!vault.multisig) throw Errors.badRequest("Not a multisig vault");
  const b = await parseJson(req, z.object({ signature: zSignature, transactionIndex: z.string().regex(/^\d{1,18}$/), recipient: zAddress, mint: zAddress.optional(), amount: zBaseAmount, category: zText(32).optional(), memo: zText(200).optional() }));
  const tx = await rpc<{ meta: { err: unknown } | null; transaction: { message: { accountKeys: { pubkey: string; signer: boolean }[] } } } | null>(vault.network, "getTransaction", [b.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]);
  if (!tx || tx.meta?.err) throw Errors.badRequest("Proposal transaction not confirmed");
  const pda = proposalPda(new PublicKey(vault.multisig), BigInt(b.transactionIndex)).toBase58();
  if (!tx.transaction.message.accountKeys.some((k) => k.pubkey === pda)) throw Errors.badRequest("Transaction did not create this proposal");
  const real = await readProposalAction(vault.network, vault.multisig, BigInt(b.transactionIndex));
  if (!real) throw Errors.badRequest("The proposal's transaction could not be read on-chain");
  if (!wallets.includes(real.creator)) throw Errors.forbidden("Only the wallet that created this proposal can describe it");
  if (!noteMatches(real.action, { recipient: b.recipient, mint: b.mint ?? null, amount: b.amount })) throw Errors.badRequest("The note does not match the transfer on-chain");
  const known = await db.vaultTransaction.findUnique({ where: { vaultId_transactionIndex: { vaultId: vault.id, transactionIndex: BigInt(b.transactionIndex) } } });
  if (known) return ok({ note: serialize(known) }); // a repeated request must not tell every member again
  const row = await onceMore(() => db.vaultTransaction.upsert({
    where: { vaultId_transactionIndex: { vaultId: vault.id, transactionIndex: BigInt(b.transactionIndex) } },
    update: {},
    create: { vaultId: vault.id, transactionIndex: BigInt(b.transactionIndex), proposerId: user.id, kind: b.mint ? "spl_transfer" : "sol_transfer", recipient: b.recipient, mint: b.mint, amount: b.amount, category: b.category, memo: b.memo, createSignature: b.signature },
  }));
  await onceMore(() => db.transaction.upsert({ where: { signature_network: { signature: b.signature, network: vault.network } }, update: {}, create: { userId: user.id, network: vault.network, signature: b.signature, kind: "vault_propose", status: "CONFIRMED", wallet: tx.transaction.message.accountKeys[0].pubkey, meta: { vault: vault.id, index: b.transactionIndex } } }));
  for (const member of await vaultMemberAccounts(vault.members)) if (member !== user.id) await notify(member, "WALLET_ACTIVITY", { title: "notifications.vaultProposal.title", body: "notifications.vaultProposal.body", data: { vault: vault.name }, href: `/app/vaults/${vault.id}` });
  await audit({ action: "vault.proposal_created", category: "tx", actorId: user.id, targetType: "Vault", targetId: vault.id, meta: { index: b.transactionIndex, signature: b.signature } });
  return ok({ note: serialize(row) });
});
