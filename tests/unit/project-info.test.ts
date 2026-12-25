/** Roadmap changes, one-time codes, token page settings, page trail, treasury movements and the curve's first-buy cost. */
import { describe, expect, it } from "vitest";
import { NEEDS_AUDIT, ROADMAP, applyChanges, changeProblem, doneCount, type RoadmapChange } from "@/lib/roadmap";
import { codeAt, fromBase32, matchStep, otpauthUrl, stepAt, toBase32 } from "@/lib/totp";
import { HUB_DEFAULTS, readHubSettings } from "@/lib/token-hub";
import { OFFICIAL_WALLETS, solChange } from "@/lib/treasury";
import { trailFor } from "@/components/shell/nav-config";
import { buyOverhead } from "@/lib/launchpad/curve";
import { rentExempt } from "@/lib/solana/constants";

const change = (itemKey: string, toStatus: RoadmapChange["toStatus"], createdAt: string): RoadmapChange => ({ id: createdAt, itemKey, fromStatus: "planned", toStatus, note: "Checked by hand", evidenceUrl: null, createdAt });

describe("roadmap changes", () => {
  const item = ROADMAP.find((i) => !NEEDS_AUDIT.includes(i.key) && i.key !== "externalAudit" && i.status !== "completed")!;
  it("applies the newest change of an item and leaves the others alone", () => {
    const live = applyChanges([change(item.key, "testing", "2099-01-02T00:00:00Z"), change(item.key, "delayed", "2099-01-01T00:00:00Z")]);
    expect(live.find((i) => i.key === item.key)).toMatchObject({ status: "testing", since: "2099-01-02" });
    expect(live.filter((i) => i.key !== item.key)).toEqual(ROADMAP.filter((i) => i.key !== item.key));
  });
  it("lets a later status in the code win, and ignores unknown items and statuses", () => {
    expect(applyChanges([change(item.key, "delayed", "2020-01-01T00:00:00Z"), change("nope", "completed", "2099-01-01T00:00:00Z"), change(item.key, "moon" as never, "2099-01-01T00:00:00Z")])).toEqual(ROADMAP);
  });
  it("needs evidence for finished work, and an external audit for anything that holds funds", () => {
    const link = "https://github.com/shahrozrzm/OZRAN/actions";
    expect(changeProblem(ROADMAP, "nope", "planned", null)).toBe("unknownItem");
    expect(changeProblem(ROADMAP, item.key, item.status, null)).toBe("sameStatus");
    for (const s of ["completed", "released", "partial", "testing"] as const) if (s !== item.status) expect(changeProblem(ROADMAP, item.key, s, null), s).toBe("evidence");
    expect(changeProblem(ROADMAP, item.key, "delayed", null)).toBeNull();
    for (const k of ["curveProgram", "liquidityLock", "tradingVault", "launchProtection", "multiDex", "mainnet"]) for (const s of ["completed", "released"] as const) expect(changeProblem(ROADMAP, k, s, link), k).toBe("audit");
    const audited = ROADMAP.map((i) => (i.key === "externalAudit" ? { ...i, status: "completed" as const } : i));
    expect(changeProblem(audited, "curveProgram", "completed", link)).toBeNull();
    expect(doneCount(audited)).toBe(doneCount(ROADMAP) + 1);
  });
});

describe("one-time codes", () => {
  // RFC 6238, appendix B (SHA-1); the RFC lists 8 digits, authenticator apps show the last 6.
  const secret = toBase32(Buffer.from("12345678901234567890"));
  it("matches the RFC 6238 test vectors", () => {
    for (const [seconds, code] of [[59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"], [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"]] as const) {
      expect(codeAt(secret, stepAt(seconds * 1000)), String(seconds)).toBe(code.slice(-6));
    }
  });
  it("reads back what it writes, with spaces and lower case, and refuses other text", () => {
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(Buffer.from(fromBase32("gezd gnbv gy3t qojq gezd gnbv gy3t qojq")).toString()).toBe("12345678901234567890");
    expect(() => fromBase32("not base32!")).toThrow();
  });
  it("accepts one step either side, once, and nothing older", () => {
    const now = 1_800_000_000_000, step = stepAt(now);
    for (const d of [-1, 0, 1]) expect(matchStep(secret, codeAt(secret, step + d), 0, now)).toBe(step + d);
    for (const d of [-2, 2]) expect(matchStep(secret, codeAt(secret, step + d), 0, now)).toBeNull();
    expect(matchStep(secret, codeAt(secret, step), step, now)).toBeNull();
    for (const bad of ["", "12345", "1234567", "12345a", "１２３４５６"]) expect(matchStep(secret, bad, 0, now)).toBeNull();
  });
  it("writes the address authenticator apps read", () => {
    expect(otpauthUrl("ABC", "a b")).toBe("otpauth://totp/OZRAN%3Aa%20b?secret=ABC&issuer=OZRAN&algorithm=SHA1&digits=6&period=30");
  });
});

describe("token page settings", () => {
  it("drops anything unexpected, so a fixed section can never be hidden", () => {
    for (const raw of [null, undefined, 3, "x", [], {}, { hidden: "tokenomics", progress: { stage: "moon", note: "x", at: "y" } }]) expect(readHubSettings(raw)).toEqual(HUB_DEFAULTS);
    expect(readHubSettings({ hidden: ["trade", "status", "safety", "activity"], progress: { stage: "inProgress", note: "n", at: "2026-12-23", price: 5 } })).toEqual({ hidden: ["activity"], progress: { stage: "inProgress", note: "n", at: "2026-12-23" } });
  });
});

describe("page trail", () => {
  it("is empty on menu pages and names the way back on detail pages", () => {
    for (const p of ["/app", "/app/market", "/app/launchpad"]) expect(trailFor(p), p).toEqual([]);
    expect(trailFor("/app/market/So11111111111111111111111111111111111111112").at(-1)?.href).toBe("/app/market");
    expect(trailFor("/app/launchpad/curves/abc").at(-1)?.href).toMatch(/^\/app\/launchpad/);
    expect(trailFor("/app/marketing/x")).toEqual([]);
  });
});

describe("official wallets", () => {
  it("claims no wallet that does not exist", () => { expect(Object.values(OFFICIAL_WALLETS)).toEqual([null, null, null]); });
  it("reads the SOL an address gained or lost, never from a failed transaction", () => {
    const tx = (err: unknown) => ({ blockTime: 1, meta: { err, preBalances: [10, 5, 1], postBalances: [4, 10, 1] }, transaction: { message: { accountKeys: [{ pubkey: "A" }, "B", "C"] } } });
    expect([solChange(tx(null), "A"), solChange(tx(null), "B"), solChange(tx(null), "C"), solChange(tx(null), "D"), solChange(tx({}), "B"), solChange(null, "A")]).toEqual([-6, 5, null, null, null, null]);
  });
});

describe("curve buy costs (U-1)", () => {
  it("counts the signature fee always and the account deposits on a first buy", () => {
    // The deposits the network asks today (getMinimumBalanceForRentExemption on Devnet and Mainnet, 2026-12-25).
    expect([0, 82, 165, 170, 607].map(rentExempt)).toEqual([329_600n, 540_750n, 754_475n, 767_350n, 1_892_625n]);
    expect(buyOverhead(null)).toBe(5_000n);
    expect(buyOverhead(false)).toBe(5_000n);
    expect(buyOverhead(true)).toBe(5_000n + 754_475n + rentExempt(129));
  });
});
