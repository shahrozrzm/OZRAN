/**
 * Bonding-curve indexer and migration cranker against a real database. The chain is replaced by a fake RPC that
 * serves the program's own byte vectors (programs/ozran-launchpad/tests/vectors/curve.json, written by the Rust tests),
 * so decoding is the real thing. Checks:
 *  - failed transactions and events forged by another program change nothing;
 *  - real Traded events are recorded once (idempotent on signature + event index);
 *  - a user-reported migration counts only with a real CurveMigrated event of our program;
 *  - the cranker: waits without a key, backs off after a failure, and after the last automatic attempt marks the curve
 *    MANUAL_INTERVENTION and raises an ops alert.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const V = JSON.parse(readFileSync(join(__dirname, "../../programs/ozran-launchpad/tests/vectors/curve.json"), "utf8")) as {
  curveAccount: string; events: { traded: string; migrated: string };
};
const PROGRAM = vi.hoisted(() => ({ id: "" }));
const chain = vi.hoisted(() => ({
  accounts: new Map<string, string>(), // address -> base64 data
  txs: new Map<string, { err: unknown; logs: string[]; /** address -> SOL received */ got?: Record<string, number> }>(),
  simulateErr: "AccountNotFound" as unknown,
  calls: [] as string[],
}));
vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (_network: string, method: string, params: unknown[]) => {
    chain.calls.push(method);
    if (method === "getAccountInfo") {
      const data = chain.accounts.get(params[0] as string);
      return { value: data ? { data: [data, "base64"], owner: PROGRAM.id, lamports: 1 } : null };
    }
    if (method === "getTransaction") {
      const t = chain.txs.get(params[0] as string);
      const got = Object.entries(t?.got ?? {});
      return t ? { slot: 42, blockTime: 1, meta: { err: t.err, logMessages: t.logs, preBalances: [9, ...got.map(() => 50)], postBalances: [1, ...got.map(([, v]) => 50 + v)] }, transaction: { message: { accountKeys: ["payer", ...got.map(([a]) => a)] } } } : null;
    }
    if (method === "getLatestBlockhash") return { value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 1 } };
    if (method === "simulateTransaction") return { value: { err: chain.simulateErr, logs: ["Program log: test failure"] } };
    throw new Error(`unexpected rpc ${method}`);
  }),
}));
const alerts = vi.hoisted(() => ({ raised: [] as { fingerprint: string; severity: string }[] }));
vi.mock("@/lib/ops/alerts", () => ({ raiseAlert: vi.fn(async (a: { fingerprint: string; severity: string }) => { alerts.raised.push(a); return { id: "x", notified: false }; }) }));

describe.skipIf(!url)("curve indexer and migration cranker (real database)", async () => {
  const { db } = await import("@/lib/server/db");
  const { LAUNCHPAD_PROGRAM_ID } = await import("@/lib/launchpad/program");
  PROGRAM.id = LAUNCHPAD_PROGRAM_ID;
  const { decodeEvent } = await import("@/lib/launchpad/curve");
  const { ingestSignature } = await import("@/lib/server/curves");
  const { recordUserMigration, runMigrations } = await import("@/lib/server/curve-migrator");
  const { MAX_AUTO_MIGRATION_ATTEMPTS } = await import("@/lib/launchpad/curve-phase");

  const hex = (h: string) => Buffer.from(h, "hex");
  const traded = decodeEvent(hex(V.events.traded));
  const migrated = decodeEvent(hex(V.events.migrated));
  if (traded?.kind !== "Traded" || migrated?.kind !== "CurveMigrated") throw new Error("vectors changed");
  const curveAddr = traded.curve;
  // The vector account is a migrated curve; byte 311 is its status (0 trading, 1 graduated, 2 migrated).
  const STATUS_OFFSET = 311;
  const account = (status: number) => { const d = hex(V.curveAccount); d[STATUS_OFFSET] = status; return d.toString("base64"); };
  const ours = (b64: string) => [`Program ${LAUNCHPAD_PROGRAM_ID} invoke [1]`, `Program data: ${b64}`, `Program ${LAUNCHPAD_PROGRAM_ID} success`];
  const evil = "Evi1111111111111111111111111111111111111111";
  const tradedB64 = hex(V.events.traded).toString("base64");
  const migratedB64 = hex(V.events.migrated).toString("base64");
  const tag = `${Date.now()}`;
  const allowlist = process.env.FEE_TREASURY_ALLOWLIST;
  const sig = (n: string) => `test-${tag}-${n}`;

  const cleanup = async () => { await db.bondingCurve.deleteMany({ where: { address: curveAddr, network: "devnet" } }); };
  await cleanup();
  afterAll(async () => { await cleanup(); delete process.env.CURVE_CRANK_KEY; });
  const row = () => db.bondingCurve.findUnique({ where: { address_network: { address: curveAddr, network: "devnet" } } });

  it("decodes the vector account with the status byte we patch", async () => {
    const { decodeCurve } = await import("@/lib/launchpad/curve");
    const { PublicKey } = await import("@solana/web3.js");
    expect(decodeCurve(new PublicKey(curveAddr), Buffer.from(account(1), "base64"))!.status).toBe("graduated");
    expect(decodeCurve(new PublicKey(curveAddr), Buffer.from(account(2), "base64"))!.status).toBe("migrated");
  });

  it("ignores failed transactions and events written by another program", async () => {
    chain.accounts.set(curveAddr, account(0));
    chain.txs.set(sig("failed"), { err: { InstructionError: [0, "Custom"] }, logs: ours(tradedB64) });
    chain.txs.set(sig("forged"), { err: null, logs: [`Program ${evil} invoke [1]`, `Program data: ${tradedB64}`, `Program ${evil} success`] });
    expect(await ingestSignature("devnet", sig("failed"))).toEqual([]);
    expect(await ingestSignature("devnet", sig("forged"))).toEqual([]);
    expect(await ingestSignature("devnet", sig("unknown"))).toEqual([]);
    expect(await row()).toBeNull();
  });

  it("the first visitors of a new curve may come together (BUG-033)", async () => {
    const { refreshCurve } = await import("@/lib/server/curves");
    const rows = await Promise.all(Array.from({ length: 6 }, () => refreshCurve("devnet", curveAddr)));
    expect(new Set(rows.map((r) => r?.id)).size).toBe(1);
    await cleanup();
  });

  it("records a real trade once, creating the curve row from the chain", async () => {
    chain.txs.set(sig("trade"), { err: null, logs: ours(tradedB64) });
    await ingestSignature("devnet", sig("trade"));
    await ingestSignature("devnet", sig("trade"));
    const r = await row();
    expect(r).not.toBeNull();
    const trades = await db.curveTrade.findMany({ where: { curveId: r!.id } });
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({ signature: sig("trade"), isBuy: traded.isBuy, trader: traded.trader });
    expect(String(trades[0].solAmount)).toBe(traded.solAmount.toString());
  });

  it("gives OZRAN's fee a receipt for what reached the fee wallet, not for what the event says (CR-18)", async () => {
    const { platformTreasury: treasury, mint } = (await row())!;
    expect(traded.platformFee).toBeGreaterThan(0n);
    // The program leaves the fee in the launch when the wallet cannot take it: nothing was paid, so there is no receipt.
    expect(await db.feeReceipt.count({ where: { signature: sig("trade") } })).toBe(0);
    chain.txs.set(sig("paid"), { err: null, logs: ours(tradedB64), got: { [treasury]: 1_234 } });
    try {
      await ingestSignature("devnet", sig("paid"));
      await ingestSignature("devnet", sig("paid"));
      expect(await db.feeReceipt.findMany({ where: { signature: sig("paid") } })).toMatchObject([{ feeKey: "curve_trade_bps", network: "devnet", payerWallet: traded.trader, treasury, lamports: 1_234n, mint }]);
      // A launch whose creator named another wallet pays that wallet, not OZRAN.
      process.env.FEE_TREASURY_ALLOWLIST = Keypair.generate().publicKey.toBase58();
      chain.txs.set(sig("elsewhere"), { err: null, logs: ours(tradedB64), got: { [treasury]: 1_234 } });
      await ingestSignature("devnet", sig("elsewhere"));
      expect(await db.feeReceipt.count({ where: { signature: sig("elsewhere") } })).toBe(0);
    } finally {
      if (allowlist === undefined) delete process.env.FEE_TREASURY_ALLOWLIST; else process.env.FEE_TREASURY_ALLOWLIST = allowlist;
      await db.feeReceipt.deleteMany({ where: { signature: { startsWith: `test-${tag}-` } } });
    }
  });

  it("a reported migration counts only with a real CurveMigrated event", async () => {
    expect(await recordUserMigration("devnet", curveAddr, sig("trade"), "user")).toBe(false);
    chain.txs.set(sig("forged-migrate"), { err: null, logs: [`Program ${evil} invoke [1]`, `Program data: ${migratedB64}`, `Program ${evil} success`] });
    expect(await recordUserMigration("devnet", curveAddr, sig("forged-migrate"), "user")).toBe(false);
    const r = await row();
    expect(await db.curveMigration.count({ where: { curveId: r!.id } })).toBe(0);

    if (migrated.curve !== curveAddr) chain.accounts.set(migrated.curve, account(2));
    chain.accounts.set(curveAddr, account(2));
    chain.txs.set(sig("migrate"), { err: null, logs: ours(migratedB64) });
    expect(await recordUserMigration("devnet", migrated.curve, sig("migrate"), "user")).toBe(true);
    expect(await recordUserMigration("devnet", migrated.curve, sig("migrate"), "user")).toBe(true); // idempotent
    const m = await db.bondingCurve.findUnique({ where: { address_network: { address: migrated.curve, network: "devnet" } }, include: { migrations: true } });
    expect(m!.phase).toBe("MIGRATED");
    expect(m!.migrations).toHaveLength(1);
    expect(m!.migrations[0]).toMatchObject({ status: "succeeded", trigger: "user", signature: sig("migrate") });
    if (migrated.curve !== curveAddr) await db.bondingCurve.deleteMany({ where: { address: migrated.curve, network: "devnet" } });
  });

  it("cranker: waits without a key, backs off after a failure, then asks for a person", async () => {
    const r0 = (await row())!;
    await db.curveMigration.deleteMany({ where: { curveId: r0.id } });
    await db.bondingCurve.update({ where: { id: r0.id }, data: { phase: "THRESHOLD_REACHED", migrationAttempts: 0, nextMigrationAt: null, graduatedAt: new Date(0) } });
    chain.accounts.set(curveAddr, account(1));
    const mine = (runs: { curve: string }[]) => runs.find((x) => x.curve === curveAddr);

    delete process.env.CURVE_CRANK_KEY;
    expect(mine(await runMigrations("devnet"))).toMatchObject({ result: "waiting" });
    expect((await row())!.phase).toBe("MIGRATION_PENDING");

    process.env.CURVE_CRANK_KEY = JSON.stringify(Array.from(Keypair.generate().secretKey));
    const now = new Date();
    expect(mine(await runMigrations("devnet", now))).toMatchObject({ result: "failed" });
    let r = (await row())!;
    expect(r.phase).toBe("MIGRATION_FAILED");
    expect(r.migrationAttempts).toBe(1);
    expect(r.lastMigrationError).toContain("simulation failed");
    expect(r.nextMigrationAt!.getTime()).toBeGreaterThan(now.getTime());
    expect(chain.calls).not.toContain("sendTransaction"); // a failing simulation is never sent

    expect(mine(await runMigrations("devnet", now))).toMatchObject({ result: "skipped", detail: "backing off" });
    expect((await row())!.migrationAttempts).toBe(1);

    await db.bondingCurve.update({ where: { id: r.id }, data: { migrationAttempts: MAX_AUTO_MIGRATION_ATTEMPTS - 1, nextMigrationAt: null } });
    expect(mine(await runMigrations("devnet"))).toMatchObject({ result: "failed" });
    r = (await row())!;
    expect(r.phase).toBe("MANUAL_INTERVENTION");
    expect(alerts.raised).toContainEqual(expect.objectContaining({ fingerprint: `curve-migration:devnet:${curveAddr}`, severity: "critical" }));
    expect(mine(await runMigrations("devnet"))).toBeUndefined(); // no longer picked up automatically

    const history = await db.curveMigration.findMany({ where: { curveId: r.id }, orderBy: { attempt: "asc" } });
    expect(history.map((h) => [h.attempt, h.status, h.trigger])).toEqual([[1, "failed", "cron"], [MAX_AUTO_MIGRATION_ATTEMPTS, "failed", "cron"]]);
  });
});
