/**
 * The name file and picture of a token are read by wallets for as long as the token exists, and they come from the
 * database. When it cannot be read (it was down for a day in December 2026, BUG-022), the Worker answers with the last
 * good copy from Cloudflare's cache instead of an error (BUG-130). Only then: every other answer comes from the app, so a
 * change or a removal by staff counts at once, and "not found" drops the copy.
 *
 * The cache belongs to one data centre and works on ozran.ir only, not on the workers.dev address. $OZRN itself does not
 * rely on it: its files are part of the release (scripts/pin-token-metadata.mjs).
 */
const FILE = /^\/api\/(?:tokens\/metadata\/[a-z0-9]{20,40}|uploads\/[a-f0-9]{32}\.(?:png|jpg|webp|gif))$/;
const KEEP_SECONDS = 7 * 24 * 60 * 60;
type FileCache = { match(key: string): Promise<Response | undefined>; put(key: string, res: Response): Promise<void>; delete(key: string): Promise<boolean> };
type Ctx = { waitUntil(p: Promise<unknown>): void };

export async function withTokenFileCopy(request: Request, url: URL, res: Response, cache: FileCache | undefined, ctx: Ctx): Promise<Response> {
  if (!cache || request.method !== "GET" || !FILE.test(url.pathname)) return res;
  const key = `${url.origin}${url.pathname}`;
  if (res.status === 200) {
    const copy = res.clone();
    const headers = new Headers({ "Cache-Control": `public, max-age=${KEEP_SECONDS}` });
    for (const h of ["content-type", "etag", "access-control-allow-origin", "x-content-type-options"]) if (copy.headers.has(h)) headers.set(h, copy.headers.get(h)!);
    ctx.waitUntil(cache.put(key, new Response(copy.body, { headers })).catch(() => {}));
  } else if (res.status === 404) {
    ctx.waitUntil(cache.delete(key).catch(() => {}));
  } else if (res.status >= 500) {
    const kept = await cache.match(key).catch(() => undefined);
    if (kept) {
      const headers = new Headers(kept.headers);
      headers.set("Cache-Control", "public, max-age=60");
      return new Response(kept.body, { headers });
    }
  }
  return res;
}
