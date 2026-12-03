import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Database client.
 *
 * Node (dev, Docker, VPS): one shared client and connection pool for the process.
 * Cloudflare Workers: a Worker may not reuse a socket opened by another request, so each request gets its own
 * client. Connections go through Hyperdrive (binding HYPERDRIVE) when it is configured, which keeps them pooled
 * near the database; otherwise DATABASE_URL is used directly.
 */
export const onCloudflare = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";

function connectionString(): string {
  if (onCloudflare) {
    const hd = (getCloudflareContext().env as { HYPERDRIVE?: { connectionString: string } }).HYPERDRIVE;
    if (hd?.connectionString) return hd.connectionString;
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return url;
}

function createClient() {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: connectionString() }) });
}

const perRequest = new WeakMap<object, PrismaClient>();
function requestClient(): PrismaClient {
  const { ctx } = getCloudflareContext();
  let c = perRequest.get(ctx);
  if (!c) {
    c = createClient();
    perRequest.set(ctx, c);
  }
  return c;
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function nodeClient() {
  const c = globalForPrisma.prisma ?? createClient();
  if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = c;
  return c;
}

export const db: PrismaClient = onCloudflare
  ? new Proxy({} as PrismaClient, {
      get(_t, prop) {
        const c = requestClient();
        const v = Reflect.get(c, prop, c);
        return typeof v === "function" ? v.bind(c) : v;
      },
    })
  : nodeClient();
