import { ok, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { loadVaultFor } from "@/lib/server/vaults";
import { requireUser } from "@/lib/server/session";
import { cached } from "@/lib/market/cache";
import { readMultisig, readProposals } from "@/lib/server/vaults";
import { noteMatches } from "@/lib/solana/squads";
import { scanWalletHoldings } from "@/lib/solana/scan-wallet";

/** Vault detail: everything financial is read live from chain; the DB only adds labels and proposal notes. */
export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user } = await requireUser();
  const { vault, wallets } = await loadVaultFor(user.id, (await params).id);
  const holdings = await cached(`vault:${vault.network}:${vault.address}`, 30_000, () => scanWalletHoldings(vault.address, vault.network)).catch(() => null);
  let onchain = null, proposals: Awaited<ReturnType<typeof readProposals>> = [];
  if (vault.custody === "SQUADS_V4" && vault.multisig) {
    onchain = await readMultisig(vault.network, vault.multisig);
    if (onchain) proposals = await readProposals(vault.network, vault.multisig, onchain.transactionIndex, 20);
  }
  const notes = await db.vaultTransaction.findMany({ where: { vaultId: vault.id } });
  const byIndex = new Map(notes.map((n) => [n.transactionIndex.toString(), n]));
  return ok(serialize({
    vault,
    myWallets: wallets.filter((w) => onchain?.members.some((m) => m.key === w)),
    onchain: onchain ? { ...onchain, transactionIndex: onchain.transactionIndex.toString(), staleTransactionIndex: onchain.staleTransactionIndex.toString() } : null,
    holdings,
    // `action` is the truth. A note that says something else is not passed on, only that it did (BUG-080).
    proposals: proposals.map((p) => {
      const note = byIndex.get(p.index) ?? null;
      const wrong = !!note && !!p.action && !noteMatches(p.action, note);
      return { ...p, stale: onchain ? BigInt(p.index) <= onchain.staleTransactionIndex : false, note: wrong ? null : note, noteWrong: wrong };
    }),
    readAt: new Date().toISOString(),
  }));
});
