import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { evaluateIndicators, extensionUse, type TokenScan } from "@/lib/solana/scan-token";
import { computeFactors, type TrustInput } from "@/lib/trust/score";
import en from "@/messages/en.json";

// BUG-150: having an extension was reported as using it. States as the chain returned them for PYUSD on 2026-12-29.
const AUTH = "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk";
const fee = (bps: number, max: number) => ({ epoch: 605, maximumFee: max, transferFeeBasisPoints: bps });
const PYUSD = {
  transferHook: { authority: AUTH, programId: null },
  transferFeeConfig: { newerTransferFee: fee(0, 0), olderTransferFee: fee(0, 0), transferFeeConfigAuthority: AUTH },
  permanentDelegate: { delegate: AUTH },
};

describe("extensionUse", () => {
  it("tells what is used, what can be turned on and what nobody can use", () => {
    expect(extensionUse("transferHook", PYUSD.transferHook, null)).toBe("idle");
    expect(extensionUse("transferHook", { authority: null, programId: null }, null)).toBe("off");
    expect(extensionUse("transferHook", { authority: null, programId: AUTH }, null)).toBe("active");
    expect(extensionUse("transferFeeConfig", PYUSD.transferFeeConfig, null)).toBe("idle");
    expect(extensionUse("transferFeeConfig", { ...PYUSD.transferFeeConfig, transferFeeConfigAuthority: null }, null)).toBe("off");
    // A fee that starts next epoch, or one that still runs, counts.
    expect(extensionUse("transferFeeConfig", { ...PYUSD.transferFeeConfig, newerTransferFee: fee(100, 5_000) }, null)).toBe("active");
    expect(extensionUse("transferFeeConfig", { ...PYUSD.transferFeeConfig, olderTransferFee: fee(100, 5_000) }, null)).toBe("active");
    expect(extensionUse("defaultAccountState", { accountState: "initialized" }, AUTH)).toBe("idle");
    expect(extensionUse("defaultAccountState", { accountState: "initialized" }, null)).toBe("off");
    expect(extensionUse("defaultAccountState", { accountState: "frozen" }, AUTH)).toBe("active");
    expect(extensionUse("permanentDelegate", PYUSD.permanentDelegate, null)).toBe("active");
    expect(extensionUse("permanentDelegate", { delegate: null }, null)).toBe("off");
    expect(extensionUse("mintCloseAuthority", { closeAuthority: null }, null)).toBe("off");
  });

  it("a state that cannot be read counts as in use", () => {
    for (const e of ["transferHook", "transferFeeConfig", "defaultAccountState", "permanentDelegate", "mintCloseAuthority"]) {
      expect(extensionUse(e, undefined, null)).toBe("active");
      expect(extensionUse(e, {}, null)).toBe("active");
    }
    expect(extensionUse("transferFeeConfig", { newerTransferFee: {}, olderTransferFee: {} }, null)).toBe("active");
  });
});

const scan = (over: Partial<TokenScan>) => evaluateIndicators({
  network: "mainnet", mint: "m", program: "TOKEN_2022", decimals: 6, supply: "1", mintAuthority: null, freezeAuthority: null,
  metadata: { source: "token2022", isMutable: false }, extensions: [], creation: null, holders: [], top10Percent: 5, market: null, pairs: [], ...over,
});
const level = (over: Partial<TokenScan>, key: string) => scan(over).find((i) => i.key === key)?.level;

describe("scanner indicators", () => {
  it("does not claim a fee or a hook that is not there", () => {
    const extensions = ["transferHook", "transferFeeConfig", "defaultAccountState", "permanentDelegate"];
    const idle = { extensions, extensionUse: { transferHook: "idle", transferFeeConfig: "idle", defaultAccountState: "idle" } as const };
    expect([level(idle, "ext_transferHook"), level(idle, "ext_transferFeeConfig"), level(idle, "ext_defaultAccountState"), level(idle, "ext_permanentDelegate")]).toEqual(["caution", "info", "info", "warning"]);
    expect(level({ extensions }, "ext_transferHook")).toBe("warning");
    expect(level({ extensions, extensionUse: { transferHook: "off" } }, "ext_transferHook")).toBeUndefined();
    const texts = en.scanner.token.ind as Record<string, Record<string, string>>;
    for (const i of scan(idle)) expect(texts[i.key][i.level], `${i.key}.${i.level}`).toBeTruthy();
  });

  it("a name record that could not be read is unknown, not missing", () => {
    expect(level({ metadata: null }, "metadata")).toBe("unknown");
    expect(level({ metadata: { source: "none" } }, "metadata")).toBe("caution");
    expect(en.scanner.token.ind.metadata.unknown).toBeTruthy();
  });
});

describe("Trust Score", () => {
  const input = (over: Partial<TrustInput>): TrustInput => ({
    network: "mainnet", program: "TOKEN_2022", mintAuthority: null, freezeAuthority: null, extensions: [], metadata: { source: "token2022", isMutable: false },
    holders: [], creation: null, creator: null, market: null, lp: null, nowSec: 1, ...over,
  });
  const f = (over: Partial<TrustInput>, key: string) => computeFactors(input(over)).find((x) => x.key === key)!;

  it("takes less for a hook without a program and nothing for what nobody can use", () => {
    const extensions = ["transferHook"];
    expect(f({ extensions }, "extensions")).toMatchObject({ impact: -15, outcome: "risky" });
    expect(f({ extensions, extensionUse: { transferHook: "idle" } }, "extensions")).toMatchObject({ impact: -5, outcome: "caution" });
    expect(f({ extensions, extensionUse: { transferHook: "off" } }, "extensions")).toMatchObject({ outcome: "none" });
    expect(f({ extensions, extensionUse: { transferHook: "off" } }, "extensions").impact).toBeCloseTo(0);
  });

  it("does not take points for a name record that could not be read", () => {
    expect(f({ metadata: null }, "metadata")).toMatchObject({ impact: 0, status: "unavailable", outcome: "unavailable" });
    expect(en.trustScore.factor.metadata.unavailable).toBeTruthy();
  });
});
