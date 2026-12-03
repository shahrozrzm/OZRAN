/** Only allow same-site relative paths to prevent open redirects. */
export function sanitizeNext(n: string | null | undefined) {
  if (!n || !n.startsWith("/") || n.startsWith("//") || n.includes("\\") || n.includes("://")) return "/app";
  return n;
}
