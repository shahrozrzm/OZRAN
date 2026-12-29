import { randomBytes } from "node:crypto";
import { ok, route, Errors, ipKey } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { audit } from "@/lib/server/audit";
import { UPLOAD_TYPES, uploadStore } from "@/lib/server/storage";
import { assertNotPaused } from "@/lib/ops/emergency";

const MAX = 2 * 1024 * 1024;

/** Detect the image type from magic bytes — the client's declared type is not trusted. SVG is refused (script risk). */
function sniff(b: Buffer): "png" | "jpg" | "webp" | "gif" | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  if (/^GIF8[79]a$/.test(b.subarray(0, 6).toString("ascii"))) return "gif";
  return null;
}

export const POST = route(async (req) => {
  await assertNotPaused("uploads");
  const { user } = await requireActiveUser();
  await enforceRateLimit(`upload:${user.id}`, 30, 60 * 60_000);
  await enforceRateLimit(`upload-day:${user.id}`, 60, 24 * 60 * 60_000);
  await enforceRateLimit(`upload-ip:${ipKey(req)}`, 60, 60 * 60_000);
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX + 64 * 1024) throw Errors.badRequest("Image must be 2 MB or smaller");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw Errors.badRequest("No file uploaded");
  if (file.size > MAX) throw Errors.badRequest("Image must be 2 MB or smaller");
  const buf = Buffer.from(await file.arrayBuffer());
  const ext = sniff(buf);
  if (!ext) throw Errors.badRequest("Only PNG, JPEG, WebP or GIF images are accepted");
  const name = `${randomBytes(16).toString("hex")}.${ext}`;
  const store = uploadStore();
  try {
    await store.put(name, buf, UPLOAD_TYPES[ext]);
  } catch (e) {
    console.error("[uploads] store failed", (e as Error).message);
    throw Errors.unavailable("Image storage is unavailable right now. Try again, or use an https:// image URL.");
  }
  await audit({ action: "upload.image", category: "user", actorId: user.id, meta: { name, size: buf.length, driver: store.driver } });
  return ok({ url: `/api/uploads/${name}`, size: buf.length, type: ext }, { status: 201 });
});
