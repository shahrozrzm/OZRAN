/**
 * Storage for uploaded images (token logos, project banners).
 *
 * Images are always served by the app at /api/uploads/{name}; that URL is embedded in on-chain
 * token metadata, so it must never change. Only the backing store is configurable:
 *
 *   STORAGE_DRIVER=local (default)  files in ./uploads (needs a persistent volume in production)
 *   STORAGE_DRIVER=s3               any S3-compatible bucket: AWS S3, Cloudflare R2, MinIO, …
 *   STORAGE_DRIVER=db               rows in the app's PostgreSQL database (no extra service or card needed)
 *
 * The bucket can stay private: the app reads objects with its own credentials and serves them
 * with its own security headers. Credentials are server-only and never reach the browser.
 */
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";

export const UPLOAD_NAME = /^([a-f0-9]{32})\.(png|jpg|webp|gif)$/;
export const UPLOAD_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

export interface UploadStore {
  readonly driver: "local" | "s3" | "db";
  put(name: string, body: Buffer, contentType: string): Promise<void>;
  /** Returns null when the object does not exist. */
  get(name: string): Promise<Buffer | null>;
  /** Whether the object exists, without reading it. */
  has(name: string): Promise<boolean>;
  /** Deletes the object; one that is not there is not an error. Only takedown.ts calls it, because a picture's address can be on the blockchain. */
  remove(name: string): Promise<void>;
}

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Path-style URLs (endpoint/bucket/key). Needed for MinIO and most self-hosted servers; R2 and S3 accept both. */
  forcePathStyle: boolean;
  /** Optional key prefix, e.g. "uploads/". */
  prefix: string;
}

export function localStore(dir = path.join(/* turbopackIgnore: true */ process.cwd(), "uploads")): UploadStore {
  return {
    driver: "local",
    async put(name, body) {
      assertName(name);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, name), body);
    },
    async get(name) {
      assertName(name);
      try { return await readFile(path.join(dir, name)); } catch { return null; }
    },
    async has(name) {
      assertName(name);
      return access(path.join(dir, name)).then(() => true, () => false);
    },
    async remove(name) {
      assertName(name);
      await rm(path.join(dir, name), { force: true });
    },
  };
}

export function s3Store(cfg: S3Config): UploadStore {
  const client = new AwsClient({ accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, region: cfg.region, service: "s3" });
  const base = cfg.endpoint.replace(/\/+$/, "");
  const objectUrl = (name: string) => {
    const key = encodeURIComponent(cfg.prefix + name).replace(/%2F/g, "/");
    if (cfg.forcePathStyle) return `${base}/${cfg.bucket}/${key}`;
    const u = new URL(base);
    u.hostname = `${cfg.bucket}.${u.hostname}`;
    return `${u.origin}/${key}`;
  };
  return {
    driver: "s3",
    async put(name, body, contentType) {
      assertName(name);
      const res = await client.fetch(objectUrl(name), {
        method: "PUT",
        body: new Uint8Array(body),
        headers: { "Content-Type": contentType, "Cache-Control": "public, max-age=31536000, immutable" },
      });
      if (!res.ok) throw new Error(`Storage upload failed (${res.status})`);
    },
    async get(name) {
      assertName(name);
      const res = await client.fetch(objectUrl(name), { method: "GET" });
      if (res.status === 404 || res.status === 403) return null; // private buckets answer 403 for missing keys without ListBucket
      if (!res.ok) throw new Error(`Storage read failed (${res.status})`);
      return Buffer.from(await res.arrayBuffer());
    },
    async has(name) {
      assertName(name);
      const res = await client.fetch(objectUrl(name), { method: "HEAD" });
      if (res.status === 404 || res.status === 403) return false;
      if (!res.ok) throw new Error(`Storage read failed (${res.status})`);
      return true;
    },
    async remove(name) {
      assertName(name);
      const res = await client.fetch(objectUrl(name), { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error(`Storage delete failed (${res.status})`);
    },
  };
}

/** Images as rows in PostgreSQL. Fine for logos and banners (2 MB max each); no bucket or payment method needed. */
/** Pictures share the database with everything else: they stop here, long before accounts and records run out of room. */
export const DB_STORE_MAX = 200 * 1024 * 1024;

export function dbStore(): UploadStore {
  const db = async () => (await import("./db")).db;
  return {
    driver: "db",
    async put(name, body, contentType) {
      assertName(name);
      const store = await db();
      const { _sum } = await store.upload.aggregate({ _sum: { size: true } });
      if ((_sum.size ?? 0) + body.length > DB_STORE_MAX) throw new Error("the picture store in the database is full");
      await store.upload.create({ data: { name, contentType, size: body.length, data: new Uint8Array(body) } });
    },
    async get(name) {
      assertName(name);
      // As text, decoded natively: Prisma's own way through hex and JSON took over a second of CPU for a large picture on
      // Workers, where such a request is stopped (error 1102, BUG-061).
      const [row] = await (await db()).$queryRaw<{ data: string }[]>`SELECT replace(encode("data", 'base64'), chr(10), '') AS "data" FROM "Upload" WHERE "name" = ${name}`;
      return row ? Buffer.from(row.data, "base64") : null;
    },
    async has(name) {
      assertName(name);
      return !!(await (await db()).upload.findUnique({ where: { name }, select: { name: true } }));
    },
    async remove(name) {
      assertName(name);
      await (await db()).upload.deleteMany({ where: { name } });
    },
  };
}

/** Reads STORAGE_* / S3_* settings. Throws on an incomplete S3 configuration rather than silently falling back. */
export function storageConfigFromEnv(env: Record<string, string | undefined> = process.env): { driver: "local" } | { driver: "db" } | { driver: "s3"; s3: S3Config } {
  const driver = (env.STORAGE_DRIVER ?? "local").trim().toLowerCase();
  if (driver === "local" || driver === "") return { driver: "local" };
  if (driver === "db") return { driver: "db" };
  if (driver !== "s3") throw new Error(`Unknown STORAGE_DRIVER "${driver}" (expected "local", "db" or "s3")`);
  const s3: S3Config = {
    endpoint: env.S3_ENDPOINT ?? "",
    region: env.S3_REGION || "auto",
    bucket: env.S3_BUCKET ?? "",
    accessKeyId: env.S3_ACCESS_KEY_ID ?? "",
    secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? "",
    forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
    prefix: env.S3_PREFIX ?? "",
  };
  const missing = (["endpoint", "bucket", "accessKeyId", "secretAccessKey"] as const).filter((k) => !s3[k]);
  if (missing.length) throw new Error(`STORAGE_DRIVER=s3 is missing: ${missing.map((k) => ({ endpoint: "S3_ENDPOINT", bucket: "S3_BUCKET", accessKeyId: "S3_ACCESS_KEY_ID", secretAccessKey: "S3_SECRET_ACCESS_KEY" })[k]).join(", ")}`);
  if (!/^https?:\/\//.test(s3.endpoint)) throw new Error("S3_ENDPOINT must be an http(s) URL");
  if (s3.prefix && !/^[A-Za-z0-9!_.*'()/-]+$/.test(s3.prefix)) throw new Error("S3_PREFIX contains unsupported characters");
  return { driver: "s3", s3 };
}

let cached: UploadStore | null = null;
export function uploadStore(): UploadStore {
  if (cached) return cached;
  const cfg = storageConfigFromEnv();
  if (cfg.driver === "local" && typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers") {
    throw new Error("Cloudflare Workers have no persistent disk: set STORAGE_DRIVER=db or s3 (see docs/DEPLOYMENT.md)");
  }
  cached = cfg.driver === "s3" ? s3Store(cfg.s3) : cfg.driver === "db" ? dbStore() : localStore();
  return cached;
}

function assertName(name: string) {
  if (!UPLOAD_NAME.test(name)) throw new Error("Invalid upload name");
}
