/**
 * Squads vaults whose creation was sent to the network but which are not in OZRAN's list yet (BUG-138). The page can be
 * closed between the wallet's signature and the registration; the multisig then exists, paid for, and its address was
 * nowhere to be found. It is kept on this device and registered on the next visit to the vaults page.
 *
 * Only public data is kept: address, network, the name and kind chosen. Never a key.
 */
export const PENDING_VAULTS_KEY = "ozran.pendingVaults";
export const PENDING_VAULT_MAX_AGE_MS = 7 * 24 * 3_600_000;
const MAX_ENTRIES = 10;

export type PendingVault = { multisig: string; network: "devnet" | "mainnet"; name: string; kind: string; at: number };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function valid(p: unknown): p is PendingVault {
  const o = p as PendingVault;
  return !!o && typeof o.multisig === "string" && (o.network === "devnet" || o.network === "mainnet") && typeof o.name === "string" && typeof o.kind === "string" && typeof o.at === "number";
}

export function readPendingVaults(store: Store, now = Date.now()): PendingVault[] {
  try {
    const list: unknown = JSON.parse(store.getItem(PENDING_VAULTS_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter(valid).filter((p) => now - p.at < PENDING_VAULT_MAX_AGE_MS) : [];
  } catch {
    return [];
  }
}

function write(store: Store, list: PendingVault[]) {
  // A full or blocked storage must not turn a vault that was made into an error on the page.
  try {
    if (list.length) store.setItem(PENDING_VAULTS_KEY, JSON.stringify(list.slice(-MAX_ENTRIES)));
    else store.removeItem(PENDING_VAULTS_KEY);
  } catch (e) {
    console.warn("[pending-vaults] could not save", e);
  }
}

export function addPendingVault(store: Store, p: Omit<PendingVault, "at">, now = Date.now()) {
  write(store, [...readPendingVaults(store, now).filter((x) => x.multisig !== p.multisig), { ...p, at: now }]);
}

export function removePendingVault(store: Store, multisig: string) {
  write(store, readPendingVaults(store).filter((x) => x.multisig !== multisig));
}

/**
 * Registers what is still missing from `listed` (the multisig addresses the server already shows). An entry goes away once
 * it is registered (also by somebody else: 409); any other answer keeps it for the next visit, because the transaction may
 * still be on its way, or another account may be signed in. Returns how many were added now.
 */
export async function resumePendingVaults(store: Store, listed: (string | null)[], register: (p: PendingVault) => Promise<unknown>, now = Date.now()): Promise<number> {
  let added = 0;
  for (const p of readPendingVaults(store, now)) {
    if (listed.includes(p.multisig)) { removePendingVault(store, p.multisig); continue; }
    try {
      await register(p);
      removePendingVault(store, p.multisig);
      added++;
    } catch (e) {
      if ((e as { status?: number }).status === 409) removePendingVault(store, p.multisig);
    }
  }
  return added;
}
