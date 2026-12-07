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
