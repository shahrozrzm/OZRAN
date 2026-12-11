/**
 * Only allow same-site relative paths to prevent open redirects. URL parsers drop tab, CR and LF and treat "\" like
 * "/", so "/\t/evil.com" would become "//evil.com": the path is checked after the same normalisation, and must still
 * resolve to this site.
 */
export function sanitizeNext(n: string | null | undefined) {
  if (!n) return "/app";
  // Any control character or backslash: refuse outright rather than guess what a parser makes of it.
  if (/[\u0000-\u001f\u007f\\]/.test(n)) return "/app";
  if (!n.startsWith("/") || n.startsWith("//") || n.includes("://")) return "/app";
  try {
    const base = "https://ozran.invalid";
    if (new URL(n, base).origin !== base) return "/app";
  } catch { return "/app"; }
  return n;
}
