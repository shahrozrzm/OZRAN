import "server-only";
import { PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { rpc } from "./rpc";
import { Errors } from "./api";
import { db } from "./db";
import { decodeMultisig, decodeProgramConfig, decodeProposal, programConfigPda, proposalPda, SQUADS_PROGRAM_ID, type ProposalView } from "@/lib/solana/squads";
import type { NetworkId } from "@/lib/env";

type RawAcc = { value: { owner: string; data: [string, string]; lamports: number } | null };

export async function readMultisig(network: NetworkId, address: string) {
  const r = await rpc<RawAcc>(network, "getAccountInfo", [address, { encoding: "base64", commitment: "confirmed" }]);
  if (!r.value || r.value.owner !== SQUADS_PROGRAM_ID.toBase58()) return null;
  try { return decodeMultisig(Buffer.from(r.value.data[0], "base64")); } catch { return null; }
}

export async function readProgramConfig(network: NetworkId) {
  const r = await rpc<RawAcc>(network, "getAccountInfo", [programConfigPda().toBase58(), { encoding: "base64" }]);
  if (!r.value) throw Errors.unavailable("Squads program config not found on this network");
  return decodeProgramConfig(Buffer.from(r.value.data[0], "base64"));
}

/** Most recent proposals (newest first), read from chain. */
export async function readProposals(network: NetworkId, multisig: string, latest: bigint, count = 20): Promise<ProposalView[]> {
  const ms = new PublicKey(multisig);
  const idx: bigint[] = [];
  for (let i = latest; i >= 1n && idx.length < count; i--) idx.push(i);
  if (!idx.length) return [];
  const r = await rpc<{ value: ({ data: [string, string] } | null)[] }>(network, "getMultipleAccounts", [idx.map((i) => proposalPda(ms, i).toBase58()), { encoding: "base64", commitment: "confirmed" }]);
  return r.value.flatMap((a, i) => {
    if (!a) return [{ index: idx[i].toString(), status: "NoProposal", approved: [], rejected: [], cancelled: [] }];
    try { return [decodeProposal(Buffer.from(a.data[0], "base64"))]; } catch { return []; }
  });
}

/** Serialize an unsigned legacy transaction for the member's wallet to sign. */
export async function unsignedTx(network: NetworkId, feePayer: PublicKey, ixs: TransactionInstruction[]) {
  const { value } = await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>(network, "getLatestBlockhash", [{ commitment: "confirmed" }]);
  const tx = new Transaction({ feePayer, blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight }).add(...ixs);
  return { transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"), lastValidBlockHeight: value.lastValidBlockHeight };
}

/**
 * The vaults a user may see: created by them, or with one of their linked wallets as a member. Decided by the wallets
 * linked now: `VaultMember.userId` is only what was known when the vault was added (BUG-050).
 */
export async function vaultsOf(userId: string) {
  const wallets = (await db.wallet.findMany({ where: { userId }, select: { address: true } })).map((w) => w.address);
  return { wallets, where: { OR: [{ createdById: userId }, { members: { some: { address: { in: wallets } } } }] } };
}

export async function loadVaultFor(userId: string, id: string) {
  const { wallets, where } = await vaultsOf(userId);
  const vault = await db.vault.findFirst({ where: { id, ...where }, include: { members: true } });
  if (!vault) throw Errors.notFound("Vault");
  return { vault, wallets };
}

/** Accounts that own a member wallet of the vault now, each once. */
export async function vaultMemberAccounts(members: { address: string }[]) {
  const owners = await db.wallet.findMany({ where: { address: { in: members.map((m) => m.address) } }, select: { userId: true } });
  return [...new Set(owners.map((o) => o.userId))];
}

