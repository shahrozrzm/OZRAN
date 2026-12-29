import "server-only";
import { db } from "./db";
import { serverEnv, type NetworkId } from "@/lib/env";
import { isValidSolanaAddress } from "@/lib/auth/siws";

export type FeeKey = "token_creation" | "launchpad_listing" | "launchpad_raise_bps" | "trading_bps" | "treasury_service_bps" | "curve_trade_bps";

/**
 * Treasury lock. Fees may only be paid to PLATFORM_FEE_TREASURY or to an address listed in FEE_TREASURY_ALLOWLIST
 * (comma-separated). Both are set in GitHub, so moving revenue elsewhere needs a reviewed deploy, not one admin click.
 * With neither set (local development, tests) the lock is inactive.
 */
export function allowedTreasuries(env: { feeTreasury?: string; feeTreasuryAllowlist?: string } = serverEnv()): string[] {
  const list = [env.feeTreasury ?? "", ...(env.feeTreasuryAllowlist ?? "").split(",")].map((s) => s.trim()).filter(isValidSolanaAddress);
  return [...new Set(list)];
}

type FeeRow = { key: string; lamports: bigint | null; bps: number | null; treasury: string | null; enabled: boolean };

/**
 * Platform fees are configured by admins (PlatformFee rows). With no row, no treasury, or the row
 * disabled, the fee is zero — never a hidden default. Fees are always computed on the server.
 */
export function feeFromRows(rows: FeeRow[], key: FeeKey, network: NetworkId) {
  const row = rows.find((r) => r.key === `${key}:${network}`) ?? rows.find((r) => r.key === key);
  const allowed = allowedTreasuries();
  // A row pointing at an address outside the lock falls back to the default treasury (never to the stray address).
  const rowTreasury = row?.treasury && (allowed.length === 0 || allowed.includes(row.treasury)) ? row.treasury : null;
  const treasury = rowTreasury || serverEnv().feeTreasury || null;
  const off = (reason: string) => ({ lamports: 0n, bps: 0, treasury: null as string | null, configured: false, reason, row: row?.key ?? null });
  if (!row) return off("no_row");
  if (!row.enabled) return off("disabled");
  if (!treasury) return off("no_treasury");
  if (!isValidSolanaAddress(treasury)) return off("invalid_treasury");
  if (allowed.length > 0 && !allowed.includes(treasury)) return off("treasury_not_allowed");
  return { lamports: row.lamports ?? 0n, bps: row.bps ?? 0, treasury, configured: true, reason: "ok", row: row.key };
}

/** Every wallet a fee of this network may have been paid to: those set for each fee, and the deploy-time list (a row can change between signing and recording). */
export async function feeTreasuries(network: NetworkId): Promise<string[]> {
  const rows = await db.platformFee.findMany();
  const set = (["trading_bps", "token_creation", "curve_trade_bps"] as const).flatMap((k) => feeFromRows(rows, k, network).treasury ?? []);
  return [...new Set([...set, ...allowedTreasuries()])];
}

/** Whether an address found on chain (the platform treasury of a launch curve) is OZRAN's. With no lock set (local development) every address counts. */
export const isFeeTreasury = (address: string, list = allowedTreasuries()) => list.length === 0 || list.includes(address);

export async function getFee(key: FeeKey, network: NetworkId) {
  return feeFromRows(await db.platformFee.findMany({ where: { key: { in: [`${key}:${network}`, key] } } }), key, network);
}
