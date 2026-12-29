/**
 * Automated copy trading.
 *  - kind "swig" (5a): buys through the user's Swig wallet (docs/TRADING_VAULT_DESIGN.md).
 *  - kind "vault" (5b): buys and sells through the user's trading vault (docs/AUTO_SELL_PLAN.md), devnet only.
 * GET: status. POST: enable after reading the wallet or vault back from chain. DELETE: stop at once (server side).
 * The on-chain limits are the real limit; revoking the executor on-chain stops it even if this server is wrong.
 */
import { z } from "zod";
import { PublicKey } from "@solana/web3.js";
import { ok, parseJson, parseQuery, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { onceMore } from "@/lib/server/db-errors";
import { requireActiveUser, requireUser } from "@/lib/server/session";
import { limitAccountWrites, withinLimit } from "@/lib/server/write-limits";
import { audit } from "@/lib/server/audit";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { automationStatus } from "@/lib/swig/config";
import { leaderPnl } from "@/lib/copy-trade/leader-pnl";
import { SL_RANGE, TP_RANGE } from "@/lib/copy-trade/exits";
import { loadSwig } from "@/lib/swig/load";
import { checkAutomationRoles, walletAddress } from "@/lib/swig/automation";
import { AUTOMATION_DAYS, DEFAULT_AUTOMATION_DAYS, expiryFrom } from "@/lib/swig/plan";
import { vaultContext } from "@/lib/vault/program";
import { loadFeeConfig, loadTerms, loadVault } from "@/lib/vault/server";
import { checkVault } from "@/lib/vault/plan";
import { EXIT_LEADER } from "@/lib/vault/exit-leader";

const zNet = z.object({ network: zNetwork });
const zKind = z.enum(["swig", "vault"]);
const KIND = { swig: "SWIG", vault: "VAULT" } as const;
const zDays = z.union(AUTOMATION_DAYS.map((d) => z.literal(d)) as unknown as [z.ZodLiteral<1>, z.ZodLiteral<7>, z.ZodLiteral<30>]).default(DEFAULT_AUTOMATION_DAYS);

export const GET = route(async (req) => {
  const { user } = await requireUser();
  const { network } = parseQuery(req, zNet);
  const rows = await db.copyAutomation.findMany({ where: { userId: user.id, network } });
  const pick = async (kind: "SWIG" | "VAULT") => {
    const a = rows.find((r) => r.kind === kind) ?? null;
    const executions = a ? await db.copyExecution.findMany({ where: { automationId: a.id }, orderBy: { createdAt: "desc" }, take: 20 }) : [];
    return { automation: a, executions };
  };
  const swig = await pick("SWIG");
  const vault = await pick("VAULT");
  // Results per followed leader, over every confirmed trade of the vault automation (bounded).
  // Take-profit / stop-loss exits (leader "exit") belong to no leader.
  const leaders = vault.automation ? leaderPnl(await db.copyExecution.findMany({
    where: { automationId: vault.automation.id, status: "CONFIRMED", leader: { not: EXIT_LEADER } }, orderBy: { createdAt: "desc" }, take: 2_000,
    select: { leader: true, side: true, status: true, lamports: true, pnlLamports: true },
  })) : [];
  const vaultInfo = vaultContext(network, PublicKey.default);
  return ok(serialize({
    status: { ...automationStatus(network), vaultProgram: vaultInfo?.programId.toBase58() ?? null, vaultConfig: vaultInfo?.config.toBase58() ?? null },
    // `automation` and `executions` stay for the Swig card (unchanged API); `vault` is the 5b automation.
    automation: swig.automation, executions: swig.executions, vault: { ...vault, leaders },
  }));
});

/** Enable vault automation (5b) after reading the vault back from chain. */
async function enableVault(userId: string, b: { network: "devnet" | "mainnet"; ownerWallet: string; maxImpactBps: number; days: 1 | 7 | 30 }) {
  const status = automationStatus(b.network);
  if (!status.available || !status.executor) throw Errors.forbidden("Automation is not available on this network");
  const owner = new PublicKey(b.ownerWallet);
  const c = vaultContext(b.network, owner);
  if (!c) throw Errors.forbidden("The trading vault is not deployed on this network");
  const v = await loadVault(b.network, c.vault);
  if (!v) throw Errors.badRequest("No trading vault for this wallet yet");
  const nowSec = Math.floor(Date.now() / 1000);
  const check = checkVault(v, { owner, config: c.config, executor: new PublicKey(status.executor), nowSec });
  if (!check.ok) throw Errors.badRequest(`The vault is not set up for automation (${check.reason})`);
  // Stage C: the program refuses every execution until the owner has accepted the current fee.
  const [fee, terms] = await Promise.all([loadFeeConfig(b.network, c.config), loadTerms(b.network, c.vault)]);
  if (!fee) throw Errors.badRequest("The OZRAN fee is not set up on this network yet");
  if (!terms || fee.feeBps > terms.maxFeeBps) throw Errors.badRequest("Accept the OZRAN fee first (turn automation on again)");
  const vaultAddr = c.vault.toBase58();
  const other = await db.copyAutomation.findUnique({ where: { swigAddress_network: { swigAddress: vaultAddr, network: b.network } } });
  if (other && other.userId !== userId) throw Errors.conflict("This vault is registered to another account");
  const until = Math.min(expiryFrom(Date.now(), b.days).getTime(), check.expiresAtSec * 1000);
  const data = {
    ownerWallet: b.ownerWallet, swigAddress: vaultAddr, walletAddress: vaultAddr, executor: status.executor,
    dailyCapLamports: check.dailyCapLamports, maxTradeLamports: check.maxBuyLamports, maxImpactBps: b.maxImpactBps,
    enabled: true, enabledAt: new Date(), verifiedAt: new Date(), expiresAt: new Date(until), lastError: null,
  };
  const automation = await onceMore(() => db.copyAutomation.upsert({
    where: { userId_network_kind: { userId, network: b.network, kind: "VAULT" } },
    update: data, create: { userId, network: b.network, kind: "VAULT", ...data },
  }));
  await audit({ action: "copy.automation.enabled", category: "tx", actorId: userId, targetType: "CopyAutomation", targetId: automation.id, meta: { kind: "vault", network: b.network, vault: vaultAddr, dailyCap: check.dailyCapLamports.toString(), maxBuy: check.maxBuyLamports.toString(), sells: check.allowSells, days: b.days } });
  return automation;
}

export const POST = route(async (req) => {
  const { user } = await requireActiveUser(); // a restricted account cannot turn automation on
  await limitAccountWrites(user.id);
  const raw = await parseJson(req.clone() as typeof req, z.object({ kind: z.unknown() })).catch(() => null);
  if (raw?.kind === "vault") {
    const v = await parseJson(req, z.object({ kind: z.literal("vault"), network: zNetwork, ownerWallet: zAddress, maxImpactBps: z.number().int().min(10).max(1_000).default(300), days: zDays }));
    const owned = await db.wallet.findFirst({ where: { userId: user.id, address: v.ownerWallet } });
    if (!owned) throw Errors.forbidden("Connect and verify this wallet first");
    return ok(serialize({ automation: await enableVault(user.id, v) }), { status: 201 });
  }
  const b = await parseJson(req, z.object({
    kind: z.literal("swig").optional(),
    network: zNetwork,
    swigAddress: zAddress,
    ownerWallet: zAddress,
    maxTradeLamports: z.string().regex(/^\d{1,19}$/).transform(BigInt),
    maxImpactBps: z.number().int().min(10).max(1_000).default(300),
    days: zDays,
  }));
  const status = automationStatus(b.network);
  if (!status.available || !status.executor) throw Errors.forbidden("Automation is not available on this network");
  const owned = await db.wallet.findFirst({ where: { userId: user.id, address: b.ownerWallet } });
  if (!owned) throw Errors.forbidden("Connect and verify this wallet first");
  const swig = await loadSwig(b.network, b.swigAddress);
  if (!swig) throw Errors.badRequest("No Swig wallet at this address");
  const check = checkAutomationRoles(swig, new PublicKey(b.ownerWallet), new PublicKey(status.executor), b.network);
  if (!check.ok) throw Errors.badRequest(`The wallet's roles do not match the automation model (${check.reason})`);
  if (b.maxTradeLamports <= 0n || b.maxTradeLamports > check.dailyCapLamports) throw Errors.badRequest("Per-trade size must be above zero and within the daily cap");
  const other = await db.copyAutomation.findUnique({ where: { swigAddress_network: { swigAddress: b.swigAddress, network: b.network } } });
  if (other && other.userId !== user.id) throw Errors.conflict("This Swig wallet is registered to another account");
  const data = {
    ownerWallet: b.ownerWallet, swigAddress: b.swigAddress, walletAddress: (await walletAddress(swig)).toBase58(),
    executor: status.executor, dailyCapLamports: check.dailyCapLamports, maxTradeLamports: b.maxTradeLamports, maxImpactBps: b.maxImpactBps,
    enabled: true, enabledAt: new Date(), verifiedAt: new Date(), expiresAt: expiryFrom(Date.now(), b.days), lastError: null,
  };
  const automation = await onceMore(() => db.copyAutomation.upsert({
    where: { userId_network_kind: { userId: user.id, network: b.network, kind: "SWIG" } },
    update: data, create: { userId: user.id, network: b.network, kind: "SWIG", ...data },
  }));
  await audit({ action: "copy.automation.enabled", category: "tx", actorId: user.id, targetType: "CopyAutomation", targetId: automation.id, meta: { network: b.network, swig: b.swigAddress, dailyCap: check.dailyCapLamports.toString(), maxTrade: b.maxTradeLamports.toString(), days: b.days } });
  return ok(serialize({ automation }), { status: 201 });
});

/** Take-profit / stop-loss alerts for the vault automation (null = off). Alerts only: nothing is sold automatically. */
export const PATCH = route(async (req) => {
  const { user } = await requireUser();
  await limitAccountWrites(user.id);
  const b = await parseJson(req, z.object({
    network: zNetwork,
    takeProfitBps: z.number().int().min(TP_RANGE.min).max(TP_RANGE.max).nullable(),
    stopLossBps: z.number().int().min(SL_RANGE.min).max(SL_RANGE.max).nullable(),
  }));
  const a = await db.copyAutomation.findUnique({ where: { userId_network_kind: { userId: user.id, network: b.network, kind: "VAULT" } } });
  if (!a) throw Errors.notFound("Vault automation");
  const automation = await db.copyAutomation.update({ where: { id: a.id }, data: { takeProfitBps: b.takeProfitBps, stopLossBps: b.stopLossBps, exitsCheckedAt: null } });
  await audit({ action: "copy.automation.exits", category: "tx", actorId: user.id, targetType: "CopyAutomation", targetId: a.id, meta: { network: b.network, takeProfitBps: b.takeProfitBps, stopLossBps: b.stopLossBps } });
  return ok(serialize({ automation }));
});

export const DELETE = route(async (req) => {
  const { user } = await requireUser();
  const { network, kind } = parseQuery(req, zNet.extend({ kind: zKind.optional() }));
  const r = await db.copyAutomation.updateMany({ where: { userId: user.id, network, ...(kind ? { kind: KIND[kind] } : {}) }, data: { enabled: false } });
  if (r.count && (await withinLimit(`copy-off:${user.id}`, 60, 3_600_000))) await audit({ action: "copy.automation.disabled", category: "tx", actorId: user.id, meta: { network, kind: kind ?? "all" } });
  return ok({ disabled: r.count > 0 });
});
