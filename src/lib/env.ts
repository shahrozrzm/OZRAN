/**
 * Central, typed access to configuration. Server-only values must never be
 * imported from client components (they are read lazily here and never
 * prefixed with NEXT_PUBLIC_).
 */
export type NetworkId = "devnet" | "mainnet";

export const publicEnv = {
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  /** Where a visitor starts who has not chosen yet. Mainnet only while it is switched on: ENABLE_MAINNET=false also brings Devnet back. */
  defaultNetwork: (process.env.NEXT_PUBLIC_DEFAULT_NETWORK === "mainnet" && process.env.NEXT_PUBLIC_ENABLE_MAINNET === "true" ? "mainnet" : "devnet") as NetworkId,
  mainnetEnabled: process.env.NEXT_PUBLIC_ENABLE_MAINNET === "true",
  googleEnabled: process.env.NEXT_PUBLIC_GOOGLE_ENABLED === "true",
  /** The test copy of the site (docs/STAGING.md): hidden from search engines and labelled on every page. */
  staging: process.env.NEXT_PUBLIC_STAGING === "true",
};

export function serverEnv() {
  return {
    appUrl: process.env.APP_URL ?? publicEnv.appUrl,
    sessionSecret: process.env.SESSION_SECRET ?? "",
    googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    adminWallets: splitList(process.env.ADMIN_WALLETS),
    adminEmails: splitList(process.env.ADMIN_EMAILS).map((e) => e.toLowerCase()),
    rpcDevnet: process.env.SOLANA_RPC_DEVNET ?? "https://api.devnet.solana.com",
    rpcMainnet: process.env.SOLANA_RPC_MAINNET ?? "https://api.mainnet-beta.solana.com",
    heliusApiKey: process.env.HELIUS_API_KEY ?? "",
    coingeckoApiKey: process.env.COINGECKO_API_KEY ?? "",
    coingeckoPro: process.env.COINGECKO_PRO === "true",
    birdeyeApiKey: process.env.BIRDEYE_API_KEY ?? "",
    jupiterApiKey: process.env.JUPITER_API_KEY ?? "",
    feeTreasury: process.env.PLATFORM_FEE_TREASURY ?? "",
    feeTreasuryAllowlist: process.env.FEE_TREASURY_ALLOWLIST ?? "",
    resendApiKey: process.env.RESEND_API_KEY ?? "",
    /** Ops alerts to a Telegram chat (both needed; set as secrets, never in the frontend). */
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN ?? "",
    telegramChatId: process.env.TELEGRAM_CHAT_ID ?? "",
    /** Web Push (VAPID) key pair, base64url. The public half is served to browsers; the private half stays here. */
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? "",
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY ?? "",
    emailFrom: process.env.EMAIL_FROM ?? "",
    supportEmail: process.env.SUPPORT_EMAIL ?? "",
    securityEmail: process.env.SECURITY_EMAIL ?? "",
    /** The legal entity that operates OZRAN and issues fee receipts. Shown only when set; never invented. */
    legalName: process.env.LEGAL_ENTITY_NAME ?? "",
    legalAddress: process.env.LEGAL_ENTITY_ADDRESS ?? "",
    legalRegistration: process.env.LEGAL_ENTITY_REGISTRATION ?? "",
  };
}

function splitList(v?: string) {
  return (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

export function rpcUrlFor(network: NetworkId) {
  const env = serverEnv();
  if (env.heliusApiKey) {
    return network === "mainnet"
      ? `https://mainnet.helius-rpc.com/?api-key=${env.heliusApiKey}`
      : `https://devnet.helius-rpc.com/?api-key=${env.heliusApiKey}`;
  }
  return network === "mainnet" ? env.rpcMainnet : env.rpcDevnet;
}
