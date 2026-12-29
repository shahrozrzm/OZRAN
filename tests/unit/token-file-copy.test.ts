/** Wallets keep seeing a token's name and picture while the database is down (BUG-130). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withTokenFileCopy } from "@/lib/server/token-file-copy";

const kept = new Map<string, Response>();
const cache = {
  match: vi.fn(async (k: string) => kept.get(k)?.clone()),
  put: vi.fn(async (k: string, r: Response) => { kept.set(k, r); }),
  delete: vi.fn(async (k: string) => kept.delete(k)),
};
const FILE = `https://ozran.ir/api/tokens/metadata/${"c".repeat(25)}`;
const PICTURE = `https://ozran.ir/api/uploads/${"a".repeat(32)}.png`;
async function ask(u: string, res: Response, method = "GET") {
  const waits: Promise<unknown>[] = [];
  const out = await withTokenFileCopy(new Request(u, { method }), new URL(u), res, cache, { waitUntil: (p) => { waits.push(p); } });
  await Promise.all(waits);
  return out;
}
const good = () => Response.json({ name: "A" }, { headers: { "Access-Control-Allow-Origin": "*", "Set-Cookie": "x=1", "Cache-Control": "public, max-age=300" } });

describe("withTokenFileCopy", () => {
  beforeEach(() => { kept.clear(); vi.clearAllMocks(); });

  it("a good answer is passed on unchanged and kept without anything personal", async () => {
    const r = await ask(FILE, good());
    expect(r.headers.get("cache-control")).toBe("public, max-age=300");
    expect(await r.json()).toEqual({ name: "A" });
    expect(kept.get(FILE)!.headers.get("set-cookie")).toBeNull();
  });

  it.each([500, 503])("an answer of %i gives the last good copy", async (status) => {
    await ask(FILE, good());
    const r = await ask(`${FILE}?x=1`, new Response("no", { status }));
    expect(r.status).toBe(200);
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    expect(r.headers.get("cache-control")).toBe("public, max-age=60");
    expect(await r.json()).toEqual({ name: "A" });
  });

  it("a removed picture stays removed, also when the database fails afterwards", async () => {
    await ask(PICTURE, new Response("png", { headers: { "content-type": "image/png" } }));
    expect((await ask(PICTURE, new Response("", { status: 404 }))).status).toBe(404);
    expect((await ask(PICTURE, new Response("", { status: 503 }))).status).toBe(503);
  });

  it("nothing else is ever kept or replaced", async () => {
    for (const u of ["https://ozran.ir/api/auth/session", "https://ozran.ir/api/tokens/metadata/../../me", "https://ozran.ir/api/tokens/abc"]) await ask(u, good());
    await ask(FILE, good(), "POST");
    await ask(PICTURE, new Response(null, { status: 304 }));
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.match).not.toHaveBeenCalled();
  });

  it("a cache that fails, or none, changes nothing", async () => {
    cache.match.mockRejectedValueOnce(new Error("down"));
    expect((await ask(FILE, new Response("", { status: 503 }))).status).toBe(503);
    const r = await withTokenFileCopy(new Request(FILE), new URL(FILE), new Response("", { status: 503 }), undefined, { waitUntil() {} });
    expect(r.status).toBe(503);
  });
});
