import { publicEnv, type NetworkId } from "@/lib/env";

/**
 * What can be opened on Mainnet, one by one (docs/DEPLOYMENT.md). The repository variable MAINNET_SERVICES names the open
 * ones; without it nothing is open, also when Mainnet itself is on. scripts/resolve-mainnet-flags.mjs has the same list.
 *
 * A closed service takes nothing new. What a person already has stays in reach: cancelling an order, and voting on or
 * executing a vault's payment, need only Mainnet. The launchpad has a switch of its own (LAUNCHPAD_MAINNET).
 */
export const MAINNET_SERVICES = ["token-creation", "swaps", "limit-orders", "recurring-buys", "vaults", "copy-following"] as const;
export type MainnetService = (typeof MAINNET_SERVICES)[number];

export function openMainnetServices(): MainnetService[] {
  if (!publicEnv.mainnetEnabled) return [];
  const named = (process.env.NEXT_PUBLIC_MAINNET_SERVICES ?? "").split(",").map((s) => s.trim());
  return MAINNET_SERVICES.filter((s) => named.includes(s));
}

/** Devnet is always open. */
export const isServiceOpen = (service: MainnetService, network: NetworkId = "mainnet") => network !== "mainnet" || openMainnetServices().includes(service);
