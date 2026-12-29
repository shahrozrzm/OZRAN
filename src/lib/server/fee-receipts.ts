import "server-only";
import { db } from "./db";
import { getPrices } from "@/lib/market";
import { parseReceiptNo } from "@/lib/finance/receipt-no";
import { NATIVE_MINT } from "@/lib/solana/constants";
import { TERMS_VERSION } from "@/lib/legal";
import type { NetworkId } from "@/lib/env";
import type { FeeKey } from "./fees";
import type { Prisma } from "@/generated/prisma/client";

/**
 * The one place that writes fee receipts (CR-07). A receipt exists only for a payment the chain shows: callers take the
 * amount, the payer, the recipient and the time from the confirmed transaction, never from a browser. There is one
 * receipt per transaction and kind of fee; writing it again changes nothing.
 */
export type FeePaid = {
  feeKey: Extract<FeeKey, "token_creation" | "trading_bps" | "curve_trade_bps">;
  network: NetworkId; signature: string; payer: string; treasury: string; lamports: bigint; paidAt: Date; description: string;
  mint?: string | null; creationId?: string | null;
  /** The account that paid, when the caller knows it; else the account that owns the paying wallet, if there is one. */
  userId?: string | null;
};
/** Works on the shared client and inside a transaction. */
type Client = Pick<typeof db, "feeReceipt" | "wallet">;

/** A live price counts as the price of a payment for this long. */
const PRICE_WINDOW_MS = 3_600_000;

/**
 * What is kept next to a payment: the value of SOL in dollars at that time (real SOL only) and the Terms in force. A payment
 * found later than an hour after it was made gets no value: it is never estimated. Call this outside a transaction.
 */
export async function paymentFacts(network: NetworkId, paidAt: Date) {
  const live = network === "mainnet" && Math.abs(Date.now() - paidAt.getTime()) < PRICE_WINDOW_MS;
  const solUsd = live ? await getPrices([NATIVE_MINT]).then((p) => p[NATIVE_MINT]?.usdPrice ?? null).catch(() => null) : null;
  return { solUsd, termsVersion: paidAt.getTime() >= Date.parse(TERMS_VERSION) ? TERMS_VERSION : null };
}

/** The receipt of a payment, outside a transaction. False when it already has one. */
export async function recordFee(fee: FeePaid): Promise<boolean> {
  const { signature, network, feeKey } = fee;
  if (await db.feeReceipt.findUnique({ where: { signature_network_feeKey: { signature, network, feeKey } }, select: { id: true } })) return false;
  return writeReceipt(db, fee, await paymentFacts(network, fee.paidAt));
}

/** False when this payment already has its receipt. */
export async function writeReceipt(client: Client, fee: FeePaid, facts: Awaited<ReturnType<typeof paymentFacts>>): Promise<boolean> {
  const { payer, userId, ...rest } = fee;
  const owner = userId ?? (await client.wallet.findUnique({ where: { address: payer }, select: { userId: true } }))?.userId ?? null;
  const { count } = await client.feeReceipt.createMany({
    data: [{
      ...rest, payerWallet: payer, userId: owner, termsVersion: facts.termsVersion,
      solUsd: facts.solUsd, usdValue: facts.solUsd == null ? null : ((Number(fee.lamports) / 1e9) * facts.solUsd).toFixed(6),
    }],
    skipDuplicates: true,
  });
  return count === 1;
}

/** A payment as a ticket shows it, with what was paid back of it. */
export const PAYMENT = {
  id: true, number: true, mainnetNumber: true, network: true, lamports: true, paidAt: true, description: true, payerWallet: true, treasury: true, signature: true,
  refunds: { select: { id: true, lamports: true, signature: true, refundedAt: true, reason: true }, orderBy: { refundedAt: "asc" } },
} satisfies Prisma.FeeReceiptSelect;

/** What a search in the ledger means: a receipt number, a transaction, or a wallet that paid or was paid. */
export const ledgerSearch = (text: string): Prisma.FeeReceiptWhereInput =>
  parseReceiptNo(text) ?? { OR: [{ signature: text }, { payerWallet: text }, { treasury: text }] };

/** The receipts an account may see: its own, and those of its wallets that were paid without signing in. */
export async function receiptsOf(userId: string) {
  const wallets = await db.wallet.findMany({ where: { userId }, select: { address: true } });
  return { OR: [{ userId }, { userId: null, payerWallet: { in: wallets.map((w) => w.address) } }] };
}
