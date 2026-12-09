/**
 * Automated copy-trading buys through the user's Swig wallet (docs/TRADING_VAULT_DESIGN.md, option 5a).
 * GET: status. POST: enable after reading the wallet's roles back from chain. DELETE: stop at once (server side).
 * The user's on-chain role is the real limit; revoking it in their wallet stops the executor even if this server is wrong.
 */
import { z } from "zod";
import { PublicKey } from "@solana/web3.js";
import { ok, parseJson, parseQuery, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { automationStatus } from "@/lib/swig/config";
import { loadSwig } from "@/lib/swig/load";
import { checkAutomationRoles, walletAddress } from "@/lib/swig/automation";
import { AUTOMATION_DAYS, DEFAULT_AUTOMATION_DAYS, expiryFrom } from "@/lib/swig/plan";

const zNet = z.object({ network: zNetwork });

export const GET = route(async (req) => {
  const { user } = await requireUser();
  const { network } = parseQuery(req, zNet);
  const automation = await db.copyAutomation.findUnique({ where: { userId_network: { userId: user.id, network } } });
  const executions = automation
    ? await db.copyExecution.findMany({ where: { automationId: automation.id }, orderBy: { createdAt: "desc" }, take: 20 })
    : [];
  return ok(serialize({ status: automationStatus(network), automation, executions }));
});

export const POST = route(async (req) => {
  const { user } = await requireUser();
  const b = await parseJson(req, z.object({
    network: zNetwork,
    swigAddress: zAddress,
    ownerWallet: zAddress,
    maxTradeLamports: z.string().regex(/^\d{1,19}$/).transform(BigInt),
    maxImpactBps: z.number().int().min(10).max(1_000).default(300),
    days: z.union(AUTOMATION_DAYS.map((d) => z.literal(d)) as unknown as [z.ZodLiteral<1>, z.ZodLiteral<7>, z.ZodLiteral<30>]).default(DEFAULT_AUTOMATION_DAYS),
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
  const automation = await db.copyAutomation.upsert({
    where: { userId_network: { userId: user.id, network: b.network } },
    update: data, create: { userId: user.id, network: b.network, ...data },
  });
  await audit({ action: "copy.automation.enabled", category: "tx", actorId: user.id, targetType: "CopyAutomation", targetId: automation.id, meta: { network: b.network, swig: b.swigAddress, dailyCap: check.dailyCapLamports.toString(), maxTrade: b.maxTradeLamports.toString(), days: b.days } });
  return ok(serialize({ automation }), { status: 201 });
});

export const DELETE = route(async (req) => {
  const { user } = await requireUser();
  const { network } = parseQuery(req, zNet);
  const r = await db.copyAutomation.updateMany({ where: { userId: user.id, network }, data: { enabled: false } });
  if (r.count) await audit({ action: "copy.automation.disabled", category: "tx", actorId: user.id, meta: { network } });
  return ok({ disabled: r.count > 0 });
});
