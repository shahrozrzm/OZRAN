/**
 * BUG-036: two requests that read at the same moment. The shared PrismaClient must run each request's queries over that
 * request's own connection. When it merged them, the second request had nothing of its own to wait for, and Cloudflare
 * stopped it with a 500.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { requestScopedAdapterFactory, type ScopedAdapter } from "@/lib/server/db-adapter";
import { scopeQueues } from "@/lib/server/request-loader";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;

type Request = { name: string };
const request = new AsyncLocalStorage<Request>();
const scope = () => request.getStore()!;
// Awaited inside: a Prisma query starts when it is awaited, not when it is written.
const as = <T>(name: string, fn: () => Promise<T>) => request.run({ name }, async () => await fn());

describe.skipIf(!url)("simultaneous requests on one shared client (real database)", () => {
  const opened: ScopedAdapter[] = [];
  /** Which request's connection ran how many reads and transactions. */
  let ran: Record<string, { reads: number; transactions: number }> = {};
  const factory = requestScopedAdapterFactory({
    provider: "postgres",
    adapterName: "@prisma/adapter-pg",
    scope,
    open: async () => {
      const mine = (ran[scope().name] ??= { reads: 0, transactions: 0 });
      const c = (await new PrismaPg({ connectionString: url! }).connect()) as unknown as ScopedAdapter;
      opened.push(c);
      const queryRaw = c.queryRaw.bind(c), startTransaction = c.startTransaction.bind(c);
      c.queryRaw = (q) => { mine.reads++; return queryRaw(q); };
      c.startTransaction = (l) => { mine.transactions++; return startTransaction(l); };
      return c;
    },
  });
  const client = new PrismaClient({ adapter: factory as unknown as PrismaPg });
  const installed = scopeQueues(client, scope);
  beforeEach(() => { ran = {}; });
  afterAll(async () => { await client.$disconnect(); await Promise.all(opened.map((a) => a.dispose())); });

  it("finds the queue inside this version of Prisma", () => expect(installed).toBe(true));

  it("runs each request's read over its own connection", async () => {
    const read = (name: string) => as(name, () => client.session.findUnique({ where: { tokenHash: `none-${name}` } }));
    expect(await Promise.all([read("a"), read("b"), read("c")])).toEqual([null, null, null]);
    expect(ran).toEqual({ a: { reads: 1, transactions: 0 }, b: { reads: 1, transactions: 0 }, c: { reads: 1, transactions: 0 } });
  });

  it("still collects the reads of one request into one query", async () => {
    await as("one", () => Promise.all(["x", "y", "z"].map((k) => client.session.findUnique({ where: { tokenHash: `none-${k}` } }))));
    expect(ran).toEqual({ one: { reads: 1, transactions: 0 } });
  });

  it("runs each request's array transaction over its own connection", async () => {
    const both = (name: string) => as(name, () => client.$transaction([client.session.count({ where: { tokenHash: name } }), client.user.count({ where: { id: name } })]));
    expect(await Promise.all([both("t1"), both("t2")])).toEqual([[0, 0], [0, 0]]);
    expect(ran.t1.transactions).toBe(1);
    expect(ran.t2.transactions).toBe(1);
  });
});
