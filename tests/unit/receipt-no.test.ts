import { describe, expect, it } from "vitest";
import { parseReceiptNo, receiptNo } from "@/lib/finance/receipt-no";

describe("receipt numbers (CR-13)", () => {
  it("real payments have their own series; test SOL is marked as such", () => {
    expect(receiptNo({ network: "mainnet", number: 87, mainnetNumber: 1 })).toBe("OZR-000001");
    expect(receiptNo({ network: "devnet", number: 87, mainnetNumber: null })).toBe("TEST-000087");
    expect(receiptNo({ network: "mainnet", number: 2, mainnetNumber: 1_234_567 })).toBe("OZR-1234567");
  });
  it("finds a receipt by the number a customer writes", () => {
    for (const s of ["OZR-000012", "ozr-12", " OZR 12 ", "OZR12"]) expect(parseReceiptNo(s), s).toEqual({ network: "mainnet", mainnetNumber: 12 });
    expect(parseReceiptNo("TEST-000087")).toEqual({ network: "devnet", number: 87 });
    for (const s of ["", "12", "OZR-", "OZR-1a", "OZR-1234567890", "DrQADo"]) expect(parseReceiptNo(s), s).toBeNull();
  });
});
