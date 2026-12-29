import "server-only";
/**
 * Automated copy-trading executor (option 5a; automations of kind VAULT go to src/lib/vault/executor.ts, 5b). Runs every minute from the Worker's scheduled job; OFF unless
 * COPY_AUTOMATION_NETWORKS and SWIG_EXECUTOR_KEY are set, and never on mainnet (see ./config.ts).
 *
 * For each enabled automation it:
 *  1. reads the Swig wallet from chain and re-checks the roles (a revoked or changed role disables the automation);
 *  2. reads the followed leaders' recent buys;
 *  3. claims each signal once in the database (unique automation+signal: the replay guard);
 *  4. sizes the buy (follow settings, per-trade size, what is left of the window's cap);
 *  5. screens the token (classic SPL only, no mint or freeze authority) and the quote (price impact);
 *  6. gets Jupiter's swap instructions for the Swig wallet, checks them, wraps them in a Swig sign instruction,
 *     simulates, checks the simulated balances, and only then sends.
 * The executor signs with its own key only. It never sees a user's key, and the chain refuses anything beyond the role.
 */
import {
  AddressLookupTableAccount, ComputeBudgetInstruction, Connection, ComputeBudgetProgram, PublicKey, TransactionInstruction,
  TransactionMessage, VersionedTransaction, type Keypair,
} from "@solana/web3.js";
import { AccountLayout, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import type { CopyAutomation } from "@/generated/prisma/client";
import { rpcUrlFor, type NetworkId } from "@/lib/env";
import { db } from "@/lib/server/db";
import { SERVED } from "@/lib/server/served";
import { rpc } from "@/lib/server/rpc";
import { leaderSignals } from "@/lib/copy-trade/signals";
import { DEFAULT_BOT, screenQuote } from "@/lib/copy-trade/bot";
import { CPMM, buildSwapIxs, findSolPools, quoteExactIn } from "@/lib/solana/cpmm";
import { blockedReason, screenPool } from "@/lib/copy-trade/screens";
import { RISK_DEFAULTS } from "@/lib/copy-trade/risk";
import { FAILURE_STOP, currentFailureStreak } from "@/lib/copy-trade/risk-server";
import { notifyCopySkips, notifyCopyStopped, notifyCopyTrade } from "@/lib/copy-trade/notify";
import { jupQuoteCompact, jupSwapInstructions, type JupIx } from "@/lib/trade/jupiter";
import { automationNetworks, executorKeypair } from "./config";
import { loadSwig } from "./load";
import { buildExecutorSign, checkAutomationRoles, executorPrograms, walletAddress, WSOL_MINT } from "./automation";
import { checkBuyInstructions, checkSimulatedBuy, MAX_ROUTE_ACCOUNTS, planBuy, stripForSwig } from "./plan";
import { runVaultAutomation } from "@/lib/vault/executor";
import { withLease } from "@/lib/server/lease";
import { EXECUTOR_MIN_LAMPORTS } from "@/lib/copy-trade/executor-health";
import { emergencyState } from "@/lib/ops/emergency";

const MAX_AUTOMATIONS_PER_RUN = 25;
const MAX_FOLLOWS = 10;
const MAX_SENDS_PER_AUTOMATION = 3;
/** Priority fee the executor pays (from its own SOL), per compute unit. */
const PRIORITY_MICRO_LAMPORTS = 10_000;
const SWIG_CU_OVERHEAD = 120_000;
const WINDOW_MS = 24 * 60 * 60 * 1000;

type Summary = { network: NetworkId; automations: number; sent: number; skipped: number; failed: number; confirmed: number; executorLowFunds?: true; busy?: true };
/** Longer than any run should take (25 automations); a crashed run frees the network after this. */
const LEASE_MS = 120_000;
/** A webhook-triggered run: only these networks, and only automations of users who follow one of these leaders. */
export type RunScope = { network?: NetworkId; leaders?: readonly string[] };
/** How long the cron waits for a webhook-triggered run on the same network to finish (6 × 5 s). */
const CRON_LEASE_RETRIES = 6;
const CRON_LEASE_WAIT_MS = 5_000;
/**
 * A webhook-triggered run continues after the reply only for a limited time on Workers (about 30 s), so it starts no
 * new automation after this. The cron has no such limit.
 */
export const SCOPED_RUN_BUDGET_MS = 15_000;
/** A claim still PENDING after this was cut off before it was sent or recorded (for example a stopped Worker). */
const STALE_CLAIM_MS = 10 * 60_000;
/** Below this the executor cannot pay fees: the run stops before claiming any signal, so none is used up as failed. */
const MIN_EXECUTOR_LAMPORTS = EXECUTOR_MIN_LAMPORTS;

export async function runCopyAutomation(nowMs = Date.now(), scope: RunScope = {}): Promise<{ off: true } | { runs: Summary[] }> {
  // Emergency switch (admin): no automated trade is sent while it is on. Covers the cron and the webhook.
  if ((await emergencyState(true)).copyAutomation.paused) return { off: true };
  const key = executorKeypair();
  const networks = automationNetworks().filter((n) => !scope.network || n === scope.network);
  if (!key || networks.length === 0) return { off: true };
  const runs: Summary[] = [];
  for (const network of networks) {
    // One run per network at a time (the cron and the webhook can both start one). The replay guard already stops a
    // signal being used twice; the lease also keeps the per-window spending totals each run reads consistent.
    const name = `copy-automation:${network}`;
    const work = () => runNetwork(network, key, nowMs, scope);
    let r = await withLease(name, LEASE_MS, work);
    // The full (cron) run must not lose a minute to a webhook run that only covers a few leaders: wait for it a while.
    // A webhook run that finds the lease taken just stops; the cron covers its leaders.
    for (let i = 0; r.busy && !scope.leaders && i < CRON_LEASE_RETRIES; i++) {
      await new Promise((ok) => setTimeout(ok, CRON_LEASE_WAIT_MS));
      r = await withLease(name, LEASE_MS, work);
    }
    runs.push(r.busy ? { network, automations: 0, sent: 0, skipped: 0, failed: 0, confirmed: 0, busy: true } : r.value);
  }
  return { runs };
}

async function runNetwork(network: NetworkId, key: Keypair, nowMs: number, scope: RunScope): Promise<Summary> {
  const only = scope.leaders ? new Set(scope.leaders) : null;
  // One read per leader per run, however many users follow them (the job runs every minute).
  const signalCache = new Map<string, ReturnType<typeof leaderSignals>>();
  const signalsOf = (leader: string) => {
    if (!signalCache.has(leader)) signalCache.set(leader, leaderSignals(network, leader, 6).catch(() => []));
    return signalCache.get(leader)!;
  };
  const s: Summary = { network, automations: 0, sent: 0, skipped: 0, failed: 0, confirmed: 0 };
  // Expired automations stop on their own; the user turns them on again to continue.
  await db.copyAutomation.updateMany({
    where: { enabled: true, network, expiresAt: { lte: new Date(nowMs) } },
    data: { enabled: false, lastError: "Expired: turn it on again to continue" },
  });
  // Claims cut off mid-run would otherwise block their signal for good and count against the daily cap. They become
  // SKIPPED, not FAILED: an interruption is not the trade's fault and must not count towards the failure stop. If the
  // transaction did reach the chain, the on-chain limits and the per-signal receipt still applied to it.
  await db.copyExecution.updateMany({
    where: { status: "PENDING", createdAt: { lt: new Date(Date.now() - STALE_CLAIM_MS) }, automation: { network } },
    data: { status: "SKIPPED", reason: "interrupted" },
  });
  const c = await confirmSent(network, nowMs);
  s.confirmed += c.confirmed; s.failed += c.failed;
  const users = only ? (await db.copyFollow.findMany({ where: { network, enabled: true, address: { in: [...only] } }, select: { userId: true }, distinct: ["userId"] })).map((f) => f.userId) : null;
  if (users?.length === 0) return s;
  const active = await db.copyAutomation.count({ where: { enabled: true, network, executor: key.publicKey.toBase58() } });
  if (active > 0) {
    const { value: bal } = await rpc<{ value: number }>(network, "getBalance", [key.publicKey.toBase58(), { commitment: "confirmed" }]);
    if (bal < MIN_EXECUTOR_LAMPORTS) return { ...s, executorLowFunds: true };
  }
  const list = await db.copyAutomation.findMany({
    where: { enabled: true, network, executor: key.publicKey.toBase58(), user: { status: { in: SERVED } }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date(nowMs) } }], ...(users ? { userId: { in: users } } : {}) },
    orderBy: { lastRunAt: { sort: "asc", nulls: "first" } }, take: MAX_AUTOMATIONS_PER_RUN,
  });
  const started = Date.now();
  for (const a of list) {
    if (only && Date.now() - started > SCOPED_RUN_BUDGET_MS) break; // the rest wait for the cron, a minute at most
    s.automations++;
    try {
      const r = a.kind === "VAULT" ? await runVaultAutomation(a, key, nowMs, signalsOf, only) : await runOne(a, key, nowMs, signalsOf, only);
      s.sent += r.sent; s.skipped += r.skipped; s.failed += r.failed;
      await notifyCopySkips(a.userId, r.skipped, nowMs).catch((e: Error) => console.error("[copy-bot] notify failed", e.message));
      // updateMany: the row is gone when the user deleted the account during the run; the others must still get their turn.
      await db.copyAutomation.updateMany({ where: { id: a.id }, data: { lastRunAt: new Date(nowMs) } });
      // A run that stopped the automation saved its reason ("Stopped: …"); clear errors only for one still running.
      await db.copyAutomation.updateMany({ where: { id: a.id, enabled: true }, data: { lastError: null } });
    } catch (e) {
      await db.copyAutomation.updateMany({ where: { id: a.id }, data: { lastRunAt: new Date(nowMs), lastError: String((e as Error).message).slice(0, 300) } });
    }
  }
  return s;
}

async function runOne(a: CopyAutomation, key: Keypair, nowMs: number, signalsOf: (leader: string) => ReturnType<typeof leaderSignals>, only: Set<string> | null = null) {
  const out = { sent: 0, skipped: 0, failed: 0 };
  const network = a.network as NetworkId;
  const swig = await loadSwig(network, a.swigAddress);
  const check = swig ? checkAutomationRoles(swig, new PublicKey(a.ownerWallet), key.publicKey, network) : ({ ok: false, reason: "noExecutorRole" } as const);
  if (!swig || !check.ok) {
    const why = `the wallet's roles changed (${check.ok ? "" : check.reason})`;
    await db.copyAutomation.update({ where: { id: a.id }, data: { enabled: false, lastError: `Stopped: ${why}` } });
    await notifyCopyStopped(a.userId, why).catch((e: Error) => console.error("[copy-bot] notify failed", e.message));
    return out;
  }
  const wallet = await walletAddress(swig);
  if (wallet.toBase58() !== a.walletAddress) throw new Error("Wallet address mismatch");
  const cap = check.dailyCapLamports < a.dailyCapLamports ? check.dailyCapLamports : a.dailyCapLamports;
  const stop = async (why: string) => {
    await db.copyAutomation.update({ where: { id: a.id }, data: { enabled: false, lastError: `Stopped: ${why}` } });
    await notifyCopyStopped(a.userId, why).catch((e: Error) => console.error("[copy-bot] notify failed", e.message));
  };
  let streak = await currentFailureStreak(a);
  if (streak >= RISK_DEFAULTS.maxConsecutiveFailures) { await stop(FAILURE_STOP); return out; }

  // A webhook-triggered run reads only the leaders that just traded; the cron reads them all.
  const follows = (await db.copyFollow.findMany({ where: { userId: a.userId, network: a.network, enabled: true }, take: MAX_FOLLOWS, orderBy: { createdAt: "asc" } }))
    .filter((f) => !only || only.has(f.address));
  const spentAgg = await db.copyExecution.aggregate({
    _sum: { lamports: true },
    where: { automationId: a.id, status: { in: ["PENDING", "SENT", "CONFIRMED"] }, createdAt: { gte: new Date(nowMs - WINDOW_MS) } },
  });
  let spent = spentAgg._sum.lamports ?? 0n;
  const nowSec = Math.floor(nowMs / 1000);
  const enabledAtSec = Math.floor((a.enabledAt ?? a.updatedAt).getTime() / 1000);
  const blocks = await db.copyBlock.findMany({ select: { kind: true, value: true, network: true } });

  for (const f of follows) {
    if (out.sent >= MAX_SENDS_PER_AUTOMATION) break;
    const signals = [...(await signalsOf(f.address))].reverse(); // oldest first (copy: the cached list is shared)
    for (const sig of signals) {
      if (out.sent >= MAX_SENDS_PER_AUTOMATION) break;
      const planned = planBuy({ signal: sig, follow: f, automation: { maxTradeLamports: a.maxTradeLamports, dailyCapLamports: cap, enabledAtSec }, spentInWindowLamports: spent, nowSec });
      const blocked = "skip" in planned ? null : blockedReason(blocks, network, f.address, sig.mint);
      const plan = blocked ? { skip: blocked } : planned;
      if ("skip" in plan && (plan.skip === "side" || plan.skip === "stale" || plan.skip === "beforeStart" || plan.skip === "sameMint")) continue; // not recorded: not a candidate
      // Replay guard: one row per (automation, signal). A second run, or a concurrent one, cannot claim it again.
      const claimed = await db.copyExecution.create({
        data: { automationId: a.id, leader: f.address, signalSignature: sig.signature, mint: sig.mint, lamports: "lamports" in plan ? plan.lamports : 0n },
      }).catch((e: { code?: string }) => { if (e.code === "P2002") return null; throw e; });
      if (!claimed) continue;
      if ("skip" in plan) {
        await db.copyExecution.update({ where: { id: claimed.id }, data: { status: "SKIPPED", lamports: 0n, reason: plan.skip } });
        out.skipped++; continue;
      }
      spent += plan.lamports;
      const r = await executeBuy({ network, swig, key, wallet, mint: sig.mint, lamports: plan.lamports, slippageBps: Math.min(f.slippageBps, 300), maxImpactBps: a.maxImpactBps, nowSec })
        .catch((e: Error) => ({ status: "FAILED" as const, reason: e.message }));
      if (r.status !== "SENT") spent -= plan.lamports;
      await db.copyExecution.update({
        where: { id: claimed.id },
        data: { status: r.status, reason: "reason" in r ? String(r.reason).slice(0, 300) : null, signature: "signature" in r ? r.signature : null, lamports: r.status === "SENT" ? plan.lamports : 0n },
      });
      if (r.status === "SENT") { out.sent++; streak = 0; } else if (r.status === "SKIPPED") out.skipped++; else { out.failed++; streak++; }
      if (streak >= RISK_DEFAULTS.maxConsecutiveFailures) { await stop(FAILURE_STOP); return out; }
    }
  }
  return out;
}

type BuyResult = { status: "SENT"; signature: string } | { status: "SKIPPED" | "FAILED"; reason: string };

const toIx = (j: JupIx) => new TransactionInstruction({
  programId: new PublicKey(j.programId),
  keys: j.accounts.map((k) => ({ pubkey: new PublicKey(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })),
  data: Buffer.from(j.data, "base64"),
});

async function executeBuy(p: BuyArgs & { swig: NonNullable<Awaited<ReturnType<typeof loadSwig>>>; key: Keypair }): Promise<BuyResult> {
  // Token screen: classic SPL Token only, nobody can mint more or freeze holders.
  const m = await rpc<{ value: { owner: string; data: { parsed?: { info?: { mintAuthority: string | null; freezeAuthority: string | null } } } } | null }>(p.network, "getAccountInfo", [p.mint, { encoding: "jsonParsed" }]);
  const info = m.value?.data.parsed?.info;
  if (!m.value || m.value.owner !== TOKEN_PROGRAM_ID.toBase58() || !info) return { status: "SKIPPED", reason: "unsupportedToken" };
  if (info.mintAuthority) return { status: "SKIPPED", reason: "mintAuthority" };
  if (info.freezeAuthority) return { status: "SKIPPED", reason: "freezeAuthority" };

  const route = p.network === "mainnet" ? await jupiterRoute(p) : await cpmmRoute(p);
  if ("status" in route) return route;
  const inner = stripForSwig(route.ixs, p.wallet);
  const swapProgram = executorPrograms(p.network)[0];
  const bad = checkBuyInstructions(inner, route.swap, p.wallet, new PublicKey(p.mint), swapProgram);
  if (bad) return { status: "FAILED", reason: `route refused: ${bad}` };
  const cuLimit = route.cuLimit;
  const signIxs = await buildExecutorSign(p.swig, p.key.publicKey, inner);
  const { value: bh } = await rpc<{ value: { blockhash: string } }>(p.network, "getLatestBlockhash", [{ commitment: "confirmed" }]);
  const msg = new TransactionMessage({
    payerKey: p.key.publicKey, recentBlockhash: bh.blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: Math.min(1_400_000, cuLimit + SWIG_CU_OVERHEAD) }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICRO_LAMPORTS }),
      ...signIxs,
    ],
  }).compileToV0Message(route.alts);
  const tx = new VersionedTransaction(msg);
  tx.sign([p.key]);
  let raw: Uint8Array;
  try { raw = tx.serialize(); } catch { return { status: "SKIPPED", reason: "transaction too large" }; }
  const b64 = Buffer.from(raw).toString("base64");

  // Simulate and check what the wallet would actually get and spend.
  const outAta = getAssociatedTokenAddressSync(new PublicKey(p.mint), p.wallet, true, TOKEN_PROGRAM_ID);
  const addrs = [p.wallet.toBase58(), outAta.toBase58()];
  const before = await rpc<{ value: ({ lamports: number; data: [string, string] } | null)[] }>(p.network, "getMultipleAccounts", [addrs, { encoding: "base64", commitment: "confirmed" }]);
  const sim = await rpc<{ value: { err: unknown; logs: string[] | null; accounts: ({ lamports: number; data: [string, string] } | null)[] | null } }>(p.network, "simulateTransaction", [b64, { encoding: "base64", commitment: "confirmed", accounts: { encoding: "base64", addresses: addrs } }]);
  if (sim.value.err) return { status: "FAILED", reason: `simulation failed: ${JSON.stringify(sim.value.err).slice(0, 200)}` };
  const tokenAmt = (a: { data: [string, string] } | null | undefined) => (a && a.data[0] ? AccountLayout.decode(Buffer.from(a.data[0], "base64")).amount : 0n);
  const verdict = checkSimulatedBuy({
    solBefore: BigInt(before.value[0]?.lamports ?? 0), solAfter: BigInt(sim.value.accounts?.[0]?.lamports ?? 0),
    outBefore: tokenAmt(before.value[1]), outAfter: tokenAmt(sim.value.accounts?.[1]),
    lamports: p.lamports, minOut: route.minOut,
  });
  if (verdict) return { status: "FAILED", reason: `simulation refused: ${verdict}` };

  const signature = await rpc<string>(p.network, "sendTransaction", [b64, { encoding: "base64", skipPreflight: true, maxRetries: 3 }]);
  return { status: "SENT", signature };
}

type BuyArgs = { network: NetworkId; wallet: PublicKey; mint: string; lamports: bigint; slippageBps: number; maxImpactBps: number; nowSec: number };
type Route = { ixs: TransactionInstruction[]; swap: TransactionInstruction; alts: AddressLookupTableAccount[]; cuLimit: number; minOut: bigint };
type Skip = { status: "SKIPPED" | "FAILED"; reason: string };
const impactSkip = (pct: number | null, maxImpactBps: number) => screenQuote({ priceImpactPct: pct }, { ...DEFAULT_BOT, maxImpactPct: maxImpactBps / 100 });

/** Mainnet: Jupiter, with a bounded route size, as separate instructions for the Swig wallet. */
async function jupiterRoute(p: BuyArgs): Promise<Route | Skip> {
  const quote = await jupQuoteCompact({ inputMint: WSOL_MINT, outputMint: p.mint, amount: p.lamports.toString(), slippageBps: p.slippageBps, maxAccounts: MAX_ROUTE_ACCOUNTS }).catch(() => null);
  if (!quote) return { status: "SKIPPED", reason: "noQuote" };
  const impact = Number(quote.priceImpactPct) * 100;
  const q = impactSkip(Number.isFinite(impact) ? impact : null, p.maxImpactBps);
  if (q) return { status: "SKIPPED", reason: q };
  if (quote.inAmount !== p.lamports.toString() || quote.outputMint !== p.mint || quote.inputMint !== WSOL_MINT) return { status: "FAILED", reason: "quote does not match the request" };
  const ins = await jupSwapInstructions(quote, p.wallet.toBase58());
  const swap = toIx(ins.swapInstruction);
  let cuLimit = 400_000;
  for (const j of ins.computeBudgetInstructions) {
    const ix = toIx(j);
    if (ComputeBudgetInstruction.decodeInstructionType(ix) === "SetComputeUnitLimit") cuLimit = ComputeBudgetInstruction.decodeSetComputeUnitLimit(ix).units;
  }
  return {
    ixs: [...ins.setupInstructions.map(toIx), swap, ...(ins.cleanupInstruction ? [toIx(ins.cleanupInstruction)] : []), ...(ins.otherInstructions ?? []).map(toIx)],
    swap, alts: await loadAlts(p.network, ins.addressLookupTableAddresses), cuLimit, minOut: BigInt(quote.otherAmountThreshold),
  };
}

/** Devnet: straight to the deepest Raydium CPMM SOL pool for the token (Jupiter has no devnet liquidity). */
async function cpmmRoute(p: BuyArgs): Promise<Route | Skip> {
  const connection = new Connection(rpcUrlFor(p.network), "confirmed");
  const [pool] = await findSolPools(connection, new PublicKey(p.mint), "devnet").catch(() => []);
  if (!pool) return { status: "SKIPPED", reason: "noPool" };
  const screened = screenPool(pool, p.lamports, p.network, p.nowSec);
  if (screened) return { status: "SKIPPED", reason: screened };
  const q = quoteExactIn(pool, "buy", p.lamports, p.slippageBps);
  if (!q) return { status: "SKIPPED", reason: "noQuote" };
  const skip = impactSkip(q.priceImpactPct, p.maxImpactBps);
  if (skip) return { status: "SKIPPED", reason: skip };
  const ixs = buildSwapIxs({ owner: p.wallet, state: pool, side: "buy", amountIn: q.amountIn, minOut: q.minOut });
  const swap = ixs.find((ix) => ix.programId.equals(CPMM.devnet.programId));
  if (!swap) return { status: "FAILED", reason: "swap instruction missing" };
  return { ixs, swap, alts: [], cuLimit: 200_000, minOut: q.minOut };
}

async function loadAlts(network: NetworkId, addrs: string[]) {
  if (addrs.length === 0) return [];
  const r = await rpc<{ value: ({ data: [string, string] } | null)[] }>(network, "getMultipleAccounts", [addrs, { encoding: "base64" }]);
  return r.value.flatMap((a, i) => (a ? [new AddressLookupTableAccount({ key: new PublicKey(addrs[i]), state: AddressLookupTableAccount.deserialize(Buffer.from(a.data[0], "base64")) })] : []));
}

/** Settles earlier sends: confirmed, failed on-chain, or expired (never landed). */
async function confirmSent(network: NetworkId, nowMs: number) {
  const rows = await db.copyExecution.findMany({ where: { status: "SENT", automation: { network } }, take: 100, orderBy: { createdAt: "asc" }, include: { automation: { select: { userId: true } } } });
  const tell = (r: (typeof rows)[number], ok: boolean) => notifyCopyTrade(r.automation.userId, { side: r.side, mint: r.mint, lamports: r.lamports, pnlLamports: ok ? r.pnlLamports : null, network, ok })
    .catch((e: Error) => console.error("[copy-bot] notify failed", e.message));
  const res = { confirmed: 0, failed: 0 };
  if (rows.length === 0) return res;
  const st = await rpc<{ value: ({ err: unknown; confirmationStatus?: string } | null)[] }>(network, "getSignatureStatuses", [rows.map((r) => r.signature!), { searchTransactionHistory: true }]);
  for (const [i, r] of rows.entries()) {
    const s = st.value[i];
    if (s && s.err == null && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) {
      await db.copyExecution.update({ where: { id: r.id }, data: { status: "CONFIRMED" } }); res.confirmed++;
      await tell(r, true);
    } else if (s && s.err != null) {
      await db.copyExecution.update({ where: { id: r.id }, data: { status: "FAILED", lamports: 0n, pnlLamports: null, reason: `on-chain error: ${JSON.stringify(s.err).slice(0, 200)}` } }); res.failed++;
      await tell(r, false);
    } else if (!s && nowMs - r.updatedAt.getTime() > 3 * 60_000) {
      await db.copyExecution.update({ where: { id: r.id }, data: { status: "FAILED", lamports: 0n, pnlLamports: null, reason: "expired: never landed" } }); res.failed++;
      await tell(r, false);
    }
  }
  return res;
}
