/**
 * BUG-005 (client side): a creation the wallet sent is kept in local storage until the server gives a final status,
 * and re-submitted on the next visit to the Token Creator.
 */
import { describe, expect, it, vi } from "vitest";
import { PENDING_KEY, PENDING_MAX_AGE_MS, addPending, openCreation, readPending, removePending, resumePending, type PendingCreation } from "@/lib/client/pending-creations";

function memory() {
  const m = new Map<string, string>();
  return { getItem: (key: string) => m.get(key) ?? null, setItem: (key: string, v: string) => void m.set(key, v), removeItem: (key: string) => void m.delete(key), m };
}
const entry = (id: string, at = Date.now()): PendingCreation => ({ creationId: id, mint: `mint-${id}`, signature: `sig-${id}`, network: "devnet", symbol: `S${id}`, at });
const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

describe("pending token creations", () => {
  it("adds, replaces by creation id, and removes entries", () => {
    const s = memory();
    addPending(s, entry("a"));
    addPending(s, entry("b"));
    addPending(s, { ...entry("a"), signature: "sig-a2" });
    expect(readPending(s).map((p) => [p.creationId, p.signature])).toEqual([["b", "sig-b"], ["a", "sig-a2"]]);
    removePending(s, "b");
    removePending(s, "a");
    expect(s.m.has(PENDING_KEY)).toBe(false);
  });

  it("drops entries older than a day and ignores unreadable storage", () => {
    const s = memory();
    const now = Date.now();
    addPending(s, entry("old"), now - PENDING_MAX_AGE_MS - 1);
    addPending(s, entry("new"), now);
    expect(readPending(s, now).map((p) => p.creationId)).toEqual(["new"]);
    s.setItem(PENDING_KEY, "{not json");
    expect(readPending(s)).toEqual([]);
    s.setItem(PENDING_KEY, JSON.stringify([{ creationId: 1 }, entry("ok")]));
    expect(readPending(s).map((p) => p.creationId)).toEqual(["ok"]);
  });

  it("a storage that refuses writes does not throw (the server recovers the creation on its own)", () => {
    const s = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => { throw new Error("blocked"); } };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => addPending(s, entry("a"))).not.toThrow();
    expect(() => removePending(s, "a")).not.toThrow();
    warn.mockRestore();
  });

  it("resubmits each entry: final statuses and 404/409 remove it, anything else keeps it for the next visit", async () => {
    const s = memory();
    for (const id of ["ok", "failed", "expired", "waiting", "gone", "taken", "offline", "server"]) addPending(s, entry(id));
    const answers: Record<string, () => Promise<{ status: string }>> = {
      ok: async () => ({ status: "CONFIRMED" }),
      failed: async () => ({ status: "FAILED" }),
      expired: async () => ({ status: "EXPIRED" }),
      waiting: async () => ({ status: "SUBMITTED" }),
      gone: async () => { throw httpError(404); },
      taken: async () => { throw httpError(409); },
      offline: async () => { throw new TypeError("Failed to fetch"); },
      server: async () => { throw httpError(500); },
    };
    const submit = vi.fn((p: PendingCreation) => answers[p.creationId]());
    const confirmed = await resumePending(s, submit);
    expect(submit).toHaveBeenCalledTimes(8);
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ creationId: "ok", signature: "sig-ok", mint: "mint-ok" }));
    expect(confirmed.map((p) => p.symbol)).toEqual(["Sok"]);
    expect(readPending(s).map((p) => p.creationId).sort()).toEqual(["offline", "server", "waiting"]);
  });
});

describe("BUG-131: no second token after the page was closed", () => {
  it("finds the creation already sent for this symbol and network, until it is settled or a day old", () => {
    const s = memory();
    const now = Date.now();
    addPending(s, { ...entry("a"), network: "mainnet", symbol: "OZRN" }, now);
    expect(openCreation(s, "mainnet", " OZRN ", now)?.creationId).toBe("a");
    expect(openCreation(s, "devnet", "OZRN", now)).toBeNull();
    expect(openCreation(s, "mainnet", "OTHER", now)).toBeNull();
    expect(openCreation(s, "mainnet", "OZRN", now + PENDING_MAX_AGE_MS + 1)).toBeNull();
    removePending(s, "a");
    expect(openCreation(s, "mainnet", "OZRN", now)).toBeNull();
  });
});
