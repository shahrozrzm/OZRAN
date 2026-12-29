/**
 * The operator's figures (CR-13), against the real Postgres schema: one ledger for every kind of fee, real and test SOL
 * never added up, payments found by receipt number, wallet or transaction, refunds taken off, dollars only where a price
 * was known, and the payments of a customer on the customer's page.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ id: "", permissions: [] as string[] }));
vi.mock("@/lib/server/session", async () => {
  const { Errors } = await import("@/lib/server/api-errors");
  return { requirePermission: vi.fn(async (p: string) => { if (!who.permissions.includes(p)) throw Errors.forbidden(); return { user: { id: who.id }, permissions: who.permissions }; }) };
});
vi.mock("@/lib/server/rpc", () => ({ rpc: vi.fn(async () => ({ value: 0 })) }));

const k = () => Keypair.generate().publicKey.toBase58();

describe.skipIf(!url)("the operator's figures", async () => {
  const { db } = await import("@/lib/server/db");
  const { receiptNo } = await import("@/lib/finance/receipt-no");
  const revenue = await import("@/app/api/admin/revenue/route");
  const reports = await import("@/app/api/admin/reports/route");
  const userPage = await import("@/app/api/admin/users/[id]/route");
  const transparency = await import("@/app/api/platform/transparency/route");

  const staff = await db.user.create({ data: {} }), customer = await db.user.create({ data: {} });
  const wallet = k(), feeWallet = k(), today = new Date();
  await db.wallet.create({ data: { userId: customer.id, address: wallet, verifiedAt: today } });
  const pay = (o: { network: "devnet" | "mainnet"; feeKey: string; lamports: bigint; usd?: string; userId?: string; payer?: string; paidAt?: Date }) => db.feeReceipt.create({ data: {
    network: o.network, feeKey: o.feeKey, lamports: o.lamports, userId: o.userId ?? null, payerWallet: o.payer ?? wallet, treasury: feeWallet,
    signature: `fig-${k()}`, paidAt: o.paidAt ?? today, description: `=${o.feeKey}`, solUsd: o.usd ? "200" : null, usdValue: o.usd ?? null,
  } });
  const token = await pay({ network: "mainnet", feeKey: "token_creation", lamports: 50_000_000n, usd: "10", userId: customer.id });
  const swap = await pay({ network: "mainnet", feeKey: "trading_bps", lamports: 3_000_001n }); // paid without signing in, no price known
  const test = await pay({ network: "devnet", feeKey: "token_creation", lamports: 70_000_000n, userId: customer.id });
  const other = await pay({ network: "mainnet", feeKey: "curve_trade_bps", lamports: 1_000_000n, usd: "0.2", payer: k(), paidAt: new Date("2025-03-05T10:00:00Z") });
  const all = [token, swap, test, other];
  await db.feeRefund.create({ data: { receiptId: token.id, signature: `back-${k()}`, fromWallet: feeWallet, toWallet: wallet, lamports: 20_000_000n, reason: "Paid twice", refundedAt: today, createdById: staff.id } });
  who.id = staff.id;
  who.permissions = ["admin.access", "admin.reports.view", "admin.users.view"];
  afterAll(async () => {
    await db.feeRefund.deleteMany({ where: { receiptId: { in: [token.id, other.id] } } });
    await db.feeReceipt.deleteMany({ where: { id: { in: all.map((r) => r.id) } } });
    await db.user.deleteMany({ where: { id: { in: [staff.id, customer.id] } } });
  });

  type Handler = (r: NextRequest, c: { params: Promise<never> }) => Promise<Response>;
  const get = async (handler: unknown, path: string, id = "") => (handler as Handler)(new NextRequest(`http://localhost${path}`), { params: Promise.resolve({ id } as never) });
  const data = async (handler: unknown, path: string, id = "") => { const res = await get(handler, path, id); expect(res.status, path).toBe(200); return (await res.json()).data; };
  const find = (q: string, network = "mainnet") => data(revenue.GET, `/api/admin/revenue?network=${network}&q=${encodeURIComponent(q)}`);
  const ids = (d: { items: { id: string }[] }) => d.items.map((i) => i.id).sort();

  it("finds a payment by its receipt number, whichever network is on screen", async () => {
    expect(ids(await find(receiptNo(token)))).toEqual([token.id]);
    const d = await find(receiptNo(test).toLowerCase(), "mainnet");
    expect(ids(d)).toEqual([test.id]);
    expect(d).toMatchObject({ network: "devnet", total: 1, totalLamports: "70000000" });
    // The real and the test series are different ones: the same digits are another payment, or none.
    expect(ids(await find(`TEST-${token.mainnetNumber}`))).not.toContain(token.id);
  });

  it("finds payments by wallet, by transaction and by the wallet that was paid, on one network at a time", async () => {
    expect(ids(await find(wallet))).toEqual([token.id, swap.id].sort());
    expect(ids(await find(wallet, "devnet"))).toEqual([test.id]);
    expect(ids(await find(swap.signature))).toEqual([swap.id]);
    expect(ids(await find(feeWallet))).toEqual([token.id, swap.id, other.id].sort());
    expect(await find(k())).toMatchObject({ items: [], total: 0, totalLamports: "0", usd: { value: null, missing: 0 }, refunds: { lamports: "0", count: 0 } });
  });

  it("adds up what was found: SOL, dollars at payment, payments without a price, refunds", async () => {
    const d = await find(wallet);
    expect(d).toMatchObject({ totalLamports: "53000001", usd: { value: "10.00", missing: 1 }, refunds: { lamports: "20000000", count: 1 } });
    expect(d.items.find((i: { id: string }) => i.id === token.id)).toMatchObject({ usdValue: "10", refunds: [{ lamports: "20000000", reason: "Paid twice" }] });
    expect(d).not.toHaveProperty("monthly");
  });

  // Test files run side by side on one database, so exact sums are asked for a month and a day that only this file uses.
  it("takes refunds off the net result, in the month in which they were paid back", async () => {
    const back = async (receiptId: string, lamports: bigint, refundedAt: string) => { await db.feeRefund.create({ data: { receiptId, signature: `back-${k()}`, fromWallet: feeWallet, toWallet: k(), lamports, reason: "Old payment", refundedAt: new Date(refundedAt) } }); };
    await back(other.id, 400_000n, "2025-03-20T10:00:00Z");
    await back(other.id, 100_000n, "2025-04-02T10:00:00Z");
    const march = await data(revenue.GET, "/api/admin/revenue?network=mainnet&from=2025-03-01T00:00:00Z&to=2025-03-31T23:59:59Z");
    expect(march).toMatchObject({ totalLamports: "1000000", refunds: { lamports: "400000", count: 1 }, usd: { value: "0.20", missing: 0 }, bySource: [{ feeKey: "curve_trade_bps", lamports: "1000000", count: 1 }] });
    expect(march.finance.netLamports).toBe("600000");
    const month = (m: string) => march.monthly.find((x: { month: string }) => x.month === m);
    expect(month("2025-03")).toEqual({ month: "2025-03", lamports: "1000000", count: 1, refunded: "400000", usd: "0.20" });
    expect(month("2025-04")).toEqual({ month: "2025-04", lamports: "0", count: 0, refunded: "100000", usd: null }); // money went out, none came in
    const april = await data(revenue.GET, "/api/admin/revenue?network=mainnet&from=2025-04-01T00:00:00Z&to=2025-04-30T23:59:59Z");
    expect(april).toMatchObject({ total: 0, totalLamports: "0", refunds: { lamports: "100000", count: 1 }, finance: { netLamports: "-100000" } });
  });

  it("the ledger file holds what bookkeeping needs, for exactly what was searched", async () => {
    const res = await get(revenue.GET, `/api/admin/revenue?format=csv&q=${wallet}`);
    const [head, ...rows] = (await res.text()).split("\r\n");
    expect(rows).toHaveLength(2);
    const cells = (line: string) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]);
    const row = Object.fromEntries(cells(head).map((h, i) => [h, cells(rows.find((r) => r.includes(token.signature))!)[i]]));
    expect(row).toMatchObject({ receipt_no: receiptNo(token), network: "mainnet", fee: "token_creation", amount_sol: "0.05", amount_lamports: "50000000", sol_price_usd_at_payment: "200", value_usd_at_payment: "10", refunded_sol: "0.02", payer_wallet: wallet, treasury: feeWallet, signature: token.signature });
    expect(row.refund_signatures).toMatch(/^back-/);
    expect(row.description).toBe("'=token_creation"); // no formula for a spreadsheet to run
  });

  it("the fees report counts every kind of fee, one network at a time", async () => {
    const day = new Date(today.getTime() - 200 * 86_400_000), paidAt = day;
    const rows = [
      await pay({ network: "mainnet", feeKey: "token_creation", lamports: 50_000_000n, paidAt }), await pay({ network: "mainnet", feeKey: "trading_bps", lamports: 5_000_000n, paidAt }),
      await pay({ network: "mainnet", feeKey: "curve_trade_bps", lamports: 7n, paidAt }), await pay({ network: "devnet", feeKey: "token_creation", lamports: 9_000_000_000n, paidAt }),
    ];
    try {
      const on = async (query: string) => ((await data(reports.GET, `/api/admin/reports?kind=fees&days=365${query}`)).series as { day: string; value: string }[]).find((d) => d.day === day.toISOString().slice(0, 10))?.value;
      expect(await on("")).toBe("55000007"); // Mainnet unless asked otherwise
      expect(await on("&network=devnet")).toBe("9000000000");
      const file = async (network: string) => (await get(reports.GET, `/api/admin/reports?kind=fees&days=365&format=csv&network=${network}`)).text();
      const real = await file("mainnet"), tested = await file("devnet");
      for (const r of rows.slice(0, 3)) expect(real).toContain(`"${receiptNo(r)}"`);
      expect(real).not.toContain("TEST-");
      expect(tested).toContain(`"${receiptNo(rows[3])}"`);
      expect(tested).not.toContain("OZR-");
    } finally { await db.feeReceipt.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } }); }
  });

  it("a customer's page shows that customer's payments, also those made without signing in", async () => {
    const d = await data(userPage.GET, `/api/admin/users/${customer.id}`, customer.id);
    expect((d.payments as { id: string }[]).map((p) => p.id).sort()).toEqual([token.id, swap.id, test.id].sort());
    expect(d.paid).toEqual(expect.arrayContaining([{ network: "mainnet", lamports: "53000001", count: 2 }, { network: "devnet", lamports: "70000000", count: 1 }]));
    expect((await data(userPage.GET, `/api/admin/users/${staff.id}`, staff.id)).payments).toEqual([]);
  });

  it("the public page names receipts by their own number and says what was paid back", async () => {
    const { fees } = await data(transparency.GET, "/api/platform/transparency");
    expect(fees.receipts.map((r: { receipt: string }) => r.receipt)).toEqual(expect.arrayContaining([receiptNo(token), receiptNo(swap)]));
    expect(BigInt(fees.refundedLamports)).toBeGreaterThanOrEqual(20_000_000n);
    expect(JSON.stringify(fees.receipts)).not.toContain(wallet);
  });

  it("is closed to staff without the permission", async () => {
    who.permissions = ["admin.access", "admin.users.view"];
    try {
      expect((await get(revenue.GET, `/api/admin/revenue?q=${wallet}`)).status).toBe(403);
      expect((await get(reports.GET, "/api/admin/reports?kind=fees")).status).toBe(403);
    } finally { who.permissions = ["admin.access", "admin.reports.view", "admin.users.view"]; }
  });
});
