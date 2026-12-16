/**
 * BUG-002: the request-scoped Prisma adapter. One PrismaClient per Worker instance; each request's queries go over
 * that request's own connection, opened once on its first query.
 */
import { describe, expect, it, vi } from "vitest";
import { requestScopedAdapterFactory, type ScopedAdapter } from "@/lib/server/db-adapter";

function fakeConnection(name: string): ScopedAdapter {
  return {
    provider: "postgres",
    adapterName: "@prisma/adapter-pg",
    queryRaw: vi.fn(async () => ({ conn: name })),
    executeRaw: vi.fn(async () => 1),
    executeScript: vi.fn(async () => {}),
    startTransaction: vi.fn(async () => ({ conn: name, tx: true })),
    dispose: vi.fn(async () => {}),
  };
}
const q = { sql: "select 1", args: [], argTypes: [] };

describe("requestScopedAdapterFactory", () => {
  it("opens one connection per request and reuses it for that request's queries and transactions", async () => {
    let scope: object = { id: "req-a" };
    const opened: string[] = [];
    const open = vi.fn(async () => { const n = `c${opened.length}`; opened.push(n); return fakeConnection(n); });
    const factory = requestScopedAdapterFactory({ provider: "postgres", adapterName: "@prisma/adapter-pg", scope: () => scope, open });
    const adapter = await factory.connect();

    expect(open).not.toHaveBeenCalled(); // nothing is opened until a query runs
    await Promise.all([adapter.queryRaw(q), adapter.queryRaw(q), adapter.executeRaw(q)]);
    expect(await adapter.startTransaction()).toEqual({ conn: "c0", tx: true });
    expect(open).toHaveBeenCalledTimes(1);

    scope = { id: "req-b" };
    expect(await adapter.queryRaw(q)).toEqual({ conn: "c1" });
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("keeps the same adapter (and so the same client) across requests", async () => {
    const factory = requestScopedAdapterFactory({ provider: "postgres", adapterName: "x", scope: () => ({}), open: async () => fakeConnection("c") });
    expect(await factory.connect()).toBe(await factory.connect());
  });

  it("tries again after a failed connect instead of caching the failure", async () => {
    const scope = {};
    const open = vi.fn().mockRejectedValueOnce(new Error("connect failed")).mockResolvedValue(fakeConnection("ok"));
    const adapter = await requestScopedAdapterFactory({ provider: "postgres", adapterName: "x", scope: () => scope, open }).connect();
    await expect(adapter.queryRaw(q)).rejects.toThrow("connect failed");
    expect(await adapter.queryRaw(q)).toEqual({ conn: "ok" });
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("does not close request connections when the shared client is disposed", async () => {
    const conn = fakeConnection("c");
    const adapter = await requestScopedAdapterFactory({ provider: "postgres", adapterName: "x", scope: () => ({}), open: async () => conn }).connect();
    await adapter.queryRaw(q);
    await adapter.dispose();
    expect(conn.dispose).not.toHaveBeenCalled();
  });
});
