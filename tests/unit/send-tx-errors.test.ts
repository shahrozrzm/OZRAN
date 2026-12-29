import { describe, expect, it } from "vitest";
import { isFundsError } from "@/lib/client/send-tx";

describe("isFundsError", () => {
  it("treats a wallet with no SOL on the network as a funds problem", () => {
    expect(isFundsError("InvalidAccountForFee", "")).toBe(true);
    expect(isFundsError("AccountNotFound", "")).toBe(true);
    expect(isFundsError({ InstructionError: [0, { Custom: 1 }] }, "Transfer: insufficient lamports 10, need 20")).toBe(true);
    expect(isFundsError({ InsufficientFundsForRent: { account_index: 0 } }, "")).toBe(true);
  });
  it("leaves other failures alone", () => {
    expect(isFundsError({ InstructionError: [2, "InvalidAccountData"] }, "")).toBe(false);
    expect(isFundsError("BlockhashNotFound", "")).toBe(false);
  });
});

describe("confirmation outcomes are never reported as success unless confirmed", async () => {
  const { vi } = await import("vitest");
  vi.useFakeTimers();
  const { confirmOrThrow, waitForConfirmation } = await import("@/lib/client/send-tx");
  const { txCommonKey, TX_UNCONFIRMED } = await import("@/lib/client/tx-errors");
  type Status = { err: unknown; confirmationStatus?: string } | null;
  const conn = (statuses: Status[], height = 10) => {
    let i = 0;
    return {
      getSignatureStatuses: async () => ({ value: [statuses[Math.min(i++, statuses.length - 1)]] }),
      getBlockHeight: async () => height,
    } as unknown as Parameters<typeof waitForConfirmation>[0];
  };
  const run = async <T,>(p: Promise<T>) => { const settled = p.then((v) => ({ v }), (e: Error) => ({ e })); await vi.runAllTimersAsync(); return settled; };

  it("resolves only on confirmed or finalized", async () => {
    expect(await run(confirmOrThrow(conn([null, { err: null, confirmationStatus: "processed" }, { err: null, confirmationStatus: "confirmed" }]), "s", 100))).toEqual({ v: undefined });
  });
  it("a timeout is TX_UNCONFIRMED, not success", async () => {
    const r = await run(confirmOrThrow(conn([null]), "s", 100, 5_000));
    expect("e" in r && r.e.message).toBe(TX_UNCONFIRMED);
    expect(await run(waitForConfirmation(conn([null]), "s", 100, 5_000))).toEqual({ v: false }); // the low-level helper still reports "pending"
  });
  it("on-chain failure and expiry throw", async () => {
    const failed = await run(confirmOrThrow(conn([{ err: { InstructionError: [0, "Custom"] } }]), "s", 100));
    expect("e" in failed && failed.e.message).toBe("TX_FAILED");
    const expired = await run(confirmOrThrow(conn([null], 101), "s", 100));
    expect("e" in expired && expired.e.message).toBe("TX_EXPIRED");
  });
  it("a lost answer while waiting is not a failure: the transaction was already sent (BUG-068)", async () => {
    const ok = { err: null, confirmationStatus: "confirmed" };
    let n = 0;
    const flaky = { getSignatureStatuses: async () => { if (++n < 3) throw new Error("429"); return { value: [ok] }; }, getBlockHeight: async () => 10 } as unknown as Parameters<typeof waitForConfirmation>[0];
    expect(await run(waitForConfirmation(flaky, "s", 100))).toEqual({ v: true });
    const dead = { getSignatureStatuses: async () => { throw new Error("Failed to fetch"); }, getBlockHeight: async () => 10 } as unknown as Parameters<typeof waitForConfirmation>[0];
    expect(await run(waitForConfirmation(dead, "s", 100, 5_000))).toEqual({ v: false });
  });
  it("a transaction that lands just before its time runs out is not called expired", async () => {
    expect(await run(waitForConfirmation(conn([null, { err: null, confirmationStatus: "processed" }, { err: null, confirmationStatus: "confirmed" }], 101), "s", 100))).toEqual({ v: true });
  });
  it("maps every outcome to a translated message key", () => {
    expect(txCommonKey("TX_FAILED")).toBe("txFailed");
    expect(txCommonKey("TX_EXPIRED")).toBe("txExpired");
    expect(txCommonKey(TX_UNCONFIRMED)).toBe("txUnconfirmed");
    expect(txCommonKey("something else")).toBeNull();
  });
});

describe("no page reports success on an unconfirmed transaction (source guard)", async () => {
  const { readFileSync, readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") || p.endsWith(".ts") ? [p] : []; });
  // A bare `await waitForConfirmation(...)` ignores the "still pending" result. Allowed only where the next step is a
  // server call that reads the transaction from the chain itself and fails unless it succeeded.
  const SERVER_VERIFIES = new Set(["src/components/tokens/token-manager.tsx", "src/components/tokens/create-wizard.tsx", "src/components/launchpad/onchain-sale.tsx"]);
  it("uses confirmOrThrow or checks the result", () => {
    const offenders = walk("src/components").filter((f) => !SERVER_VERIFIES.has(f.replaceAll("\\", "/"))).filter((f) => /^\s*await waitForConfirmation\(/m.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
