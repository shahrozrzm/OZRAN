import { describe, expect, it } from "vitest";
import { globSync, readFileSync } from "node:fs";
import { txText } from "@/lib/client/tx-errors";
import en from "@/messages/en.json";

const text = (key: string) => (en.tx as Record<string, string>)[key];

/** BUG-052: a person must read what happened, never an internal code or a simulation log. */
describe("texts for errors of a transaction", () => {
  it.each([
    ["INSUFFICIENT_FUNDS", "insufficientFunds"],
    ["TX_FAILED", "failed"],
    ["TX_EXPIRED", "expired"],
    ["TX_UNCONFIRMED", "unconfirmed"],
    ["WALLET_NOT_CONNECTED", "walletRequired"],
    ["FEE_PAYER_MISMATCH", "otherWallet"],
    ["NO_DEVNET_POOL", "noDevnetPool"],
    ["NO_QUOTE", "noQuote"],
    ["User rejected the request.", "rejected"],
    ["Approval Denied", "rejected"],
    ["Transaction request cancelled by user", "rejected"],
    ["Plugin Closed", "rejected"],
    ['SIMULATION_FAILED: {"InstructionError":[0,{"Custom":6001}]} Program log: x', "simulationFailed"],
    ['SIMULATION_FAILED: {"InstructionError":[4,{"Custom":6001}]} Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 failed: custom program error: 0x1771', "priceMoved"],
    ['SIMULATION_FAILED: {"InstructionError":[3,{"Custom":3007}]} Program DCA265Vj8a9CEuX1eb1LWRnDT7uK6q1xMipnNyatn23M failed: custom program error: 0xbbf', "recurringToken"],
    ["TX_REJECTED: The price moved since you confirmed; review the new amounts", "priceMoved"],
    ["failed to get latest blockhash: TypeError: Failed to fetch", "network"],
    ["429 Too Many Requests", "network"],
    ["", "simulationFailed"],
  ])("%s", (message, key) => {
    expect(txText(message)?.key).toBe(key);
    expect(typeof text(key), key).toBe("string");
  });

  it("keeps the reason when our own check stopped the transaction, and never calls it a refusal by the user", () => {
    expect(txText("TX_REJECTED: The fee payer is not your wallet")).toEqual({ key: "stopped", values: { reason: "The fee payer is not your wallet" } });
  });

  it("leaves texts that are already meant for people alone", () => {
    for (const m of ["Network error. Check your connection and try again.", "مقدار معتبر نیست", "Vault limit reached (25)", "This request was already handled"]) expect(txText(m), m).toBeNull();
  });

  it("knows every internal code the browser code throws", () => {
    // Not shown in a toast: used inside the Phantom return page and the sign-in, which have their own texts.
    const own = new Set(["PHANTOM_DECRYPT"]);
    const codes = new Set<string>();
    for (const f of [...globSync("src/lib/{client,trade,swig}/**/*.ts"), ...globSync("src/components/**/*.{ts,tsx}")])
      for (const m of readFileSync(f, "utf8").matchAll(/new Error\("([A-Z][A-Z0-9_]{4,})"\)/g)) codes.add(m[1]);
    expect(codes.size).toBeGreaterThan(6);
    for (const c of codes) if (!own.has(c)) expect(txText(c), c).not.toBeNull();
  });

  it("no component shows the raw message of a caught error after a wallet call", () => {
    const raw: string[] = [];
    for (const f of globSync("src/components/{trade,vaults,tokens,launchpad,intel,shell}/**/*.tsx")) {
      const s = readFileSync(f, "utf8");
      if (/toast\.error\([^\n]*: m(sg)?(\.slice\([^)]*\))?\)/.test(s)) raw.push(f);
    }
    expect(raw).toEqual([]);
  });
});
