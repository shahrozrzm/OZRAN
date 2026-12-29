/** The visitor's network address. Framework-free, so the Worker's fast routes use the same rules. */
export function clientIp(req: Request) {
  return (
    req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-real-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

/** An IPv4 address, or the /64 of an IPv6 one: a phone changes the rest of it by itself. */
export function networkOf(ip: string) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.toLowerCase().split("::");
  const parts = (s?: string) => (s ? s.split(":") : []);
  const left = parts(head), right = parts(tail);
  const all = ip.includes("::") ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return all.slice(0, 4).map((p) => p.replace(/^0+(?=.)/, "")).join(":");
}

/** For counting: one IPv6 connection owns 2^64 addresses, so a limit per whole address would be no limit (BUG-083). */
export const ipKey = (req: Request) => networkOf(clientIp(req));
