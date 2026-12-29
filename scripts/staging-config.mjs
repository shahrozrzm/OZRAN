#!/usr/bin/env node
/**
 * Turns wrangler.jsonc into the configuration of the staging Worker, for the "Deploy staging" workflow. It changes the
 * file in the workflow's own checkout; the committed file always describes production.
 *
 * Staging has its own Worker, its own database and no scheduled jobs, and Mainnet is always off. Anything that would
 * point it at production stops the deploy.
 *
 * Usage: STAGING_URL=https://ozran-staging.<account>.workers.dev STAGING_HYPERDRIVE_ID=<32 hex> node scripts/staging-config.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const STAGING_WORKER = "ozran-staging";

/** Both addresses of the live site (docs/DOMAIN.md). */
const PRODUCTION_ADDRESSES = new Set(["https://ozran.ir", "https://ozran.nova-eb45ca.workers.dev"]);

/** @param {string} text wrangler.jsonc  @param {{ url?: string, hyperdriveId?: string }} opts */
export function stagingConfig(text, { url, hyperdriveId }) {
  const config = JSON.parse(text.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n"));
  const live = config.hyperdrive[0].id;
  if (!/^[a-f0-9]{32}$/.test(hyperdriveId ?? "")) throw new Error("STAGING_HYPERDRIVE_ID must be the 32-character id of the staging Hyperdrive configuration.");
  if (hyperdriveId === live) throw new Error("STAGING_HYPERDRIVE_ID is the production database. Staging needs a database of its own.");
  let origin;
  try { origin = new URL(url ?? ""); } catch { throw new Error("STAGING_URL must be a full https:// address."); }
  if (origin.protocol !== "https:" || origin.origin !== url) throw new Error("STAGING_URL must be an https:// address without a path or a slash at the end.");
  if (PRODUCTION_ADDRESSES.has(origin.origin) || origin.origin === new URL(config.vars.APP_URL).origin) throw new Error("STAGING_URL is the production address.");
  return {
    ...config,
    name: STAGING_WORKER,
    // The Free plan allows 5 Cron Triggers per account and production uses 4.
    triggers: { crons: [] },
    hyperdrive: [{ binding: "HYPERDRIVE", id: hyperdriveId }],
    vars: { ...config.vars, APP_URL: url, NEXT_PUBLIC_APP_URL: url, NEXT_PUBLIC_DEFAULT_NETWORK: "devnet", NEXT_PUBLIC_ENABLE_MAINNET: "false", CRON_SPLIT: "off" },
  };
}

/** Same server and database name = the same database, whatever the user, password or pooler. */
export function sameDatabase(a, b) {
  const key = (s) => { const u = new URL(s); return `${u.hostname.replace("-pooler.", ".")}${u.pathname}`.toLowerCase(); };
  return key(a) === key(b);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { STAGING_URL: url, STAGING_HYPERDRIVE_ID: hyperdriveId, STAGING_DATABASE_URL: db, PRODUCTION_DATABASE_URL: live } = process.env;
    if (!db) throw new Error("STAGING_DATABASE_URL is not set.");
    let same;
    try { same = !!live && sameDatabase(db, live); } catch { throw new Error("A database address could not be read."); } // never print it
    if (same) throw new Error("STAGING_DATABASE_URL is the production database.");
    writeFileSync("wrangler.jsonc", `${JSON.stringify(stagingConfig(readFileSync("wrangler.jsonc", "utf8"), { url, hyperdriveId }), null, 2)}\n`);
    console.log(`wrangler.jsonc now describes ${STAGING_WORKER}`);
  } catch (e) {
    console.error(`::error::${e.message} Nothing was deployed.`);
    process.exit(1);
  }
}
