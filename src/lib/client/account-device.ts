import { deviceStore } from "./device-store";

/**
 * What this browser remembers belongs to one account (BUG-063). The wallet library reconnects the last wallet, and
 * drafts and copy-bot settings are kept in localStorage; none of them knows who is signed in. Without this file the
 * next account in the same browser got the wallet, the drafts and the bot settings of the one before it.
 */
const ACCOUNT_KEY = "ozran.account"; // the account the working copy below belongs to; "" = signed out
const WALLET_OWNER_KEY = "ozran.walletOwner";
const GUEST = "guest";
/** Kept per account. Interface preferences (theme, network, language) belong to the device and are not listed. */
const PERSONAL = ["ozran.tokenDraft", "ozran.launchWizard.v1", "ozran.pendingCreations", "ozran.copyBot.v1", "ozran.copyBot.spent.paper", "ozran.copyBot.spent.live", "ozran.copyBot.paper.devnet", "ozran.copyBot.paper.mainnet"];

let account: string | null | undefined; // undefined: the server has not answered yet
let waiting: (() => void)[] = [];
let chosen = false;
let early = false; // chosen before the server said for whom
const { getItem: get, setItem: set, removeItem: drop } = deviceStore; // with blocked storage the rule holds until the page closes
const me = () => account ?? GUEST;
const release = () => { const w = waiting; waiting = []; w.forEach((f) => f()); };

/**
 * Records the server's answer about who is signed in and swaps the personal entries when that changed. True when
 * something on the page may still belong to another account, so it has to be drawn anew.
 */
export function noteAccount(id: string | null): boolean {
  const first = account === undefined;
  // What is stored may already have been swapped by another tab: only the stored name says whose it is.
  const before = get(ACCOUNT_KEY) || null;
  const swap = !!before && before !== id;
  const leaving = first ? swap : !!account && account !== id;
  if (leaving) chosen = false;
  if (leaving && id) stopPush();
  if (swap) for (const k of PERSONAL) {
    const v = get(k);
    if (v !== null) set(`${k}~${before}`, v);
    drop(k);
  }
  let restored = false;
  if (id && id !== before) for (const k of PERSONAL) {
    const v = get(`${k}~${id}`);
    // Something begun before signing in is newer: it stays, and the older one waits.
    if (v !== null && get(k) === null) { set(k, v); drop(`${k}~${id}`); restored = true; }
  }
  account = id;
  if (get(ACCOUNT_KEY) !== (id ?? "")) set(ACCOUNT_KEY, id ?? "");
  if (early) { early = false; chosen = true; set(WALLET_OWNER_KEY, me()); }
  release();
  return leaving || (first && restored);
}
/** This browser's push address was registered for the account that leaves. A session that merely ran out keeps it. */
export function stopPush() {
  void navigator.serviceWorker?.getRegistration("/").then((r) => r?.pushManager?.getSubscription()).then((s) => s?.unsubscribe()).catch(() => {});
}
/** The server is out of reach: nobody knows whose page this is, so no wallet is connected on its own. */
export const accountUnknown = release;
export const accountIsKnown = () => account !== undefined;
/** Another tab of this browser signed in or out. */
export const isAccountChange = (e: StorageEvent) => e.key === ACCOUNT_KEY && (e.newValue ?? "") !== (account ?? "");
/** After an account was deleted: nothing of it stays in this browser. */
export function forgetAccount() { for (const k of [...PERSONAL, WALLET_OWNER_KEY]) drop(k); }

/** Before the person's own choice of a wallet takes effect. A promise only if an automatic attempt must end first. */
export function walletChosen(): Promise<void> | undefined {
  chosen = true;
  early = account === undefined;
  set(WALLET_OWNER_KEY, me());
  if (!waiting.length) return;
  release();
  return new Promise((r) => setTimeout(r, 0));
}
/** Asked by the wallet library before it connects without a tap: only for the account that connected this wallet. */
export async function mayAutoConnect() {
  if (chosen) return true;
  if (account === undefined) await new Promise<void>((r) => { waiting.push(r); });
  if (chosen || account === undefined) return false;
  const owner = get(WALLET_OWNER_KEY);
  // null: remembered before this rule existed. `keepWallet` decides once the address is known.
  return owner === null || owner === me();
}
/** Whether a connected wallet may stay for the present account. */
export function keepWallet(linked: boolean) {
  if (linked) { if (get(WALLET_OWNER_KEY) !== me()) set(WALLET_OWNER_KEY, me()); return true; }
  const owner = get(WALLET_OWNER_KEY);
  return owner === me() || (owner === null && !account);
}
