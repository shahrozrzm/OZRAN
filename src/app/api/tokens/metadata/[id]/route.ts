import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { serverEnv } from "@/lib/env";
import { siteOrigin } from "@/lib/site-address";

/**
 * Public off-chain metadata JSON (Metaplex fungible standard) referenced by the token's on-chain URI.
 * Note: this is hosted by the OZRAN deployment — see docs/DEPLOYMENT.md about durable storage.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9]{20,40}$/.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  let m;
  try {
    m = await db.tokenMetadata.findUnique({ where: { id } });
  } catch (e) {
    console.error("[metadata] read failed", (e as Error).message);
    return NextResponse.json({ error: "Temporarily unavailable" }, { status: 503, headers: { "Retry-After": "30", "Cache-Control": "no-store" } });
  }
  if (!m) return NextResponse.json({ error: "Not found" }, { status: 404 });
  // The picture is named at the address this file was asked from, so older tokens do not depend on a newer address.
  const base = siteOrigin(new URL(req.url).host, serverEnv().appUrl);
  const image = m.image ? (m.image.startsWith("/") ? base + m.image : m.image) : undefined;
  const body = {
    name: m.name,
    symbol: m.symbol,
    description: m.description ?? "",
    image,
    external_url: m.website ?? undefined,
    extensions: { website: m.website ?? undefined, twitter: m.twitter ?? undefined, telegram: m.telegram ?? undefined, discord: m.discord ?? undefined },
    properties: image ? { files: [{ uri: image, type: mime(image) }], category: "image" } : undefined,
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" } });
}

function mime(u: string) {
  const ext = u.split(".").pop()?.toLowerCase();
  return ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : "image/jpeg";
}
