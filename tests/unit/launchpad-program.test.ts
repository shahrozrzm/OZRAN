import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import {
  SALE_SIZE, buildCloseContribution, buildContribute, buildInitializeSale, buildRenounceGuardian, buildSetPaused, buildSweep, canCancel, decodeContribution, decodeSale,
  salePhase, sweepable, tokensFor, validateParams, vested, type SaleParams,
} from "@/lib/launchpad/program";

// Fixtures printed by programs/ozran-launchpad/tests/layout.rs (cargo test --test layout -- --nocapture).
const SALE = "ca40e8abb2ac22b701010101010101010101010101010101010101010101010101010101010101012a00000000000000020202020202020202020202020202020202020202020202020202020202020203030303030303030303030303030303030303030303030303030303030303030404040404040404040404040404040404040404040404040404040404040404e803000000000000030000000000000000f2052a0100000000c817a80400000000e1f50500000000009435770000000000d2496b0000000080234b6b00000000c4098051010000000000008d270000000000aa6a4c341006000000863ba101000000090000000190314b6b000000000000fefdfc070707070707070707070707070707070707070707070707070707070707070701552581451f020000e8030000000000000000000000000000";
const CONTRIBUTION = "b6bb0e6f48a7f2d405050505050505050505050505050505050505050505050505050505050505050606060606060606060606060606060606060606060606060606060606060606002f6859000000007b0000000000000001fb";
const INIT = "d067229ab3067dd02a00000000000000e803000000000000030000000000000000f2052a0100000000c817a80400000000e1f50500000000009435770000000000d2496b0000000080234b6b00000000c4098051010000000000008d270000000000010707070707070707070707070707070707070707070707070707070707070707";
const INIT_NO_GUARDIAN = INIT.slice(0, -66) + "00";
const SET_PAUSED = "5b3c7dc0b0e1a6da01";
const RENOUNCE_GUARDIAN = "8cc50984a9817123";
const SWEEP = "2817eaaf0e3d9ab1";
const CLOSE_CONTRIBUTION = "d4a2891d0a5fba81";
const CONTRIBUTE = "522144832000cd5f002f685900000000";

const bytes = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const k = (n: number) => new PublicKey(new Uint8Array(32).fill(n));
const params: SaleParams = {
  rateNum: 1000n, rateDen: 3n, softCap: 5_000_000_000n, hardCap: 20_000_000_000n, minContribution: 100_000_000n, maxPerWallet: 2_000_000_000n,
  startTs: 1_800_000_000, endTs: 1_800_086_400, tgeBps: 2500, cliffSeconds: 86_400, vestingSeconds: 2_592_000,
};

describe("launchpad program client matches the on-chain layout", () => {
  it("decodes a Sale account exactly", () => {
    const s = decodeSale(k(9), bytes(SALE))!;
    expect(s.creator.equals(k(1))).toBe(true);
    expect(s.saleId).toBe(42n);
    expect(s.tokenMint.equals(k(2)) && s.quoteMint.equals(k(3)) && s.treasury.equals(k(4))).toBe(true);
    expect([s.rateNum, s.rateDen, s.softCap, s.hardCap, s.minContribution, s.maxPerWallet]).toEqual([1000n, 3n, 5_000_000_000n, 20_000_000_000n, 100_000_000n, 2_000_000_000n]);
    expect([s.startTs, s.endTs, s.tgeBps, s.cliffSeconds, s.vestingSeconds]).toEqual([1_800_000_000, 1_800_086_400, 2500, 86_400, 2_592_000]);
    expect([s.tokensDeposited, s.totalRaised, s.contributors]).toEqual([6_666_666_666_666n, 7_000_000_000n, 9]);
    expect([s.finalized, s.finalizedTs, s.cancelled, s.depositReclaimed]).toEqual([true, 1_800_090_000, false, false]);
    expect(s.guardian?.equals(k(7))).toBe(true);
    expect([s.paused, s.totalEntitled, s.totalClaimed, s.totalRefunded]).toEqual([true, 2_333_333_333_333n, 1_000n, 0n]);
    expect(bytes(SALE).length).toBe(SALE_SIZE);
  });

  it("refuses sales from the first program layout instead of misreading them", () => {
    expect(decodeSale(k(9), bytes(SALE).subarray(0, SALE_SIZE - 57))).toBeNull();
  });

  it("decodes a Contribution account exactly and rejects other accounts", () => {
    const c = decodeContribution(bytes(CONTRIBUTION))!;
    expect(c.sale.equals(k(5)) && c.contributor.equals(k(6))).toBe(true);
    expect([c.amount, c.claimed, c.refunded]).toEqual([1_500_000_000n, 123n, true]);
    expect(decodeContribution(bytes(SALE))).toBeNull();
    expect(decodeSale(k(1), bytes(CONTRIBUTION))).toBeNull();
  });

  it("encodes initialize_sale and contribute data exactly", () => {
    const { ixs } = buildInitializeSale({ creator: k(1), tokenMint: k(2), treasury: k(4), saleId: 42n, params });
    expect(hex(ixs[0].data)).toBe(INIT_NO_GUARDIAN);
    expect(ixs[0].keys[0].isSigner && ixs[0].keys[0].isWritable).toBe(true);
    const withGuardian = buildInitializeSale({ creator: k(1), tokenMint: k(2), treasury: k(4), saleId: 42n, params, guardian: k(7) });
    expect(hex(withGuardian.ixs[0].data)).toBe(INIT);
    // INIT fixture carries Some(guardian); without one the option byte is 0 and the key is absent.
    expect(hex(buildInitializeSale({ creator: k(1), tokenMint: k(2), treasury: k(4), saleId: 42n, params, guardian: null }).ixs[0].data)).toBe(INIT_NO_GUARDIAN);
    const c = buildContribute({ contributor: k(6), sale: k(5), lamports: 1_500_000_000n });
    expect(hex(c[3].data)).toBe(CONTRIBUTE);
  });

  it("encodes set_paused, sweep and close_contribution exactly", () => {
    const sale = decodeSale(k(9), bytes(SALE))!;
    const p = buildSetPaused({ guardian: k(7), sale: k(9), paused: true })[0];
    expect(hex(p.data)).toBe(SET_PAUSED);
    expect(p.keys.map((x) => [x.isSigner, x.isWritable])).toEqual([[true, false], [false, true]]);
    const sw = buildSweep({ payer: k(8), sale })[0];
    expect(hex(sw.data)).toBe(SWEEP);
    expect(sw.keys).toHaveLength(13);
    expect(sw.keys[6].pubkey.equals(sale.treasury) && sw.keys[8].pubkey.equals(sale.creator)).toBe(true);
    const c = buildCloseContribution({ contributor: k(6), sale: k(9) })[0];
    expect(hex(c.data)).toBe(CLOSE_CONTRIBUTION);
    const r = buildRenounceGuardian({ guardian: k(7), sale: k(9) })[0];
    expect(hex(r.data)).toBe(RENOUNCE_GUARDIAN);
    expect(r.keys.map((x) => [x.isSigner, x.isWritable])).toEqual([[true, false], [false, true]]);
  });

  it("mirrors the program's cancel and sweep rules", () => {
    const base = { cancelled: false, finalized: false, endTs: 200, totalRaised: 4n, softCap: 5n };
    expect(canCancel(base, 100)).toBe(true);
    expect(canCancel({ ...base, totalRaised: 5n }, 100)).toBe(false);
    expect(canCancel(base, 200)).toBe(false);
    expect(canCancel({ ...base, totalRaised: 0n, softCap: 0n }, 100)).toBe(true);
    expect(canCancel({ ...base, totalRaised: 1n, softCap: 0n }, 100)).toBe(false);
    const s = { ...decodeSale(k(9), bytes(SALE))!, totalEntitled: 100n, totalClaimed: 40n, cancelled: false };
    expect(sweepable(s, 70n, 3n, 1_900_000_000)).toEqual({ tokens: 10n, quote: 3n });
    expect(sweepable(s, 60n, 0n, 1_900_000_000)).toEqual({ tokens: 0n, quote: 0n });
    const live = { ...s, finalized: false };
    expect(sweepable(live, 70n, 3n, 1_800_000_100)).toBeNull();
    const failed = { ...s, finalized: false, totalRaised: 10n, softCap: 50n, totalRefunded: 4n, depositReclaimed: false };
    expect(sweepable(failed, 70n, 9n, 1_900_000_000)).toEqual({ tokens: 0n, quote: 3n });
    expect(sweepable({ ...failed, depositReclaimed: true }, 5n, 6n, 1_900_000_000)).toEqual({ tokens: 5n, quote: 0n });
  });

  it("mirrors the program's math and validation", () => {
    expect(tokensFor(7_000_000_000n, 1000n, 3n)).toBe(2_333_333_333_333n);
    expect(vested(1000n, 2500, 100, 10, 100, 99)).toBe(0n);
    expect(vested(1000n, 2500, 100, 10, 100, 105)).toBe(250n);
    expect(vested(1000n, 2500, 100, 10, 100, 160)).toBe(250n + 375n);
    expect(vested(1000n, 2500, 100, 10, 100, 10_000)).toBe(1000n);
    expect(validateParams(params, 1_700_000_000)).toBeNull();
    expect(validateParams({ ...params, softCap: params.hardCap + 1n }, 1_700_000_000)).toBe("caps");
    expect(validateParams({ ...params, tgeBps: 5000, cliffSeconds: 0, vestingSeconds: 0 }, 1_700_000_000)).toBe("vesting");
    expect(validateParams({ ...params, endTs: params.startTs + 91 * 86_400 }, 1_700_000_000)).toBe("schedule");
    // Letters in a number field and an emptied date must not reach the chain as 0 (BUG-102).
    for (const k of ["tgeBps", "cliffSeconds", "vestingSeconds"] as const) expect(validateParams({ ...params, [k]: NaN }, 1_700_000_000)).toBe("vesting");
    for (const k of ["startTs", "endTs"] as const) expect(validateParams({ ...params, [k]: NaN }, 1_700_000_000)).toBe("schedule");
    expect(validateParams(params, params.startTs + 600)).toBeNull();
    expect(validateParams(params, params.startTs + 601)).toBe("schedule");
  });

  it("derives the sale phase from on-chain state", () => {
    const base = { cancelled: false, finalized: false, startTs: 100, endTs: 200, totalRaised: 0n, hardCap: 10n, softCap: 5n };
    expect(salePhase(base, 50)).toBe("upcoming");
    expect(salePhase(base, 150)).toBe("live");
    expect(salePhase({ ...base, totalRaised: 10n }, 150)).toBe("soldOut");
    expect(salePhase({ ...base, totalRaised: 6n }, 250)).toBe("succeeded");
    expect(salePhase({ ...base, totalRaised: 4n }, 250)).toBe("failed");
    expect(salePhase({ ...base, cancelled: true }, 150)).toBe("cancelled");
  });
});
