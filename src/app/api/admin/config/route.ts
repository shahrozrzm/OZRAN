import { ok, route } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { publicEnv, serverEnv } from "@/lib/env";
import { emergencyState, SWITCHES } from "@/lib/ops/emergency";
import { LAUNCHPAD_MAINNET_ENABLED } from "@/lib/launchpad/program";
import { isServiceOpen, MAINNET_SERVICES } from "@/lib/mainnet-services";
import { OZRN_MINT } from "@/lib/ozrn";

/**
 * The platform's configuration, to read only. Release flags are set in the repository and by a deployment, so a stolen
 * admin session cannot switch Mainnet or trading on. Secrets are reported as set or not set; values never leave the server.
 */
export const GET = route(async () => {
  await requirePermission("admin.access");
  const e = serverEnv();
  const em = await emergencyState();
  return ok({
    environment: { app: process.env.NODE_ENV === "production" ? "production" : "development", network: publicEnv.defaultNetwork, build: process.env.NEXT_PUBLIC_BUILD_SHA ?? null },
    mainnetServices: Object.fromEntries(MAINNET_SERVICES.map((s) => [s, isServiceOpen(s)])),
    flags: {
      mainnet: publicEnv.mainnetEnabled, launchpadMainnet: LAUNCHPAD_MAINNET_ENABLED, ozrnMint: !!OZRN_MINT, ozrnTrading: process.env.OZRN_TRADING_ENABLED === "true",
      googleSignIn: publicEnv.googleEnabled, cronSplit: process.env.CRON_SPLIT === "on",
    },
    services: {
      privateRpc: !!e.heliusApiKey || !!process.env.SOLANA_RPC_MAINNET, feeTreasury: !!e.feeTreasury, email: !!e.resendApiKey && !!e.emailFrom,
      telegramAlerts: !!e.telegramBotToken && !!e.telegramChatId, webPush: !!e.vapidPublicKey && !!e.vapidPrivateKey, coingecko: !!e.coingeckoApiKey, jupiter: !!e.jupiterApiKey, birdeye: !!e.birdeyeApiKey,
    },
    paused: SWITCHES.filter((s) => em[s].paused),
  });
});
