import { ApiError, Errors } from "./api-errors";

export const isDuplicate = (err: unknown) => (err as { code?: unknown } | null)?.code === "P2002";

/**
 * Prisma's upsert is a read followed by a write. When the same new row is asked for twice at once (two parts of a page,
 * a double click), one of the two writes fails; done again, it finds the row (BUG-033).
 */
export async function onceMore<T>(write: () => Promise<T>): Promise<T> {
  try { return await write(); } catch (e) { if (!isDuplicate(e)) throw e; return write(); }
}

/** Database refusals that the request caused, and that are therefore not a server error. */
export function databaseRefusal(err: unknown): ApiError | null {
  if (!(err instanceof Error)) return null;
  // PostgreSQL text cannot hold a NUL character (SQLSTATE 22021): "%00" in an address, "\u0000" in a body.
  if (/Code: `22021`/.test(err.message)) return Errors.badRequest("Invalid characters in the request");
  if (isDuplicate(err)) return Errors.conflict("This was already saved. Reload the page and check before you try again.");
  // The row was deleted between the check and the change: a second click, another tab, an account deletion (BUG-048).
  if ((err as { code?: unknown }).code === "P2025") return Errors.notFound();
  return null;
}
