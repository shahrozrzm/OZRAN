import { NextResponse } from "next/server";
import { UPLOAD_NAME, UPLOAD_TYPES, uploadStore } from "@/lib/server/storage";

/**
 * A picture never changes under its name, but staff can take it offline (takedown.ts). So a browser keeps it for a day and
 * then only asks whether it is still there, which is answered without reading the picture.
 */
export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const m = UPLOAD_NAME.exec(name);
  if (!m) return new NextResponse("Not found", { status: 404 });
  const headers = { "Cache-Control": "public, max-age=86400", ETag: `"${m[1]}"`, "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*" };
  let buf: Buffer | null;
  try {
    const store = uploadStore();
    if (req.headers.get("if-none-match")?.includes(m[1])) return new NextResponse(null, (await store.has(name)) ? { status: 304, headers } : { status: 404 });
    buf = await store.get(name);
  } catch (e) {
    console.error("[uploads] read failed", (e as Error).message);
    return new NextResponse("Storage unavailable", { status: 503, headers: { "Retry-After": "30", "Cache-Control": "no-store" } });
  }
  if (!buf) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(buf), { headers: { ...headers, "Content-Type": UPLOAD_TYPES[m[2]] } });
}
