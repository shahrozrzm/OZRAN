/**
 * BUG-005: token creations whose transaction the wallet sent but the server has not recorded yet. Saved right after
 * signing, so a page closed before it reports back can report on the next visit to the Token Creator, through the same
 * submit route (which verifies the transaction on chain). The server also recovers these on its own (monitor job).
 *
 * Only public data is kept: creation id, mint address, signature, network and symbol. Never a key.
 */
export const PENDING_KEY = "ozran.pendingCreations";
export const PENDING_MAX_AGE_MS = 24 * 3_600_000;
const MAX_ENTRIES = 10;

export type PendingCreation = { creationId: string; mint: string; signature: string; network: string; symbol: string; at: number };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** A status the server will not change any more: the entry is done. */
const TERMINAL = new Set(["CONFIRMED", "FAILED", "EXPIRED"]);

function valid(p: unknown): p is PendingCreation {
  const o = p as PendingCreation;
  return !!o && typeof o.creationId === "string" && typeof o.mint === "string" && typeof o.signature === "string" && typeof o.network === "string" && typeof o.symbol === "string" && typeof o.at === "number";
}

/** Entries younger than a day; anything unreadable is ignored. */
export function readPending(store: Store, now = Date.now()): PendingCreation[] {
  try {
    const list: unknown = JSON.parse(store.getItem(PENDING_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter(valid).filter((p) => now - p.at < PENDING_MAX_AGE_MS) : [];
  } catch {
    return [];
  }
}

function write(store: Store, list: PendingCreation[]) {
  // Storage can be full or blocked (private browsing). This list only speeds recovery up; the server finds the
  // transaction by its mint on its own, so a failed write must not turn a sent transaction into an error on the page.
  try {
    if (list.length) store.setItem(PENDING_KEY, JSON.stringify(list.slice(-MAX_ENTRIES)));
    else store.removeItem(PENDING_KEY);
  } catch (e) {
    console.warn("[pending-creations] could not save", e);
  }
}

/** Saves (or replaces) the entry for a creation, stamped with the time it was sent. */
export function addPending(store: Store, p: Omit<PendingCreation, "at">, now = Date.now()) {
  write(store, [...readPending(store, now).filter((x) => x.creationId !== p.creationId), { ...p, at: now }]);
}

export function removePending(store: Store, creationId: string) {
  write(store, readPending(store).filter((x) => x.creationId !== creationId));
}

/**
 * The creation already sent for this symbol on this network whose result is not known yet. The form keeps its text when the
 * page is closed after signing, so "Create" must ask about that one first and not make a second token (BUG-131).
 */
export function openCreation(store: Store, network: string, symbol: string, now = Date.now()): PendingCreation | null {
  return readPending(store, now).findLast((p) => p.network === network && p.symbol === symbol.trim()) ?? null;
}

/**
 * Re-submits each pending creation. An entry is removed once the server gives a final status, or answers 404/409 (no
 * such creation for this account, or it was already finished another way). Any other error keeps it for the next
 * visit. Returns the creations the server now reports as confirmed.
 */
export async function resumePending(
  store: Store,
  submit: (p: PendingCreation) => Promise<{ status: string }>,
  now = Date.now(),
): Promise<PendingCreation[]> {
  const confirmed: PendingCreation[] = [];
  for (const p of readPending(store, now)) {
    try {
      const { status } = await submit(p);
      if (TERMINAL.has(status)) removePending(store, p.creationId);
      if (status === "CONFIRMED") confirmed.push(p);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 404 || status === 409) removePending(store, p.creationId);
    }
  }
  return confirmed;
}
