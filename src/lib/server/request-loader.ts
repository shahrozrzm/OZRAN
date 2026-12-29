/**
 * One query queue per request (BUG-036).
 *
 * PrismaClient collects the `findUnique` reads and the array transactions of one tick in a queue (its "DataLoader") and
 * runs them together. On Workers one client serves all requests of an instance (see db-adapter.ts), so reads of two
 * visitors could land in the same queue. They then ran over the first visitor's connection, and the second request only
 * waited for the first. Cloudflare stops such a request ("your Worker's code had hung"): a 500 for signed-in requests
 * that arrive at the same moment. Results were never mixed up: Prisma hands each one back by its unique key.
 *
 * Now each request has a queue of its own with the same options, so its reads are still collected, but only among
 * themselves. This replaces a private field of Prisma: tests/integration/request-loader.db.test.ts fails if an upgrade
 * changes it, and a deploy does not start with a failing test.
 */
type Queue = { options: unknown; request(req: unknown): Promise<unknown> };

/** False when Prisma no longer has the expected field; the client then works as Prisma ships it. */
export function scopeQueues(client: object, scope: () => object): boolean {
  const handler = (client as { _requestHandler?: { dataloader?: Queue } })._requestHandler;
  const shared = handler?.dataloader;
  if (!handler || typeof shared?.request !== "function" || !shared.options) return false;
  const QueueClass = shared.constructor as new (options: unknown) => Queue;
  const queues = new WeakMap<object, Queue>();
  handler.dataloader = {
    options: shared.options,
    request(req) {
      const key = scope();
      let mine = queues.get(key);
      if (!mine) queues.set(key, (mine = new QueueClass(shared.options)));
      return mine.request(req);
    },
  };
  return true;
}
