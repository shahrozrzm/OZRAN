#!/usr/bin/env node
/**
 * Makes the name file of one token (and its picture, when OZRAN hosts it) part of the release, at the very address that is
 * written on the blockchain. From the next deploy Cloudflare answers with the file itself: no database, no app (BUG-130).
 * Meant for $OZRN, once, right after the mint and before its metadata is made immutable. Commit what it writes.
 *
 *   node scripts/pin-token-metadata.mjs https://ozran.ir/api/tokens/metadata/<id>
 *
 * A pinned file no longer follows changes made on the site: run it again after one.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HOSTS = ["ozran.ir", "ozran.nova-eb45ca.workers.dev"];
const FILE = /^\/api\/tokens\/metadata\/[a-z0-9]{20,40}$/;
const PICTURE = /^\/api\/uploads\/[a-f0-9]{32}\.(?:png|jpg|webp|gif)$/;

/** What to write, as [path under public/, bytes]. Throws rather than pin something incomplete. */
export async function filesToPin(uri, get = fetch) {
  const url = new URL(uri);
  if (url.protocol !== "https:" || !HOSTS.includes(url.host) || !FILE.test(url.pathname) || url.search) throw new Error(`Not a metadata address of this site: ${uri}`);
  const read = async (u, type) => {
    const res = await get(u, { headers: { "User-Agent": "ozran-qa-tool" } });
    if (!res.ok || !type.test(res.headers.get("content-type") ?? "")) throw new Error(`${u} answered ${res.status} ${res.headers.get("content-type")}`);
    return Buffer.from(await res.arrayBuffer());
  };
  const json = await read(url.href, /^application\/json/);
  const m = JSON.parse(json.toString("utf8"));
  if (!m.name || !m.symbol || !m.image) throw new Error("The file has no name, symbol or picture");
  const image = new URL(m.image);
  const picture = await read(image.href, /^image\//);
  const files = [[url.pathname.slice(1), json]];
  if (HOSTS.includes(image.host) && PICTURE.test(image.pathname)) files.push([image.pathname.slice(1), picture]);
  return files;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    for (const [path, bytes] of await filesToPin(process.argv[2] ?? "")) {
      const to = join(dirname(fileURLToPath(import.meta.url)), "../public", path);
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, bytes);
      console.log(`public/${path} (${bytes.length} bytes)`);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
