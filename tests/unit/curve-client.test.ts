import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair, PublicKey } from "@solana/web3.js";
import { NATIVE_MINT, getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  CURVE_SIZE, CurveMathError, MIGRATE_COMPUTE_UNITS, PLATFORM_TREASURY, buildBuy, buildCreateCurve, buildMigrate, canonicalPool, curveErrorFrom, curvePda, curveSolVaultPda, decodeCurve,
  decodeEvent, decodeTokenLock, deriveCurve, encodeCreateCurveArgs, encodeCreateLockArgs, graduationProgressBps, parseEventsFromLogs, quoteBuy, quoteSell,
  migrationPoolSigner, requiredMigrationTokens, tokensForSol, validateCurveArgs, lockDays, validateLockArgs, vestedAt, withSlippage, type CreateCurveArgs, type Reserves,
} from "@/lib/launchpad/curve";
import { LAUNCHPAD_PROGRAM_ID } from "@/lib/launchpad/program";
import { CPMM, cpmmLpMint, cpmmObservation } from "@/lib/solana/cpmm";

// Written by programs/ozran-launchpad/tests/vectors.rs (WRITE_VECTORS=1); that test fails if the file goes stale.
type Q = { op: "buy" | "sell"; r: string[]; amount: string; pf: number; cf: number; room?: string; out?: (string | boolean)[]; after?: string[]; err?: string };
const V = JSON.parse(readFileSync(join(__dirname, "../../programs/ozran-launchpad/tests/vectors/curve.json"), "utf8")) as {
  quotes: Q[]; required: string[][]; createCurveData: string; buyData: string; sellData: string; createLockData: string;
  curveAccount: string; lockAccount: string; events: { traded: string; migrated: string; lockCreated: string };
};
const R = (a: string[]): Reserves => ({ vs: BigInt(a[0]), vt: BigInt(a[1]), realSol: BigInt(a[2]), realToken: BigInt(a[3]) });
const S = (r: Reserves) => [r.vs, r.vt, r.realSol, r.realToken].map(String);
const bytes = (h: string) => Uint8Array.from(Buffer.from(h, "hex"));
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const key = (n: number) => new PublicKey(new Uint8Array(32).fill(n));
const ERR: Record<string, string> = { ZeroAmount: "zeroAmount", SoldOut: "soldOut", Insufficient: "insufficient", Overflow: "overflow" };

describe("curve math matches the program (Rust vectors)", () => {
  it("every buy and sell quote is identical", () => {
    expect(V.quotes.length).toBeGreaterThan(40);
    for (const q of V.quotes) {
      const r = R(q.r);
      if (q.err) {
        expect(() => quoteBuy(r, BigInt(q.amount), q.pf, q.cf, BigInt(q.room!))).toThrow(ERR[q.err]);
        continue;
      }
      if (q.op === "buy") {
        const b = quoteBuy(r, BigInt(q.amount), q.pf, q.cf, BigInt(q.room!));
        expect([b.solIn, b.tokensOut, b.platformFee, b.creatorFee, b.totalCost].map(String).concat()).toEqual(q.out!.slice(0, 5));
        expect(b.capped).toBe(q.out![5]);
        expect(S(b.after)).toEqual(q.after);
      } else {
        const s = quoteSell(r, BigInt(q.amount), q.pf, q.cf);
        expect([s.solOutGross, s.platformFee, s.creatorFee, s.solOutNet].map(String)).toEqual(q.out);
        expect(S(s.after)).toEqual(q.after);
      }
    }
    // The vectors end with a buy cut at the threshold.
    expect(V.quotes.some((q) => q.out?.[5] === true)).toBe(true);
  });

  it("required migration tokens are identical", () => {
    for (const [a, b, g, r, want] of V.required) {
      if (/^\d+$/.test(want)) expect(String(requiredMigrationTokens(BigInt(a), BigInt(b), BigInt(g), BigInt(r)))).toBe(want);
      else expect(() => requiredMigrationTokens(BigInt(a), BigInt(b), BigInt(g), BigInt(r))).toThrow(CurveMathError);
    }
  });
});

const ARGS: CreateCurveArgs = {
  virtualSol: 30_000_000_000n, virtualToken: 1_073_000_000_000_000n, curveSupply: 100_000_000_000_000n, migrationTokens: 9_000_000_000_000n,
  graduationSol: 2_000_000_000n, migrationReserve: 250_000_000n, platformFeeBps: 100, creatorFeeBps: 50, maxBuySol: 1_000_000_000n,
  maxSellTokens: 0n, maxWalletTokens: 30_000_000_000_000n, startTs: 1_800_000_000, protectionSeconds: 600, protectionMaxBuySol: 300_000_000n,
  protectionNoSell: true, protectionOneBuyPerSlot: false, lpMode: "lock", lpLockSeconds: 86_400,
};

describe("instruction data and layouts match the program", () => {
  it("create_curve, buy, sell and create_lock data", () => {
    const creator = Keypair.generate().publicKey, mint = Keypair.generate().publicKey;
    const { ixs, curve } = buildCreateCurve({ creator, mint, network: "devnet", ammConfig: key(5), args: ARGS });
    expect(hex(ixs[0].data)).toBe(V.createCurveData);
    expect(curve.equals(curvePda(mint))).toBe(true);
    expect(ixs[0].keys).toHaveLength(11);
    expect(ixs[0].keys[6].pubkey.equals(PLATFORM_TREASURY)).toBe(true);
    expect(readFileSync("programs/ozran-launchpad/src/curve.rs", "utf8")).toContain(`PLATFORM_TREASURY: Pubkey = pubkey!("${PLATFORM_TREASURY.toBase58()}")`);
    expect(ixs[0].keys[7].pubkey.equals(CPMM.devnet.programId)).toBe(true);
    const c = { address: curve, mint, platformTreasury: key(3), creator };
    expect(hex(buildBuy({ trader: creator, curve: c, maxSol: 123_456_789n, minTokensOut: 987_654_321n })[0].data)).toBe(V.buyData);
    expect(V.sellData.startsWith(hex(Uint8Array.from([238, 3, 173, 253, 176, 216, 165, 15])))).toBe(true);
    const lockBody = encodeCreateLockArgs({ lockId: 7n, category: "team", beneficiary: key(9), total: 1000n, startTs: 0, cliffTs: 0, endTs: 0, tranches: [{ ts: 10, amount: 300n }, { ts: 20, amount: 700n }] });
    expect(V.createLockData).toBe(hex(Uint8Array.from([171, 216, 92, 167, 165, 8, 153, 90])) + hex(lockBody));
    expect(hex(encodeCreateCurveArgs(ARGS))).toBe(V.createCurveData.slice(16));
  });

  it("decodes Curve and TokenLock accounts", () => {
    const d = bytes(V.curveAccount);
    expect(d.length).toBe(CURVE_SIZE);
    const c = decodeCurve(key(0), d)!;
    expect(c.creator.equals(key(1)) && c.ammConfig.equals(key(5)) && c.pool.equals(key(6)) && c.lpMint.equals(key(7))).toBe(true);
    expect([c.virtualSol, c.vt, c.realToken, c.migrationReserve, c.maxWalletTokens, c.protectionMaxBuySol, c.burnedTokens, c.sells].map(String)).toEqual(["11", "14", "16", "20", "25", "28", "37", "39"]);
    expect([c.platformFeeBps, c.creatorFeeBps, c.startTs, c.protectionEndTs, c.lpLockSeconds, c.migratedTs, c.lpUnlockTs]).toEqual([21, 22, -26, 27, 29, 32, 34]);
    expect([c.protectionNoSell, c.protectionOneBuyPerSlot, c.lpMode, c.status, c.lpWithdrawn]).toEqual([true, false, "lock", "migrated", true]);
    expect(c.volumeSol).toBe((1n << 64n) - 1n);
    expect(decodeCurve(key(0), d.slice(0, 100))).toBeNull();

    const l = decodeTokenLock(key(0), bytes(V.lockAccount))!;
    expect(l.category).toBe("investor");
    expect(l.tranches).toEqual([{ ts: 100, amount: 400n }, { ts: 200, amount: 600n }]);
    expect([l.total, l.claimed, l.lockId].map(String)).toEqual(["1000", "100", "4"]);
    expect(vestedAt(l, 150)).toBe(400n);
  });

  it("decodes events and only trusts lines written by our program", () => {
    const t = decodeEvent(bytes(V.events.traded));
    expect(t).toMatchObject({ kind: "Traded", isBuy: true, solAmount: 3n, tokenAmount: 4n, realToken: 10n, ts: 11 });
    expect(decodeEvent(bytes(V.events.migrated))).toMatchObject({ kind: "CurveMigrated", lpBurned: true, poolSol: 5n, reserveReturned: 8n, ts: 9 });
    expect(decodeEvent(bytes(V.events.lockCreated))).toMatchObject({ kind: "LockCreated", category: "liquidity", total: 5n, trancheCount: 0 });
    const b64 = Buffer.from(bytes(V.events.traded)).toString("base64");
    const other = "Evil111111111111111111111111111111111111111";
    const logs = [
      `Program ${LAUNCHPAD_PROGRAM_ID} invoke [1]`, `Program ${other} invoke [2]`, `Program data: ${b64}`, `Program ${other} success`,
      `Program data: ${b64}`, `Program ${LAUNCHPAD_PROGRAM_ID} success`, `Program data: ${b64}`,
    ];
    expect(parseEventsFromLogs(logs)).toHaveLength(1);
  });
});

describe("validation mirrors validate_curve_args", () => {
  const now = 1_800_000_000;
  it("accepts the test curve and rejects each broken field", () => {
    expect(validateCurveArgs(ARGS, now)).toBe("migrationTokensTooFew");
    const ok = { ...ARGS, migrationTokens: requiredMigrationTokens(ARGS.virtualSol, ARGS.virtualToken, ARGS.graduationSol, ARGS.migrationReserve) };
    expect(validateCurveArgs(ok, now)).toBeNull();
    expect(validateCurveArgs({ ...ok, platformFeeBps: 101 }, now)).toBe("feeTooHigh");
    expect(validateCurveArgs({ ...ok, migrationTokens: ok.migrationTokens - 1n }, now)).toBe("migrationTokensTooFew");
    expect(validateCurveArgs({ ...ok, migrationReserve: 199_999_999n }, now)).toBe("reserveTooSmall");
    expect(validateCurveArgs({ ...ok, graduationSol: 349_999_999n }, now)).toBe("graduationTooSmall");
    expect(validateCurveArgs({ ...ok, graduationSol: 400_000_000_000n, migrationTokens: 10n ** 17n }, now)).toBe("thresholdBeyondSupply");
    expect(validateCurveArgs({ ...ok, virtualToken: ARGS.curveSupply }, now)).toBe("supplyAboveVirtual");
    expect(validateCurveArgs({ ...ok, startTs: now - 601 }, now)).toBe("startWindow");
    expect(validateCurveArgs({ ...ok, protectionSeconds: 86_401 }, now)).toBe("protectionTooLong");
    expect(validateCurveArgs({ ...ok, lpLockSeconds: 86_399 }, now)).toBe("lpLockRange");
    expect(validateCurveArgs({ ...ok, lpMode: "burn", lpLockSeconds: 0 }, now)).toBeNull();
  });

  it("deriveCurve produces valid parameters that sell the chosen share at the threshold", () => {
    const supply = 800_000_000n * 10n ** 6n;
    for (const [vs, g, s] of [[30n, 85n, 8_000], [5n, 2n, 9_000], [10n, 12n, 6_000]] as const) {
      const d = deriveCurve({ curveSupply: supply, virtualSol: vs * 10n ** 9n, graduationSol: g * 10n ** 9n, migrationReserve: 250_000_000n, sellThroughBps: s });
      const a = { ...ARGS, curveSupply: supply, virtualSol: vs * 10n ** 9n, virtualToken: d.virtualToken, graduationSol: g * 10n ** 9n, migrationTokens: d.migrationTokens };
      expect(validateCurveArgs(a, now)).toBeNull();
      const sold = tokensForSol(a.virtualSol, a.virtualToken, a.graduationSol);
      expect(Number(sold) / Number((supply * BigInt(s)) / 10_000n)).toBeCloseTo(1, 6);
    }
    // Too little virtual SOL for the share: the virtual token reserve would not exceed the supply, and validation says so.
    const bad = deriveCurve({ curveSupply: supply, virtualSol: 10n ** 10n, graduationSol: 4n * 10n ** 10n, migrationReserve: 250_000_000n, sellThroughBps: 6_000 });
    expect(validateCurveArgs({ ...ARGS, curveSupply: supply, virtualSol: 10n ** 10n, virtualToken: bad.virtualToken, graduationSol: 4n * 10n ** 10n, migrationTokens: bad.migrationTokens }, now)).toBe("supplyAboveVirtual");
  });

  it("lock validation", () => {
    const base = { lockId: 1n, category: "team" as const, beneficiary: key(2), total: 10n, startTs: now, cliffTs: now + 10, endTs: now + 100, tranches: [] };
    expect(validateLockArgs(base, now)).toBeNull();
    expect(validateLockArgs({ ...base, cliffTs: now + 200 }, now)).toBe("schedule");
    expect(validateLockArgs({ ...base, endTs: now + 11 * 365 * 86_400 }, now)).toBe("tooLong");
    expect(validateLockArgs({ ...base, beneficiary: PublicKey.default }, now)).toBe("beneficiary");
    expect(validateLockArgs({ ...base, tranches: [{ ts: now + 5, amount: 4n }, { ts: now + 5, amount: 6n }] }, now)).toBe("tranches");
    expect(validateLockArgs({ ...base, tranches: [{ ts: now + 5, amount: 4n }, { ts: now + 6, amount: 5n }] }, now)).toBe("tranches");
    expect(validateLockArgs({ ...base, tranches: [{ ts: now + 5, amount: 4n }, { ts: now + 6, amount: 6n }] }, now)).toBeNull();
    expect(vestedAt({ total: 1000n, startTs: 0, cliffTs: 100, endTs: 1000, tranches: [] }, 99)).toBe(0n);
    expect(vestedAt({ total: 1000n, startTs: 0, cliffTs: 100, endTs: 1000, tranches: [] }, 500)).toBe(500n);
  });

  it("an empty number of days is asked for, not taken as today (BUG-072)", () => {
    const at = (v: string) => now + Math.round(lockDays(v) * 86_400);
    const base = { lockId: 1n, category: "team" as const, beneficiary: key(2), total: 10n, startTs: now, cliffTs: at("0"), endTs: at("30"), tranches: [] };
    expect(validateLockArgs(base, now)).toBeNull();
    expect(validateLockArgs({ ...base, cliffTs: at("") }, now)).toBe("schedule");
    expect(validateLockArgs({ ...base, endTs: at(" ") }, now)).toBe("schedule");
    expect(validateLockArgs({ ...base, tranches: [{ ts: at(""), amount: 4n }, { ts: at("5"), amount: 6n }] }, now)).toBe("tranches");
  });
});

describe("helpers", () => {
  it("migrate asks for extra compute and derives the CPMM pool from the curve", () => {
    const mint = Keypair.generate().publicKey;
    const c = { address: curvePda(mint), mint, cpmmProgram: CPMM.devnet.programId, ammConfig: key(5), creator: key(1) };
    const ixs = buildMigrate({ payer: key(8), curve: c });
    expect(ixs).toHaveLength(2);
    expect(ixs[0].data.readUInt32LE(1)).toBe(MIGRATE_COMPUTE_UNITS);
    expect(ixs[1].keys).toHaveLength(23);
    expect(ixs[1].keys[3].pubkey.equals(NATIVE_MINT)).toBe(true);
    expect(ixs[1].keys[4].pubkey.equals(curveSolVaultPda(c.address))).toBe(true);
    expect(ixs[1].keys[13].pubkey.equals(canonicalPool(c))).toBe(true);
    expect(ixs[1].keys[13].isSigner).toBe(false);
  });
  it("migrate uses a fresh, signing pool address when the canonical one is taken", () => {
    const mint = Keypair.generate().publicKey;
    const c = { address: curvePda(mint), mint, cpmmProgram: CPMM.devnet.programId, ammConfig: key(5), creator: key(1) };
    expect(migrationPoolSigner(false)).toBeNull();
    const fresh = migrationPoolSigner(true)!;
    const [, ix] = buildMigrate({ payer: key(8), curve: c, pool: fresh.publicKey });
    const pool = ix.keys[13];
    expect(pool.pubkey.equals(fresh.publicKey) && pool.isSigner && pool.isWritable).toBe(true);
    // LP mint, vaults and observation all follow the pool actually used.
    expect(ix.keys[14].pubkey.equals(cpmmLpMint(fresh.publicKey, "devnet"))).toBe(true);
    expect(ix.keys[8].pubkey.equals(getAssociatedTokenAddressSync(cpmmLpMint(fresh.publicKey, "devnet"), curveSolVaultPda(c.address), true))).toBe(true);
    expect(ix.keys[18].pubkey.equals(cpmmObservation(fresh.publicKey, "devnet"))).toBe(true);
    // Passing the canonical address itself asks for no extra signature.
    expect(buildMigrate({ payer: key(8), curve: c, pool: canonicalPool(c) })[1].keys[13].isSigner).toBe(false);
  });
  it("progress, slippage and program errors", () => {
    expect(graduationProgressBps(1n, 4n)).toBe(2_500);
    expect(graduationProgressBps(9n, 4n)).toBe(10_000);
    expect(withSlippage(10_000n, 100)).toBe(9_900n);
    expect(curveErrorFrom('SIMULATION_FAILED: {"InstructionError":[0,{"Custom":7006}]}')).toBe("Slippage");
    expect(curveErrorFrom("custom program error: 0x1b64")).toBe("SellLocked");
    expect(curveErrorFrom('{"Custom":6000}')).toBeNull();
  });
});
