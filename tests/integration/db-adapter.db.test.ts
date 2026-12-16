/**
 * BUG-002 against a real database: one shared PrismaClient over the request-scoped adapter runs queries, relation
 * reads and interactive transactions, each request on its own connection, and rolls back a failed transaction.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { requestScopedAdapterFactory } from "@/lib/server/db-adapter";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;

describe.skipIf(!url)("request-scoped adapter (real database)", () => {
  let scope: object = {};
  const opened: Array<{ dispose(): Promise<void> }> = [];
  const factory = requestScopedAdapterFactory({
    provider: "postgres",
    adapterName: "@prisma/adapter-pg",
    scope: () => scope,
    open: async () => { const a = await new PrismaPg({ connectionString: url! }).connect(); opened.push(a); return a; },
  });
  const client = new PrismaClient({ adapter: factory as unknown as PrismaPg });
  afterAll(async () => { await client.$disconnect(); await Promise.all(opened.map((a) => a.dispose())); });

  it("serves several requests from one client, one connection each", async () => {
    const pids: number[] = [];
    for (let i = 0; i < 3; i++) {
      scope = { request: i };
      const [{ pid }] = await client.$queryRaw<Array<{ pid: number }>>`select pg_backend_pid() as pid`;
      const [{ pid: again }] = await client.$queryRaw<Array<{ pid: number }>>`select pg_backend_pid() as pid`;
      expect(again).toBe(pid); // same request, same connection
      pids.push(pid);
      expect(typeof (await client.user.count())).toBe("number");
    }
    expect(opened).toHaveLength(3);
  });

  it("commits and rolls back interactive transactions on the request's connection", async () => {
    scope = { request: "tx" };
    const tag = `qa-db-adapter-${Date.now()}`;
    await client.$transaction(async (tx) => { await tx.$executeRaw`create temp table if not exists qa_adapter (tag text)`; await tx.$executeRaw`insert into qa_adapter values (${tag})`; });
    await expect(client.$transaction(async (tx) => { await tx.$executeRaw`insert into qa_adapter values (${tag + "-x"})`; throw new Error("boom"); })).rejects.toThrow("boom");
    const rows = await client.$queryRaw<Array<{ tag: string }>>`select tag from qa_adapter order by tag`;
    expect(rows.map((r) => r.tag)).toEqual([tag]);
  });
});
