import "server-only";
import bs58 from "bs58";
import { PublicKey } from "@solana/web3.js";
import { rpc } from "./rpc";
import { ACCOUNTS_PER_CALL, readSale } from "./launchpad-sale";
import { cached } from "@/lib/market/cache";
import { CONTRIBUTION_DISCRIMINATOR, LAUNCHPAD_PROGRAM_ID, SALE_SIZE, decodeContribution, decodeSale, quoteVaultPda, salePhase, serializeSale, tokenVaultPda, type SaleState } from "@/lib/launchpad/program";
import { activityFromTx, buildPassport, fingerprint, type Activity, type ActivityTx, type MintFacts } from "@/lib/launchpad/passport";
import type { NetworkId } from "@/lib/env";

type ParsedAccount = { data: { parsed?: { type: string; info: Record<string, unknown> } } } | null;
type SaleAccounts = { mint: MintFacts | null; vaultTokens: bigint | null };

/**
 * Mint facts and token vault balance of several sales, two accounts per sale, in one call per 50 sales. Null means the
 * account does not exist; a read that fails throws, so it never counts as an empty vault in a grade (BUG-056).
 */
async function saleAccounts(network: NetworkId, sales: SaleState[]): Promise<SaleAccounts[]> {
  const addresses = sales.flatMap((s) => [s.tokenMint.toBase58(), tokenVaultPda(s.address).toBase58()]);
  const accs: ParsedAccount[] = [];
  for (let i = 0; i < addresses.length; i += ACCOUNTS_PER_CALL) {
    accs.push(...(await rpc<{ value: ParsedAccount[] }>(network, "getMultipleAccounts", [addresses.slice(i, i + ACCOUNTS_PER_CALL), { encoding: "jsonParsed", commitment: "confirmed" }])).value);
  }
  return sales.map((_, i) => {
    const m = accs[2 * i]?.data.parsed, v = accs[2 * i + 1]?.data.parsed;
    const mi = m?.type === "mint" ? (m.info as { mintAuthority: string | null; freezeAuthority: string | null; supply: string; decimals: number }) : null;
    return {
      mint: mi && { mintAuthority: mi.mintAuthority ?? null, freezeAuthority: mi.freezeAuthority ?? null, supply: BigInt(mi.supply), decimals: mi.decimals },
      vaultTokens: v?.type === "account" ? BigInt((v.info as { tokenAmount: { amount: string } }).tokenAmount.amount) : null,
    };
  });
}

/** Every contribution account of the sale (program-owned, discriminator + sale key at offset 8). */
export async function saleContributions(network: NetworkId, sale: string) {
  const r = await rpc<{ pubkey: string; account: { data: [string, string] } }[]>(network, "getProgramAccounts", [LAUNCHPAD_PROGRAM_ID, {
    encoding: "base64", commitment: "confirmed",
    filters: [{ memcmp: { offset: 0, bytes: bs58.encode(Uint8Array.from(CONTRIBUTION_DISCRIMINATOR)) } }, { memcmp: { offset: 8, bytes: sale } }],
  }]);
  return r.flatMap((a) => {
    const c = decodeContribution(Buffer.from(a.account.data[0], "base64"));
    return c && c.sale.toBase58() === sale ? [{ contributor: c.contributor.toBase58(), amount: c.refunded ? 0n : c.amount }] : [];
  });
}

/** The Integrity Passport for any OZRAN sale, from the chain only. Cached 30 s per sale. */
export function salePassport(network: NetworkId, sale: string) {
  return cached(`passport:${network}:${sale}`, 30_000, async () => {
    const s = await readSale(network, sale);
    if (!s) return null;
    const [[{ mint, vaultTokens }], contribs, slot] = await Promise.all([
      saleAccounts(network, [s]),
      saleContributions(network, sale),
      rpc<number>(network, "getSlot", [{ commitment: "confirmed" }]),
    ]);
    const now = Math.floor(Date.now() / 1000);
    const p = buildPassport({ sale: s, mint, vaultTokens, contributions: contribs.map((c) => c.amount), now });
    // The fingerprint covers the facts and the result, not the clock, so two runs on the same state match.
    const facts = { sale: serializeSale(s), mint, vaultTokens, contributions: contribs.map((c) => [c.contributor, c.amount]).sort(), checks: p.checks, score: p.score, grade: p.grade };
    return {
      network, sale, slot, programId: LAUNCHPAD_PROGRAM_ID, phase: salePhase(s, now),
      state: serializeSale(s), mint: mint && { ...mint, supply: mint.supply.toString() },
      vaultTokens: vaultTokens?.toString() ?? null,
      checks: p.checks, score: p.score, grade: p.grade,
      concentration: { ...p.concentration, total: p.concentration.total.toString() },
      topContributors: contribs.sort((a, b) => (b.amount > a.amount ? 1 : -1)).slice(0, 10).map((c) => ({ wallet: c.contributor, amount: c.amount.toString() })),
      fingerprint: await fingerprint(facts), evaluatedAt: now,
    };
  }, { staleOnError: true });
}

/** Recent launchpad transactions of a sale: contributions, refunds, claims, finalisation. Cached 12 s. */
export function saleActivity(network: NetworkId, sale: string, limit = 15) {
  return cached(`sale-activity:${network}:${sale}:${limit}`, 12_000, async () => {
    const sigs = await rpc<{ signature: string }[]>(network, "getSignaturesForAddress", [sale, { limit, commitment: "confirmed" }]);
    const quoteVault = quoteVaultPda(new PublicKey(sale)).toBase58();
    const items: Activity[] = [];
    for (const { signature } of sigs) {
      const tx = await rpc<ActivityTx | null>(network, "getTransaction", [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]).catch(() => null);
      const a = tx && activityFromTx(tx, LAUNCHPAD_PROGRAM_ID, quoteVault);
      if (a) items.push(a);
    }
    return items;
  }, { staleOnError: true });
}

/**
 * Every OZRAN sale account on the network (listed on OZRAN or not), newest start first, with its passport grade.
 * A Worker on the Free plan may make 50 outside calls per request, so this must not grow with the number of sales: one
 * call for all sales, one for the mints and vaults of the listed ones, and one per listed sale for its contributions
 * (BUG-056: it was one plus six per sale, and with nine sales the last ones lost their grade).
 */
export function allSales(network: NetworkId, limit = 12) {
  return cached(`all-sales:${network}:${limit}`, 30_000, async () => {
    const accs = await rpc<{ pubkey: string; account: { data: [string, string] } }[]>(network, "getProgramAccounts", [LAUNCHPAD_PROGRAM_ID, {
      encoding: "base64", commitment: "confirmed", filters: [{ dataSize: SALE_SIZE }],
    }]);
    const states = accs.flatMap((a) => decodeSale(new PublicKey(a.pubkey), Buffer.from(a.account.data[0], "base64")) ?? []);
    const listed = states.sort((a, b) => b.startTs - a.startTs).slice(0, limit);
    const facts = listed.length ? await saleAccounts(network, listed) : [];
    const now = Math.floor(Date.now() / 1000);
    return Promise.all(listed.map(async (s, i) => {
      const contribs = await saleContributions(network, s.address.toBase58()).catch(() => null);
      const p = contribs && buildPassport({ sale: s, ...facts[i], contributions: contribs.map((c) => c.amount), now });
      return {
        sale: s.address.toBase58(), tokenMint: s.tokenMint.toBase58(), phase: salePhase(s, now),
        totalRaised: s.totalRaised.toString(), hardCap: s.hardCap.toString(), softCap: s.softCap.toString(),
        contributors: s.contributors, startTs: s.startTs, endTs: s.endTs, grade: p?.grade ?? null, score: p?.score ?? null,
      };
    }));
  }, { staleOnError: true });
}
