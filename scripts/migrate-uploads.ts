/**
 * Copies images from ./uploads into the S3-compatible bucket configured by STORAGE_DRIVER=s3 and S3_*.
 * Safe to re-run: objects already in the bucket are skipped. Local files are never deleted.
 * Usage: npx tsx scripts/migrate-uploads.ts [--dir ./uploads] [--dry-run]
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { UPLOAD_NAME, UPLOAD_TYPES, s3Store, storageConfigFromEnv } from "../src/lib/server/storage.ts";

async function main() {
  const args = process.argv.slice(2);
  const dir = path.resolve(args.includes("--dir") ? args[args.indexOf("--dir") + 1] : "uploads");
  const dryRun = args.includes("--dry-run");
  const cfg = storageConfigFromEnv();
  if (cfg.driver !== "s3") throw new Error("Set STORAGE_DRIVER=s3 and the S3_* variables first.");
  const store = s3Store(cfg.s3);

  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => UPLOAD_NAME.test(n));
  let copied = 0, skipped = 0;
  for (const name of names) {
    if (await store.get(name)) { skipped++; continue; }
    if (!dryRun) await store.put(name, await readFile(path.join(dir, name)), UPLOAD_TYPES[UPLOAD_NAME.exec(name)![2]]);
    copied++;
  }
  const ignored = (await readdir(dir).catch(() => [] as string[])).length - names.length;
  console.log(`${dryRun ? "[dry run] would copy" : "copied"} ${copied}, already present ${skipped}, ignored ${ignored} non-upload files (from ${dir} to bucket ${cfg.s3.bucket})`);
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
