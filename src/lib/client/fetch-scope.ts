/** Query parameters that say whose or which data an address returns. The others (page, filter, sort...) are views of it. */
const IDENTITY = ["network", "wallet", "owner", "address", "mint"];

/**
 * What an API address is about. While a new address with the same scope loads (the next page, another filter), the old
 * rows may stay on screen; with another scope (Devnet → Mainnet, another token or wallet) they would be wrong.
 */
export function fetchScope(path: string): string {
  const [pathname, query = ""] = path.split("?");
  const q = new URLSearchParams(query);
  return [pathname, ...IDENTITY.map((k) => q.get(k) ?? "")].join("|");
}
