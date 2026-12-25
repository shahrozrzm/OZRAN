import { z } from "zod";
import { ok, parseJson, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { serverEnv } from "@/lib/env";
import { zAddress } from "@/lib/server/validators";
import { allowedTreasuries, type FeeKey } from "@/lib/server/fees";
import { MAX_FEE_BPS } from "@/lib/launchpad/curve";
import { MAX_SWAP_FEE_BPS } from "@/lib/trade/swap-fee";

/**
 * Fee schedule. A row key is either "<fee>" (all networks) or "<fee>:<network>" (overrides).
 * Only fees that are wired into a flow are editable; the rest are listed as not implemented so admins
 * never configure a fee that silently does nothing.
 */
const FEES: Record<FeeKey, { unit: "lamports" | "bps"; implemented: boolean }> = {
  token_creation: { unit: "lamports", implemented: true },
  trading_bps: { unit: "bps", implemented: true },
  // Written into a launch curve when it is created; later changes reach new launches only (/api/launchpad/curve-config).
  curve_trade_bps: { unit: "bps", implemented: true },
  launchpad_listing: { unit: "lamports", implemented: false },
  launchpad_raise_bps: { unit: "bps", implemented: false },
  treasury_service_bps: { unit: "bps", implemented: false },
};
type FeeName = FeeKey;
const MAX_LAMPORTS = 10n * 1_000_000_000n; // 10 SOL guard rail
const MAX_BPS = 500; // 5%

export const GET = route(async () => {
  await requirePermission("admin.fees.view");
  const rows = await db.platformFee.findMany({ orderBy: { key: "asc" } });
  return ok(serialize({ fees: FEES, rows, envTreasury: serverEnv().feeTreasury || null, allowedTreasuries: allowedTreasuries() }));
});

export const PUT = route(async (req) => {
  const { user } = await requirePermission("admin.fees.manage");
  const b = await parseJson(req, z.object({
    fee: z.enum(Object.keys(FEES) as [FeeName, ...FeeName[]]),
    network: z.enum(["devnet", "mainnet"]).nullable(),
    amount: z.string().regex(/^\d{1,20}$/),
    treasury: zAddress.optional().or(z.literal("")).transform((v) => v || null),
    enabled: z.boolean(),
  }));
  const spec = FEES[b.fee];
  if (!spec.implemented) throw Errors.badRequest("This fee is not implemented in any flow yet");
  const amount = BigInt(b.amount);
  if (spec.unit === "lamports" && amount > MAX_LAMPORTS) throw Errors.badRequest("Fee exceeds the 10 SOL safety limit");
  if (spec.unit === "bps" && amount > BigInt(MAX_BPS)) throw Errors.badRequest("Fee exceeds the 5% safety limit");
  if (b.fee === "trading_bps" && amount > BigInt(MAX_SWAP_FEE_BPS)) throw Errors.badRequest("Swap fee exceeds the 1% safety limit");
  if (b.fee === "curve_trade_bps" && amount > BigInt(MAX_FEE_BPS)) throw Errors.badRequest("Launch curve fee exceeds the 1% the launch program allows");
  if (b.enabled && amount > 0n && !b.treasury && !serverEnv().feeTreasury) throw Errors.badRequest("Set a treasury address (or PLATFORM_FEE_TREASURY) before enabling a fee");
  const allowed = allowedTreasuries();
  if (b.treasury && allowed.length > 0 && !allowed.includes(b.treasury)) throw Errors.badRequest("Treasury is locked: use PLATFORM_FEE_TREASURY or an address in FEE_TREASURY_ALLOWLIST (set in GitHub)");
  const key = b.network ? `${b.fee}:${b.network}` : b.fee;
  const before = await db.platformFee.findUnique({ where: { key } });
  const data = { network: b.network, lamports: spec.unit === "lamports" ? amount : null, bps: spec.unit === "bps" ? Number(amount) : null, treasury: b.treasury, enabled: b.enabled, updatedById: user.id };
  const row = await db.platformFee.upsert({ where: { key }, create: { key, ...data }, update: data });
  await audit({ action: "admin.fee.updated", category: "config", severity: "critical", actorId: user.id, targetType: "PlatformFee", targetId: key, meta: { before: before ? { lamports: before.lamports?.toString() ?? null, bps: before.bps, treasury: before.treasury, enabled: before.enabled } : null, after: { lamports: data.lamports?.toString() ?? null, bps: data.bps, treasury: data.treasury, enabled: data.enabled } } });
  return ok({ row: serialize(row) });
});
