/** A vault that was paid for is not lost when the page closes before it reaches the list (BUG-138). */
import { beforeEach, expect, it, vi } from "vitest";
import { PENDING_VAULT_MAX_AGE_MS, PENDING_VAULTS_KEY, addPendingVault, readPendingVaults, removePendingVault, resumePendingVaults } from "@/lib/client/pending-vaults";

const map = new Map<string, string>();
const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
const vault = (multisig: string) => ({ multisig, network: "mainnet" as const, name: "Team", kind: "PROJECT" });
beforeEach(() => map.clear());

it("registers a kept vault with its own name, kind and network, once", async () => {
  addPendingVault(store, vault("A"));
  addPendingVault(store, vault("A"));
  const register = vi.fn(async () => ({}));
  expect(await resumePendingVaults(store, [], register)).toBe(1);
  expect(register).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(vault("A")));
  expect(map.size).toBe(0);
});

it("asks nothing for one that is already in the list", async () => {
  addPendingVault(store, vault("A"));
  const register = vi.fn(async () => ({}));
  expect(await resumePendingVaults(store, [null, "A"], register)).toBe(0);
  expect(register).not.toHaveBeenCalled();
  expect(readPendingVaults(store)).toEqual([]);
});

it("keeps it while the network or the server does not know it yet, and drops it when it is registered elsewhere", async () => {
  for (const m of ["not-yet", "other-account", "offline", "taken"]) addPendingVault(store, vault(m));
  const status: Record<string, number> = { "not-yet": 400, "other-account": 403, offline: 0, taken: 409 };
  expect(await resumePendingVaults(store, [], async (p) => { throw Object.assign(new Error(), { status: status[p.multisig] }); })).toBe(0);
  expect(readPendingVaults(store).map((p) => p.multisig)).toEqual(["not-yet", "other-account", "offline"]);
});

it("forgets old and unreadable entries, and a blocked storage is no error", () => {
  addPendingVault(store, vault("old"), Date.now() - PENDING_VAULT_MAX_AGE_MS - 1);
  expect(readPendingVaults(store)).toEqual([]);
  map.set(PENDING_VAULTS_KEY, '[{"multisig":1},null]');
  expect(readPendingVaults(store)).toEqual([]);
  map.set(PENDING_VAULTS_KEY, "{");
  expect(readPendingVaults(store)).toEqual([]);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(() => addPendingVault({ ...store, setItem: () => { throw new Error("full"); } }, vault("B"))).not.toThrow();
  warn.mockRestore();
  addPendingVault(store, vault("C"));
  removePendingVault(store, "C");
  expect(map.has(PENDING_VAULTS_KEY)).toBe(false);
});
