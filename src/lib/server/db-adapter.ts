/**
 * A Prisma driver adapter that sends each query over a connection owned by the current request.
 *
 * Why: on Cloudflare Workers a socket opened by one request may not be used by another, so the database code used to
 * build a whole new PrismaClient for every request. Building one costs tens of milliseconds of CPU (the query compiler
 * parses the schema each time), which alone is over the Workers Free plan's 10 ms per-request CPU limit (error 1102).
 * With this adapter one PrismaClient (and its compiled schema) is kept per Worker instance, and only the cheap part,
 * the connection, is opened per request: `scope()` names the request and `open()` connects for it.
 *
 * A request's connection is opened on its first query and reused by its later queries and transactions. A failed
 * connect is forgotten so the next query tries again.
 */
type Query = { sql: string; args: unknown[]; argTypes: unknown[] };
type Queryable = {
  readonly provider: string;
  readonly adapterName: string;
  queryRaw(query: Query): Promise<unknown>;
  executeRaw(query: Query): Promise<number>;
};
export type ScopedAdapter = Queryable & {
  executeScript(script: string): Promise<void>;
  startTransaction(isolationLevel?: string): Promise<unknown>;
  getConnectionInfo?(): unknown;
  dispose(): Promise<void>;
};

export type ScopedAdapterOptions = {
  provider: string;
  adapterName: string;
  /** An object that stands for the current request (on Workers, its ExecutionContext). Compared by identity. */
  scope: () => object;
  /** Opens a connection for the current request. */
  open: () => Promise<ScopedAdapter>;
  /** What getConnectionInfo() reports; adapter-pg without a schema option reports this. */
  connectionInfo?: unknown;
};

export function requestScopedAdapterFactory(opts: ScopedAdapterOptions) {
  const connections = new WeakMap<object, Promise<ScopedAdapter>>();
  const current = (): Promise<ScopedAdapter> => {
    const key = opts.scope();
    let conn = connections.get(key);
    if (!conn) {
      conn = opts.open();
      connections.set(key, conn);
      conn.catch(() => {
        if (connections.get(key) === conn) connections.delete(key);
      });
    }
    return conn;
  };

  const adapter: ScopedAdapter = {
    provider: opts.provider,
    adapterName: opts.adapterName,
    queryRaw: async (q) => (await current()).queryRaw(q),
    executeRaw: async (q) => (await current()).executeRaw(q),
    executeScript: async (s) => (await current()).executeScript(s),
    startTransaction: async (level) => (await current()).startTransaction(level),
    getConnectionInfo: () => opts.connectionInfo ?? { supportsRelationJoins: true },
    // The shared client lives as long as the Worker instance; each request's connection ends with the request.
    dispose: async () => {},
  };

  return { provider: opts.provider, adapterName: opts.adapterName, connect: async () => adapter, current };
}
