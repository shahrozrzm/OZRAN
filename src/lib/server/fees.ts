import "server-only";
import { db } from "./db";
import { serverEnv, type NetworkId } from "@/lib/env";
import { isValidSolanaAddress } from "@/lib/auth/siws";

export type FeeKey = "token_creation" | "launchpad_listing" | "launchpad_raise_bps" | "trading_bps" | "treasury_service_bps";

/**
 * Platform fees are configured by admins (PlatformFee rows). With no row, no treasury, or the row
 * disabled, the fee is zero — never a hidden default. Fees are always computed on the server.
 */
export async function getFee(key: FeeKey, network: NetworkId) {
  const rows = await db.platformFee.findMany({ where: { key: { in: [`${key}:${network}`, key] } } });
  const row = rows.find((r) => r.key === `${key}:${network}`) ?? rows.find((r) => r.key === key);
  const treasury = row?.treasury || serverEnv().feeTreasury || null;
  const off = (reason: string) => ({ lamports: 0n, bps: 0, treasury: null as string | null, configured: false, reason, row: row?.key ?? null });
  if (!row) return off("no_row");
  if (!row.enabled) return off("disabled");
  if (!treasury) return off("no_treasury");
  if (!isValidSolanaAddress(treasury)) return off("invalid_treasury");
  return { lamports: row.lamports ?? 0n, bps: row.bps ?? 0, treasury, configured: true, reason: "ok", row: row.key };
}
