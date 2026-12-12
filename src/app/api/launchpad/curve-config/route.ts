import { z } from "zod";
import { ok, parseQuery, route } from "@/lib/server/api";
import { zNetwork } from "@/lib/server/validators";
import { getFee } from "@/lib/server/fees";
import { programDeployed } from "@/lib/server/launchpad-sale";
import { crankAllowed, crankKeypair } from "@/lib/server/curve-migrator";
import { LAUNCHPAD_MAINNET_ENABLED, LAUNCHPAD_PROGRAM_ID } from "@/lib/launchpad/program";
import { MAX_FEE_BPS } from "@/lib/launchpad/curve";
import { cpmmConfigAddress } from "@/lib/solana/cpmm";

/**
 * Public: what the create-curve page needs. The platform fee comes from the admin fee row `curve_trade_bps` (capped
 * at the program's 1 %); with no row it is zero — never a hidden default. Mainnet stays off unless the launchpad
 * Mainnet gate is on.
 */
export const GET = route(async (req) => {
  const { network } = parseQuery(req, z.object({ network: zNetwork.default("devnet") }));
  const enabled = network === "devnet" || LAUNCHPAD_MAINNET_ENABLED;
  const fee = await getFee("curve_trade_bps", network);
  return ok({
    network, enabled, programId: LAUNCHPAD_PROGRAM_ID, deployed: enabled ? await programDeployed(network).catch(() => false) : false,
    platformTreasury: fee.configured ? fee.treasury : null, platformFeeBps: fee.configured ? Math.min(MAX_FEE_BPS, fee.bps) : 0,
    ammConfig: cpmmConfigAddress(0, network).toBase58(), autoMigration: crankAllowed(network) && crankKeypair() != null,
  });
});
