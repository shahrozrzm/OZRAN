import "server-only";
/**
 * Vault automation (Phase 5b, devnet): copies a followed leader's buys AND sells inside the user's trading vault.
 * Called by the scheduled executor (src/lib/swig/executor.ts) for automations of kind VAULT.
 *
 * The program checks everything that protects funds on-chain (executor, pause, expiry, freshness, replay receipt,
 * caps, sell count, mint rules, account fence, output and spend after the swap). The server adds: reading the vault
 * back each run (and stopping if it changed), claiming each signal once in the database, sizing, a token screen,
 * a price-impact screen, and a simulation before sending.
 */
import { ComputeBudgetProgram, Connection, PublicKey, TransactionMessage, VersionedTransaction, type AccountMeta, type Keypair } from "@solana/web3.js";
import { AccountLayout, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import type { CopyAutomation } from "@/generated/prisma/client";
import { rpcUrlFor, type NetworkId } from "@/lib/env";
import { db } from "@/lib/server/db";
import { rpc } from "@/lib/server/rpc";
import type { leaderSignals } from "@/lib/copy-trade/signals";
import { DEFAULT_BOT, screenQuote } from "@/lib/copy-trade/bot";
import { CPMM, buildSwapIxs, findSolPools, quoteExactIn, type PoolState } from "@/lib/solana/cpmm";
import { planBuy } from "@/lib/swig/plan";
import { blockedReason, screenPool } from "@/lib/copy-trade/screens";
import { RISK_DEFAULTS, costShare, dailyLossTripped } from "@/lib/copy-trade/risk";
import { FAILURE_STOP, currentFailureStreak, realisedPnl24h } from "@/lib/copy-trade/risk-server";
import { notifyCopyExit, notifyCopyStopped } from "@/lib/copy-trade/notify";
import { EXIT_CHECK_EVERY_MS, MAX_EXIT_POSITIONS, changePct, exitAlert } from "@/lib/copy-trade/exits";
import {
  WSOL, buildExecuteBuy, buildExecuteExit, buildExecuteSell, exitFloorBps, feeOf, signalId, swapBudget, treasuryWsol, vaultAta, vaultContext,
  type FeeConfigState, type TermsState, type VaultContext,
} from "./program";
import { loadFeeConfig, loadPosition, loadTerms, loadVault } from "./server";
import { VAULT_MAX_SIGNAL_AGE_SEC, checkVault, planSell, sellAmount } from "./plan";

const MAX_FOLLOWS = 10;
const MAX_SENDS = 3;
const PRIORITY_MICRO_LAMPORTS = 10_000;
const CU_LIMIT = 400_000;
const WINDOW_MS = 24 * 60 * 60 * 1000;
type Result = { status: "SENT"; signature: string; pnlLamports?: bigint } | { status: "SKIPPED" | "FAILED"; reason: string };
import { EXIT_LEADER } from "./exit-leader";
type Outcome = Result | { status: "RETRY"; reason: string };

/**
 * A network hiccup (rate limit, timeout, unreachable RPC): nothing was decided about the signal itself, so its claim is
 * released and the next run (one minute later) tries again while the signal is still fresh. Retrying is safe even if a
 * transaction did reach the cluster: the program's per-signal receipt makes a second execution of one signal impossible.
 */
export function isTransientRpcError(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  if (code === "RPC_RATE_LIMITED" || code === "RPC_UNAVAILABLE") return true;
  return /\b429\b|rate limit|too many requests|fetch failed|ECONNRESET|ETIMEDOUT|timed? ?out|socket hang up/i.test(String((e as Error | null)?.message ?? e));
}
type Signals = (leader: string) => ReturnType<typeof leaderSignals>;

export async function runVaultAutomation(a: CopyAutomation, key: Keypair, nowMs: number, signalsOf: Signals, only: Set<string> | null = null) {
  const out = { sent: 0, skipped: 0, failed: 0, retried: 0 };
  const network = a.network as NetworkId;
  const owner = new PublicKey(a.ownerWallet);
  const c = vaultContext(network, owner);
  const stop = async (why: string) => {
    await db.copyAutomation.update({ where: { id: a.id }, data: { enabled: false, lastError: `Stopped: ${why}` } });
    await notifyCopyStopped(a.userId, why).catch((e: Error) => console.error("[copy-bot] notify failed", e.message));
  };
  if (!c || c.vault.toBase58() !== a.walletAddress) { await stop("the vault program is not available here"); return out; }
  const nowSec = Math.floor(nowMs / 1000);
  const v = await loadVault(network, c.vault);
  const check = v ? checkVault(v, { owner, config: c.config, executor: key.publicKey, nowSec }) : ({ ok: false, reason: "noExecutor" } as const);
  if (!check.ok) { await stop(`the vault changed (${check.reason})`); return out; }
  // Stage C: the OZRAN fee (admin-set, at most 1 % on-chain) and what the owner accepted. The program refuses every
  // execution while the fee is above the owner's ceiling, so stop with a reason the owner can act on instead.
  const [fee, terms] = await Promise.all([loadFeeConfig(network, c.config), loadTerms(network, c.vault)]);
  if (!fee) { await stop("the OZRAN fee is not set up on this network yet"); return out; }
  if (!terms) { await stop("turn automation on again to accept the updated terms"); return out; }
  if (fee.feeBps > terms.maxFeeBps) { await stop(`the OZRAN fee (${fee.feeBps / 100}%) is above what you accepted; turn automation on again to accept it`); return out; }
  // Risk limits (stage A1). They stop the automation; the owner turning it on again is the explicit reset.
  let streak = await currentFailureStreak(a);
  if (streak >= RISK_DEFAULTS.maxConsecutiveFailures) { await stop(FAILURE_STOP); return out; }
  const pnl = await realisedPnl24h(a, nowMs);
  if (pnl < 0n) {
    const sol = await rpc<{ value: { amount: string } }>(network, "getTokenAccountBalance", [c.wsolAta.toBase58(), { commitment: "confirmed" }]).then((x) => BigInt(x.value.amount));
    if (dailyLossTripped(pnl, sol)) { await stop(`daily loss limit reached (${RISK_DEFAULTS.maxDailyLossBps / 100}% in 24 h)`); return out; }
  }
  // The on-chain counter only goes down when the executor sells a whole position; tokens the owner moved out or sold
  // themselves stay counted. It is an upper bound, so the real count (positions whose vault account still holds tokens)
  // is read only when the counter is at the limit.
  let openPositions = v!.openPositions;
  if (openPositions >= RISK_DEFAULTS.maxOpenPositions) openPositions = await heldPositions(network, c, a.id);
  const cap = check.dailyCapLamports < a.dailyCapLamports ? check.dailyCapLamports : a.dailyCapLamports;

  // A webhook-triggered run reads only the leaders that just traded; the cron reads them all.
  const follows = (await db.copyFollow.findMany({ where: { userId: a.userId, network: a.network, enabled: true }, take: MAX_FOLLOWS, orderBy: { createdAt: "asc" } }))
    .filter((f) => !only || only.has(f.address));
  const agg = await db.copyExecution.aggregate({
    _sum: { lamports: true },
    where: { automationId: a.id, side: "buy", status: { in: ["PENDING", "SENT", "CONFIRMED"] }, createdAt: { gte: new Date(nowMs - WINDOW_MS) } },
  });
  let spent = agg._sum.lamports ?? 0n;
  const enabledAtSec = Math.floor((a.enabledAt ?? a.updatedAt).getTime() / 1000);
  // Admin block-list (stage A): listed leaders and tokens are never bought. Sells are never blocked.
  const blocks = await db.copyBlock.findMany({ select: { kind: true, value: true, network: true } });

  for (const f of follows) {
    if (out.sent >= MAX_SENDS) break;
    for (const sig of [...(await signalsOf(f.address))].reverse()) {
      if (out.sent >= MAX_SENDS) break;
      // The program refuses signals older than 120 s; do not use one up when it can no longer run.
      if (sig.blockTime == null || nowSec - sig.blockTime > VAULT_MAX_SIGNAL_AGE_SEC || sig.blockTime < enabledAtSec) continue;
      let plan: { side: "buy"; lamports: bigint } | { side: "sell"; shareBps: number } | { side: "buy" | "sell"; skip: string };
      if (sig.side === "buy") {
        const p = planBuy({ signal: sig, follow: f, automation: { maxTradeLamports: check.maxBuyLamports < a.maxTradeLamports ? check.maxBuyLamports : a.maxTradeLamports, dailyCapLamports: cap, enabledAtSec }, spentInWindowLamports: spent, nowSec });
        if ("skip" in p && p.skip === "sameMint") continue;
        let blocked: string | null = blockedReason(blocks, network, f.address, sig.mint);
        // A new position is not opened at the limit; adding to one the vault already holds is still allowed.
        if (!blocked && !("skip" in p) && openPositions >= RISK_DEFAULTS.maxOpenPositions && !(await loadPosition(network, c.vault, new PublicKey(sig.mint)))) blocked = "maxPositions";
        plan = blocked ? { side: "buy", skip: blocked } : "skip" in p ? { side: "buy", skip: p.skip } : { side: "buy", lamports: p.lamports };
      } else {
        const pos = await loadPosition(network, c.vault, new PublicKey(sig.mint));
        const p = planSell({ signal: sig, copySells: f.copySells, allowSells: check.allowSells, enabledAtSec, nowSec, positionAmount: pos?.amount ?? null });
        if ("skip" in p && p.skip === "nothingToSell") continue; // we never bought it: not a candidate
        plan = "skip" in p ? { side: "sell", skip: p.skip } : { side: "sell", shareBps: p.shareBps };
      }
      const lamports = "lamports" in plan ? plan.lamports : 0n;
      const claimed = await db.copyExecution.create({ data: { automationId: a.id, leader: f.address, signalSignature: sig.signature, side: plan.side, mint: sig.mint, lamports } })
        .catch((e: { code?: string }) => { if (e.code === "P2002") return null; throw e; });
      if (!claimed) continue;
      if ("skip" in plan) {
        await db.copyExecution.update({ where: { id: claimed.id }, data: { status: "SKIPPED", lamports: 0n, reason: plan.skip } });
        out.skipped++; continue;
      }
      if (plan.side === "buy") spent += lamports;
      const args = { network, c, key, fee, mint: new PublicKey(sig.mint), signature: sig.signature, signalTs: BigInt(sig.blockTime), slippageBps: Math.min(f.slippageBps, 300), maxImpactBps: a.maxImpactBps, nowSec };
      const r: Outcome = await (plan.side === "buy" ? vaultBuy({ ...args, lamports }) : vaultSell({ ...args, shareBps: plan.shareBps }))
        .catch((e: Error) => ({ status: isTransientRpcError(e) ? ("RETRY" as const) : ("FAILED" as const), reason: e.message }));
      if (r.status !== "SENT" && plan.side === "buy") spent -= lamports;
      // Counted as a new position even when it adds to one: the limit can only trip early, never late.
      if (r.status === "SENT" && plan.side === "buy") openPositions++;
      if (r.status === "RETRY") {
        await db.copyExecution.delete({ where: { id: claimed.id } });
        out.retried++; continue;
      }
      await db.copyExecution.update({
        where: { id: claimed.id },
        data: { status: r.status, reason: "reason" in r ? r.reason.slice(0, 300) : null, signature: "signature" in r ? r.signature : null, lamports: r.status === "SENT" ? lamports : 0n, pnlLamports: r.status === "SENT" ? r.pnlLamports ?? null : null },
      });
      if (r.status === "SENT") { out.sent++; streak = 0; } else if (r.status === "SKIPPED") out.skipped++; else { out.failed++; streak++; }
      if (streak >= RISK_DEFAULTS.maxConsecutiveFailures) { await stop(FAILURE_STOP); return out; }
    }
  }
  await checkExits(a, network, c, nowMs, key, fee, check.allowSells ? terms : { ...terms, exitFloorBps: 0 }).catch((e: Error) => console.error("[copy-bot] exit check failed", e.message));
  return out;
}

/**
 * Take-profit / stop-loss: at most every 5 minutes, for up to 5 tokens this automation bought and the vault still holds,
 * quote selling them now and compare with their on-chain cost.
 * - Owner turned self-exits on (stage C, `Terms.exit_floor_bps` > 0): sell the whole position with `execute_exit`. The
 *   program refuses any exit that returns less than the owner's floor (after the fee).
 * - Otherwise (option b), or when the exit does not go through: notify once per position and kind; the owner signs.
 */
async function checkExits(a: CopyAutomation, network: NetworkId, c: VaultContext, nowMs: number, key: Keypair, fee: FeeConfigState, terms: TermsState) {
  if (a.takeProfitBps == null && a.stopLossBps == null) return;
  if (a.exitsCheckedAt && nowMs - a.exitsCheckedAt.getTime() < EXIT_CHECK_EVERY_MS) return;
  await db.copyAutomation.update({ where: { id: a.id }, data: { exitsCheckedAt: new Date(nowMs) } });
  const mints = (await db.copyExecution.findMany({ where: { automationId: a.id, side: "buy", status: "CONFIRMED" }, select: { mint: true }, distinct: ["mint"], orderBy: { createdAt: "desc" }, take: 20 })).map((m) => m.mint);
  let checked = 0;
  for (const m of mints) {
    if (checked >= MAX_EXIT_POSITIONS) break;
    const mint = new PublicKey(m);
    const pos = await loadPosition(network, c.vault, mint);
    if (!pos || pos.amount <= 0n || pos.cost <= 0n) continue;
    const bal = await rpc<{ value: { amount: string } }>(network, "getTokenAccountBalance", [vaultAta(c.vault, mint).toBase58(), { commitment: "confirmed" }]).then((x) => BigInt(x.value.amount)).catch(() => 0n);
    const held = bal < pos.amount ? bal : pos.amount;
    if (held <= 0n) continue;
    checked++;
    const state = await pool(network, mint);
    const q = state ? quoteExactIn(state, "sell", held, 0) : null;
    if (!q) continue;
    const cost = costShare(pos.cost, held, pos.amount);
    const kind = exitAlert(cost, q.out, a.takeProfitBps, a.stopLossBps);
    if (!kind) continue;
    // The floor the owner signed must still match these settings (it changes only with their signature).
    if (terms.exitFloorBps > 0 && terms.exitFloorBps === exitFloorBps(a.takeProfitBps, a.stopLossBps)) {
      const sold = await autoExit(a, { network, c, key, fee, mint, kind, openedTs: pos.openedTs, nowSec: Math.floor(nowMs / 1000) });
      if (sold) {
        await db.copyAlert.create({ data: { automationId: a.id, mint: m, kind, openedTs: pos.openedTs } }).catch(() => {});
        await notifyCopyExit(a.userId, { kind, mint: m, valueLamports: sold.gained, costLamports: cost, pct: changePct(cost, sold.gained), sold: true });
        continue;
      }
    }
    const fresh = await db.copyAlert.create({ data: { automationId: a.id, mint: m, kind, openedTs: pos.openedTs } })
      .then(() => true).catch((e: { code?: string }) => { if (e.code === "P2002") return false; throw e; });
    if (fresh) await notifyCopyExit(a.userId, { kind, mint: m, valueLamports: q.out, costLamports: cost, pct: changePct(cost, q.out) });
  }
}

/**
 * One take-profit / stop-loss exit. Claimed once per position and kind; a refusal releases the claim so the next check
 * (5 minutes later) may try again while the price still qualifies. Returns what the vault received, or null.
 */
async function autoExit(a: CopyAutomation, p: { network: NetworkId; c: VaultContext; key: Keypair; fee: FeeConfigState; mint: PublicKey; kind: "tp" | "sl"; openedTs: bigint; nowSec: number }) {
  const tag = `exit:${p.kind}:${p.mint.toBase58()}:${p.openedTs}`;
  const claimed = await db.copyExecution.create({ data: { automationId: a.id, leader: EXIT_LEADER, signalSignature: tag, side: "sell", mint: p.mint.toBase58(), lamports: 0n } })
    .catch((e: { code?: string }) => { if (e.code === "P2002") return null; throw e; });
  if (!claimed) return null;
  const r = await vaultSell({ ...p, signature: tag, signalTs: BigInt(p.nowSec), slippageBps: 300, maxImpactBps: a.maxImpactBps, shareBps: 10_000, exit: true })
    .catch((e: Error) => ({ status: "FAILED" as const, reason: e.message }));
  if (r.status !== "SENT") {
    await db.copyExecution.delete({ where: { id: claimed.id } });
    console.warn("[copy-bot] exit not sent", r.reason);
    return null;
  }
  await db.copyExecution.update({ where: { id: claimed.id }, data: { status: "SENT", signature: r.signature, pnlLamports: r.pnlLamports ?? null, reason: p.kind } });
  return { gained: r.gained ?? 0n };
}

/** Tokens this automation bought that the vault still holds (one RPC call for all of them). */
async function heldPositions(network: NetworkId, c: VaultContext, automationId: string): Promise<number> {
  const mints = (await db.copyExecution.findMany({ where: { automationId, side: "buy", status: { in: ["SENT", "CONFIRMED"] } }, select: { mint: true }, distinct: ["mint"], orderBy: { createdAt: "desc" }, take: 100 })).map((m) => m.mint);
  if (mints.length === 0) return 0;
  const atas = mints.map((m) => vaultAta(c.vault, new PublicKey(m)).toBase58());
  const r = await rpc<{ value: ({ data: [string, string] } | null)[] }>(network, "getMultipleAccounts", [atas, { encoding: "base64", commitment: "confirmed" }]);
  return r.value.filter((acc) => acc && acc.data[0] && AccountLayout.decode(Buffer.from(acc.data[0], "base64")).amount > 0n).length;
}

type Args = { network: NetworkId; c: VaultContext; key: Keypair; fee: FeeConfigState; mint: PublicKey; signature: string; signalTs: bigint; slippageBps: number; maxImpactBps: number; nowSec: number };

/** Creates the fee treasury's WSOL account if missing (paid by the executor, once). */
const treasuryAtaIx = (p: Args) => createAssociatedTokenAccountIdempotentInstruction(p.key.publicKey, treasuryWsol(p.fee.treasury), p.fee.treasury, WSOL, TOKEN_PROGRAM_ID);

async function pool(network: NetworkId, mint: PublicKey): Promise<PoolState | null> {
  const connection = new Connection(rpcUrlFor(network), "confirmed");
  // "No pool" is a decision that uses the signal up; a rate-limited lookup is not, so that error is passed on.
  const [p] = await findSolPools(connection, mint, "devnet").catch((e: unknown) => { if (isTransientRpcError(e)) throw e; return []; });
  return p ?? null;
}
const impact = (pct: number, maxImpactBps: number) => screenQuote({ priceImpactPct: pct }, { ...DEFAULT_BOT, maxImpactPct: maxImpactBps / 100 });

/** The CPMM swap's accounts as the program's remaining accounts: the vault PDA does not sign the outer transaction. */
function routeOf(state: PoolState, vault: PublicKey, side: "buy" | "sell", amountIn: bigint, minOut: bigint) {
  const swap = buildSwapIxs({ owner: vault, state, side, amountIn, minOut }).find((ix) => ix.programId.equals(CPMM.devnet.programId));
  if (!swap) throw new Error("swap instruction missing");
  const route: AccountMeta[] = swap.keys.map((k) => ({ ...k, isSigner: false }));
  return { route, data: swap.data };
}

async function vaultBuy(p: Args & { lamports: bigint }): Promise<Result> {
  const m = await rpc<{ value: { owner: string; data: { parsed?: { info?: { mintAuthority: string | null; freezeAuthority: string | null } } } } | null }>(p.network, "getAccountInfo", [p.mint.toBase58(), { encoding: "jsonParsed" }]);
  const info = m.value?.data.parsed?.info;
  if (!m.value || m.value.owner !== TOKEN_PROGRAM_ID.toBase58() || !info) return { status: "SKIPPED", reason: "unsupportedToken" };
  if (info.mintAuthority) return { status: "SKIPPED", reason: "mintAuthority" };
  if (info.freezeAuthority) return { status: "SKIPPED", reason: "freezeAuthority" };
  const state = await pool(p.network, p.mint);
  if (!state) return { status: "SKIPPED", reason: "noPool" };
  // The fee comes out of the same budget (the program checks swap + fee <= amount_in).
  const swapIn = swapBudget(p.lamports, p.fee.feeBps);
  const screened = screenPool(state, swapIn, p.network, p.nowSec);
  if (screened) return { status: "SKIPPED", reason: screened };
  const q = quoteExactIn(state, "buy", swapIn, p.slippageBps);
  if (!q) return { status: "SKIPPED", reason: "noQuote" };
  const skip = impact(q.priceImpactPct, p.maxImpactBps);
  if (skip) return { status: "SKIPPED", reason: skip };
  const { route, data } = routeOf(state, p.c.vault, "buy", swapIn, q.minOut);
  const ix = buildExecuteBuy({ c: p.c, executor: p.key.publicKey, mint: p.mint, signal: await signalId(p.signature), signalTs: p.signalTs, amountIn: p.lamports, minOut: q.minOut, swapProgram: CPMM.devnet.programId, route, routeData: data, treasury: p.fee.treasury });
  const createAta = createAssociatedTokenAccountIdempotentInstruction(p.key.publicKey, vaultAta(p.c.vault, p.mint), p.c.vault, p.mint, TOKEN_PROGRAM_ID);
  return send(p, [createAta, treasuryAtaIx(p), ix], vaultAta(p.c.vault, p.mint), (before, after) => after - before >= q.minOut);
}

async function vaultSell(p: Args & { shareBps: number; exit?: boolean }): Promise<Result & { gained?: bigint }> {
  const pos = await loadPosition(p.network, p.c.vault, p.mint);
  if (!pos) return { status: "SKIPPED", reason: "nothingToSell" };
  const ata = vaultAta(p.c.vault, p.mint);
  const bal = await rpc<{ value: { amount: string } }>(p.network, "getTokenAccountBalance", [ata.toBase58(), { commitment: "confirmed" }]).then((r) => BigInt(r.value.amount)).catch(() => 0n);
  const amount = sellAmount(pos.amount, p.shareBps, bal);
  if (!amount) return { status: "SKIPPED", reason: "nothingToSell" };
  const state = await pool(p.network, p.mint);
  if (!state) return { status: "SKIPPED", reason: "noPool" };
  const q = quoteExactIn(state, "sell", amount, p.slippageBps);
  if (!q) return { status: "SKIPPED", reason: "noQuote" };
  // A sell copies the leader's exit; a high price impact is reported but not a reason to keep holding.
  const { route, data } = routeOf(state, p.c.vault, "sell", amount, q.minOut);
  // The program checks min_out after the fee: the swap returns at least q.minOut, so the vault keeps at least this.
  const minNet = q.minOut - feeOf(q.minOut, p.fee.feeBps);
  const build = p.exit ? buildExecuteExit : buildExecuteSell;
  const ix = build({ c: p.c, executor: p.key.publicKey, mint: p.mint, signal: await signalId(p.signature), signalTs: p.signalTs, shareBps: p.shareBps, minOut: minNet, positionPayer: pos.payer, swapProgram: CPMM.devnet.programId, route, routeData: data, treasury: p.fee.treasury });
  const r = await send(p, [treasuryAtaIx(p), ix], p.c.wsolAta, (before, after) => after - before >= minNet);
  return r.status === "SENT" ? { status: "SENT", signature: r.signature, pnlLamports: r.gained - costShare(pos.cost, amount, pos.amount), gained: r.gained } : r;
}

/** Simulate (and check the account that must grow), then send. */
async function send(p: Args, ixs: ReturnType<typeof buildExecuteBuy>[], watch: PublicKey, grew: (before: bigint, after: bigint) => boolean): Promise<{ status: "SENT"; signature: string; gained: bigint } | { status: "SKIPPED" | "FAILED"; reason: string }> {
  const { value: bh } = await rpc<{ value: { blockhash: string } }>(p.network, "getLatestBlockhash", [{ commitment: "confirmed" }]);
  const msg = new TransactionMessage({
    payerKey: p.key.publicKey, recentBlockhash: bh.blockhash,
    instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: CU_LIMIT }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICRO_LAMPORTS }), ...ixs],
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign([p.key]);
  let raw: Uint8Array;
  try { raw = tx.serialize(); } catch { return { status: "SKIPPED", reason: "transaction too large" }; }
  const b64 = Buffer.from(raw).toString("base64");
  const amt = (a: { data: [string, string] } | null | undefined) => (a && a.data[0] ? AccountLayout.decode(Buffer.from(a.data[0], "base64")).amount : 0n);
  const before = await rpc<{ value: ({ data: [string, string] } | null)[] }>(p.network, "getMultipleAccounts", [[watch.toBase58()], { encoding: "base64", commitment: "confirmed" }]);
  const sim = await rpc<{ value: { err: unknown; accounts: ({ data: [string, string] } | null)[] | null } }>(p.network, "simulateTransaction", [b64, { encoding: "base64", commitment: "confirmed", accounts: { encoding: "base64", addresses: [watch.toBase58()] } }]);
  if (sim.value.err) return { status: "FAILED", reason: `simulation failed: ${JSON.stringify(sim.value.err).slice(0, 200)}` };
  const was = amt(before.value[0]);
  const will = amt(sim.value.accounts?.[0]);
  if (!grew(was, will)) return { status: "FAILED", reason: "simulation refused: output below the minimum" };
  const signature = await rpc<string>(p.network, "sendTransaction", [b64, { encoding: "base64", skipPreflight: true, maxRetries: 3 }]);
  return { status: "SENT", signature, gained: will - was };
}
