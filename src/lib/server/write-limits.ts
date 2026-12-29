import { ApiError } from "./api-errors";
import { enforceRateLimit } from "./rate-limit";

/** The same count as `enforceRateLimit`, as an answer instead of an error: for work that is left out beyond the limit. */
export async function withinLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  try { await enforceRateLimit(key, limit, windowMs); return true; } catch (e) {
    if (e instanceof ApiError && e.status === 429) return false;
    throw e;
  }
}

/**
 * Changes to an account that leave a permanent entry in the audit log. Not for what makes an account safer (ending a
 * session, revoking a key, switching the bot off): somebody else in the account must not be able to use up the budget
 * and so block its owner (BUG-083).
 */
export const limitAccountWrites = (userId: string) => enforceRateLimit(`account-write:${userId}`, 100, 3_600_000);
