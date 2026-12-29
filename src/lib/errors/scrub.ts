/**
 * Removes anything sensitive from error text before it is stored or sent: long base58/hex strings
 * (private keys, signatures, wallet addresses), emails, bearer tokens and URL query strings.
 * Shared by the browser reporter and the server, so nothing sensitive is even sent.
 */
export function scrub(text: string, max = 2000): string {
  return text
    .replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, "$1?[query]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\b[1-9A-HJ-NP-Za-km-z]{32,}\b/g, "[base58]")
    .replace(/\b(?:0x)?[0-9a-fA-F]{40,}\b/g, "[hex]")
    .replace(/\[(\s*\d{1,3}\s*,){31,}\s*\d{1,3}\s*\]/g, "[bytes]")
    .slice(0, max);
}

/** Paths are kept without ids that could identify a user or object (cuids, addresses). */
export function scrubPath(path: string): string {
  return scrub(path.split(/[?#]/)[0], 300).replace(/\/c[a-z0-9]{20,}/g, "/:id");
}

/** For the audit log, which is kept for good: "someone@example.com" becomes "so…@example.com"; anything else is unchanged. */
export const maskEmail = (s: string) => s.replace(/^([^@\s]{1,2})[^@\s]*(@\S+)$/, "$1…$2");
