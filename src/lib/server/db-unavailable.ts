/**
 * Recognises "the database cannot be reached or refuses work" among the errors Prisma and pg throw, so users get a
 * clear 503 instead of "Unexpected server error". Query mistakes and constraint errors are not matched.
 */
const PRISMA_CODES = new Set(["P1000", "P1001", "P1002", "P1008", "P1017", "P2024"]);
/**
 * SQLSTATE class 53 (insufficient resources; Neon's used-up allowance is 53000), 57P01-03, 08xxx (connection) and 58000:
 * Hyperdrive's own answer when it cannot open a connection, for example while a sleeping database takes too long to wake.
 */
const SQLSTATE = /Code: `(53\w{3}|57P0[123]|08\w{3}|58000)`/;
const TEXT = /exceeded the (quota|compute time quota|data transfer quota)|Can't reach database server|Connection terminated|terminating connection|too many connections/i;

export function databaseUnavailable(err: unknown): "quota" | "unreachable" | null {
  if (!(err instanceof Error)) return null;
  const code = String((err as { code?: unknown }).code ?? "");
  const text = err.message;
  if (/exceeded the \w*\s?\w*\s?quota/i.test(text) || /Code: `53000`/.test(text) || code === "53000") return "quota";
  if (PRISMA_CODES.has(code) || SQLSTATE.test(text) || TEXT.test(text)) return "unreachable";
  return null;
}
