import { NextResponse } from "next/server";
import { UPLOAD_NAME, UPLOAD_TYPES, uploadStore } from "@/lib/server/storage";

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const m = UPLOAD_NAME.exec(name);
  if (!m) return new NextResponse("Not found", { status: 404 });
  let buf: Buffer | null;
  try {
    buf = await uploadStore().get(name);
  } catch (e) {
    console.error("[uploads] read failed", (e as Error).message);
    return new NextResponse("Storage unavailable", { status: 503, headers: { "Retry-After": "30", "Cache-Control": "no-store" } });
  }
  if (!buf) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(buf), {
    headers: { "Content-Type": UPLOAD_TYPES[m[2]], "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*" },
  });
}
