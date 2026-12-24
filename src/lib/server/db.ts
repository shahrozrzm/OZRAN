import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { PrismaClient } from "@/generated/prisma/client";
import { requestScopedAdapterFactory } from "./db-adapter";
import { scopeQueues } from "./request-loader";

/**
 * Database client.
 *
 * Node (dev, Docker, VPS): one shared client and connection pool for the process.
 * Cloudflare Workers: a Worker may not reuse a socket opened by another request, so each request gets its own
 * connection. The PrismaClient itself is shared by the Worker instance (see db-adapter.ts): building one per request
 * cost more CPU than the Free plan's 10 ms limit. Connections go through Hyperdrive (binding HYPERDRIVE) when it is
 * configured, which keeps them pooled near the database; otherwise DATABASE_URL is used directly.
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

let workerClient: PrismaClient | undefined;
function cloudflareClient(): PrismaClient {
  if (workerClient) return workerClient;
  const scope = () => getCloudflareContext().ctx;
  workerClient = new PrismaClient({
    adapter: requestScopedAdapterFactory({
      provider: "postgres",
      adapterName: "@prisma/adapter-pg",
      scope,
      open: () => new PrismaPg({ connectionString: connectionString() }).connect(),
    }) as unknown as PrismaPg,
  });
  scopeQueues(workerClient, scope);
  return workerClient;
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
        const c = cloudflareClient();
        const v = Reflect.get(c, prop, c);
        return typeof v === "function" ? v.bind(c) : v;
      },
    })
  : nodeClient();
