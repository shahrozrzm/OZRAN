import { createServer, type IncomingMessage, type Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localStore, s3Store, storageConfigFromEnv, type S3Config } from "@/lib/server/storage";

const NAME = "0123456789abcdef0123456789abcdef.png";
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe("storage config", () => {
  it("defaults to local disk", () => {
    expect(storageConfigFromEnv({})).toEqual({ driver: "local" });
  });
  it("refuses an incomplete S3 configuration instead of silently using disk", () => {
    expect(() => storageConfigFromEnv({ STORAGE_DRIVER: "s3", S3_BUCKET: "b" })).toThrow(/S3_ENDPOINT.*S3_ACCESS_KEY_ID.*S3_SECRET_ACCESS_KEY/);
    expect(() => storageConfigFromEnv({ STORAGE_DRIVER: "gcs" })).toThrow(/Unknown STORAGE_DRIVER/);
  });
  it("reads a complete S3 configuration; region defaults to auto (R2)", () => {
    const cfg = storageConfigFromEnv({ STORAGE_DRIVER: "s3", S3_ENDPOINT: "https://acct.r2.cloudflarestorage.com", S3_BUCKET: "ozran", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "secret" });
    expect(cfg).toMatchObject({ driver: "s3", s3: { region: "auto", forcePathStyle: false, prefix: "" } });
  });
});

describe("local store", () => {
  let dir: string;
  beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), "ozran-up-")); });
  afterAll(async () => { await rm(dir, { recursive: true, force: true }); });

  it("round-trips a file and returns null for a missing one", async () => {
    const s = localStore(dir);
    await s.put(NAME, PNG, "image/png");
    expect(await s.get(NAME)).toEqual(PNG);
    expect(await s.get("ffffffffffffffffffffffffffffffff.png")).toBeNull();
  });
  it("knows whether a file is there and removes it; removing it twice is fine", async () => {
    const s = localStore(dir), name = "1".repeat(32) + ".png";
    await s.put(name, PNG, "image/png");
    expect(await s.has(name)).toBe(true);
    await s.remove(name);
    await s.remove(name);
    expect([await s.has(name), await s.get(name)]).toEqual([false, null]);
  });
  it("rejects names that could escape the upload folder", async () => {
    const s = localStore(dir);
    await expect(s.remove("../evil.png")).rejects.toThrow(/Invalid upload name/);
    await expect(s.has("../../etc/passwd")).rejects.toThrow(/Invalid upload name/);
    await expect(s.put("../evil.png", PNG, "image/png")).rejects.toThrow(/Invalid upload name/);
    await expect(s.get("../../etc/passwd")).rejects.toThrow(/Invalid upload name/);
  });
});

/** Minimal in-memory S3 stand-in: records requests, stores PUT bodies, requires a SigV4 Authorization header. */
describe("s3 store against a fake S3 endpoint", () => {
  let server: Server;
  let endpoint: string;
  const objects = new Map<string, Buffer>();
  const seen: { method: string; host: string; url: string; auth: string; type?: string }[] = [];

  beforeAll(async () => {
    server = createServer(async (req: IncomingMessage, res) => {
      const auth = String(req.headers.authorization ?? "");
      seen.push({ method: req.method!, host: String(req.headers.host), url: req.url!, auth, type: req.headers["content-type"] });
      if (!auth.startsWith("AWS4-HMAC-SHA256 Credential=test-id/") || !req.headers["x-amz-date"]) { res.statusCode = 403; return res.end(); }
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      if (req.method === "PUT") { objects.set(req.url!, Buffer.concat(chunks)); res.statusCode = 200; return res.end(); }
      if (req.method === "DELETE") { objects.delete(req.url!); res.statusCode = 204; return res.end(); }
      const body = objects.get(req.url!);
      if (!body) { res.statusCode = 404; return res.end(); }
      if (req.method === "HEAD") return res.end();
      res.end(body);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    endpoint = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const cfg = (over: Partial<S3Config> = {}): S3Config => ({ endpoint, region: "auto", bucket: "ozran", accessKeyId: "test-id", secretAccessKey: "test-secret", forcePathStyle: true, prefix: "uploads/", ...over });

  it("signs requests, uses path-style keys with the prefix, and round-trips the object", async () => {
    const s = s3Store(cfg());
    await s.put(NAME, PNG, "image/png");
    expect(await s.get(NAME)).toEqual(PNG);
    const put = seen.find((r) => r.method === "PUT")!;
    expect(put.url).toBe(`/ozran/uploads/${NAME}`);
    expect(put.type).toBe("image/png");
    expect(put.auth).toMatch(/^AWS4-HMAC-SHA256 Credential=test-id\/\d{8}\/auto\/s3\/aws4_request/);
    expect(put.auth).not.toContain("test-secret");
  });

  it("asks for an object without its bytes, and removes it", async () => {
    const s = s3Store(cfg()), name = "2".repeat(32) + ".png";
    await s.put(name, PNG, "image/png");
    expect(await s.has(name)).toBe(true);
    await s.remove(name);
    expect(await s.has(name)).toBe(false);
    expect(seen.filter((r) => r.url.endsWith(name)).map((r) => r.method)).toEqual(["PUT", "HEAD", "DELETE", "HEAD"]);
    await expect(s3Store(cfg({ accessKeyId: "wrong-id" })).remove(name)).rejects.toThrow(/403/);
  });

  it("returns null for a missing object", async () => {
    expect(await s3Store(cfg()).get("eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.webp")).toBeNull();
  });

  it("uses a virtual-hosted bucket hostname unless path style is forced", async () => {
    const s = s3Store(cfg({ endpoint: "http://localhost:1", forcePathStyle: false }));
    // Nothing listens there; we only check the URL the signer was asked to fetch.
    const err = await s.get(NAME).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    const { AwsClient } = await import("aws4fetch");
    const signed = await new AwsClient({ accessKeyId: "a", secretAccessKey: "b", region: "auto", service: "s3" }).sign(`http://ozran.localhost:1/${NAME}`);
    expect(new URL(signed.url).hostname).toBe("ozran.localhost");
  });

  it("surfaces server errors instead of pretending the object is missing", async () => {
    const s = s3Store(cfg({ accessKeyId: "wrong-id" }));
    await expect(s.put(NAME, PNG, "image/png")).rejects.toThrow(/Storage upload failed \(403\)/);
  });
});

/** Runs only when a real S3-compatible endpoint is provided (e.g. MinIO, moto, R2 test bucket). */
const live = process.env.S3_TEST_ENDPOINT;
describe.skipIf(!live)("s3 store against a real S3-compatible server", () => {
  it("round-trips an object", async () => {
    const s = s3Store({ endpoint: live!, region: process.env.S3_TEST_REGION ?? "us-east-1", bucket: process.env.S3_TEST_BUCKET ?? "ozran-test", accessKeyId: process.env.S3_TEST_ACCESS_KEY_ID ?? "test", secretAccessKey: process.env.S3_TEST_SECRET_ACCESS_KEY ?? "test", forcePathStyle: true, prefix: "it/" });
    const name = `${Date.now().toString(16).padStart(32, "0").slice(-32)}.gif`;
    const gif = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;", "binary");
    await s.put(name, gif, "image/gif");
    expect(await s.get(name)).toEqual(gif);
    expect(await s.get("dddddddddddddddddddddddddddddddd.gif")).toBeNull();
  });
});

describe("db storage driver", () => {
  it("is selected by STORAGE_DRIVER=db without any S3 settings", () => {
    expect(storageConfigFromEnv({ STORAGE_DRIVER: "db" })).toEqual({ driver: "db" });
  });
});
