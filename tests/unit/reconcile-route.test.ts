/**
 * BUG-011 regression, route level: when the RPC call for a receipt fails, GET /api/admin/reconcile used to turn the
 * error into "no transaction" and report the receipt as missing, writing a false "discrepancy" to the security audit
 * log. Now it is reported as unverified and only real discrepancies are audit-logged. No database, no network.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const PAYER = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const TREASURY = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SYS = "11111111111111111111111111111111";
const m = vi.hoisted(() => ({ rpc: vi.fn(), audit: vi.fn<(entry: Record<string, unknown>) => Promise<void>>(async () => {}) }));
vi.mock("@/lib/server/session", () => ({ requirePermission: vi.fn(async () => ({ user: { id: "admin1" }, permissions: ["admin.reports.view"] })) }));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
vi.mock("@/lib/server/audit", () => ({ audit: m.audit }));
vi.mock("@/lib/server/rpc", () => ({ rpc: m.rpc }));
vi.mock("@/lib/server/db", () => ({
  db: { feeReceipt: { findMany: vi.fn(async () => [
    { id: "r1", number: 1, signature: "sigA", payerWallet: PAYER, treasury: TREASURY, lamports: 5000n, feeKey: "trading_bps" },
    { id: "r2", number: 2, signature: "sigB", payerWallet: PAYER, treasury: TREASURY, lamports: 5000n, feeKey: "trading_bps" },
  ]) } },
}));

const paid = (lamports: number) => ({
  meta: { err: null, fee: 5000, preBalances: [], postBalances: [] },
  transaction: { message: { accountKeys: [{ pubkey: PAYER, signer: true }], instructions: [{ programId: SYS, parsed: { type: "transfer", info: { source: PAYER, destination: TREASURY, lamports } } }] } },
});
const run = async () => {
  const { GET } = await import("@/app/api/admin/reconcile/route");
  const r = await GET(new NextRequest("http://localhost/api/admin/reconcile?network=devnet"), { params: Promise.resolve({}) } as never);
  return { status: r.status, body: ((await r.json()) as { data: { summary: { ok: boolean; discrepancy: boolean; counts: Record<string, number> }; results: { id: string; status: string }[] } }).data };
};

describe("GET /api/admin/reconcile with a failing RPC", () => {
  beforeEach(() => { m.rpc.mockReset(); m.audit.mockClear(); });

  it("reports the unread receipt as unverified and writes no discrepancy", async () => {
    m.rpc.mockImplementation(async (_n: string, _method: string, [sig]: [string]) => {
      if (sig === "sigA") return paid(5000);
      throw new Error("RPC getTransaction failed: 429");
    });
    const { status, body } = await run();
    expect(status).toBe(200);
    expect(body.results.map((x) => x.status)).toEqual(["match", "unverified"]);
    expect(body.summary).toMatchObject({ ok: false, discrepancy: false });
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("still audit-logs a receipt the chain does not have", async () => {
    m.rpc.mockImplementation(async (_n: string, _method: string, [sig]: [string]) => (sig === "sigA" ? paid(5000) : null));
    const { body } = await run();
    expect(body.results.map((x) => x.status)).toEqual(["match", "missing"]);
    expect(m.audit).toHaveBeenCalledTimes(1);
    expect(m.audit.mock.calls[0][0]).toMatchObject({ action: "finance.reconcile.discrepancy", meta: { ids: ["r2"] } });
  });
});
