"use client";
import { useState } from "react";
import type { NetworkId } from "@/lib/env";

export const networkParam = (v: string | null): NetworkId | null => (v === "devnet" || v === "mainnet" ? v : null);

/**
 * The network of a page that shows an address from its URL. With an address there, the URL alone says which network, so
 * a link, the search or the back button never shows it with the other network's data (BUG-077). Without one, the choice.
 */
export function useScanNetwork(params: { get(k: string): string | null }, app: NetworkId): [NetworkId, (n: NetworkId) => void] {
  const [picked, setPicked] = useState<NetworkId | null>(null);
  const inUrl = networkParam(params.get("network"));
  return [params.get("address") ? inUrl ?? "mainnet" : picked ?? inUrl ?? app, setPicked];
}
