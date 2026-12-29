import { describe, expect, it } from "vitest";
import { runsElsewhere } from "@/lib/copy-trade/vault-owner";

describe("vault card: bot running for another wallet", () => {
  it("warns only when the automation is on for a different wallet than the connected one", () => {
    expect(runsElsewhere({ enabled: true, ownerWallet: "A" }, "B")).toBe(true);
    expect(runsElsewhere({ enabled: true, ownerWallet: "A" }, "A")).toBe(false);
    expect(runsElsewhere({ enabled: false, ownerWallet: "A" }, "B")).toBe(false);
    expect(runsElsewhere(null, "B")).toBe(false);
    expect(runsElsewhere({ enabled: true, ownerWallet: "A" }, null)).toBe(false);
  });
});
