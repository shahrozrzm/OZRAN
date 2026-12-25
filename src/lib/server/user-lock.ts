import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "./db";

/**
 * Runs `work` in one transaction while holding the lock on this user's row, so that a rule of the form "count, then
 * write" (at most 25 alerts, never remove the last way to sign in) also holds for requests that arrive in the same
 * instant. Only calls for the same user wait for each other. NO KEY: rows of other tables that point to the user can
 * still be written meanwhile. Use `tx`, not `db`, inside, and keep outside calls (chain, prices) before it.
 */
export function withUserLock<T>(userId: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
    return work(tx);
  });
}
