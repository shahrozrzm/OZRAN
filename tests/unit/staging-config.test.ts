import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error plain ESM script without type declarations
import { sameDatabase, stagingConfig, STAGING_WORKER } from "../../scripts/staging-config.mjs";

const live = readFileSync("wrangler.jsonc", "utf8");
const liveId = /"id":\s*"([a-f0-9]{32})"/.exec(live)![1];
const ok = { url: "https://ozran-staging.example.workers.dev", hyperdriveId: "a".repeat(32) };

describe("staging configuration", () => {
  it("has its own name, database and address, no scheduled jobs, and Mainnet off", () => {
    const c = stagingConfig(live, ok);
    expect(c.name).toBe(STAGING_WORKER);
    expect(c.triggers.crons).toEqual([]);
    expect(c.hyperdrive).toEqual([{ binding: "HYPERDRIVE", id: ok.hyperdriveId }]);
    expect(c.vars).toMatchObject({ APP_URL: ok.url, NEXT_PUBLIC_APP_URL: ok.url, NEXT_PUBLIC_ENABLE_MAINNET: "false", NEXT_PUBLIC_DEFAULT_NETWORK: "devnet" });
    expect(JSON.stringify(c)).not.toContain(liveId);
    expect(JSON.stringify(c)).not.toContain("ozran.nova-eb45ca");
    expect(JSON.stringify(c)).not.toContain("ozran.ir");
  });
  it("keeps Mainnet off even when production has it on", () => {
    expect(stagingConfig(live.replace('"NEXT_PUBLIC_ENABLE_MAINNET": "false"', '"NEXT_PUBLIC_ENABLE_MAINNET": "true"'), ok).vars.NEXT_PUBLIC_ENABLE_MAINNET).toBe("false");
  });
  it("refuses the production database and address, and missing or malformed values", () => {
    expect(() => stagingConfig(live, { ...ok, hyperdriveId: liveId })).toThrow(/production database/);
    for (const url of ["https://ozran.ir", "https://ozran.nova-eb45ca.workers.dev"]) expect(() => stagingConfig(live, { ...ok, url })).toThrow(/production address/);
    for (const url of [undefined, "", "ozran-staging", "http://x.dev", "https://x.dev/", "https://x.dev/a"]) expect(() => stagingConfig(live, { ...ok, url }), String(url)).toThrow(/STAGING_URL/);
    for (const hyperdriveId of [undefined, "", "abc"]) expect(() => stagingConfig(live, { ...ok, hyperdriveId })).toThrow(/STAGING_HYPERDRIVE_ID/);
  });
  it("recognises the same database behind another user or the pooler", () => {
    expect(sameDatabase("postgres://a:b@ep-x-pooler.eu.example/db?sslmode=require", "postgresql://c:d@ep-x.eu.example/db")).toBe(true);
    expect(sameDatabase("postgres://a:b@ep-x.eu.example/db", "postgres://a:b@ep-y.eu.example/db")).toBe(false);
  });
  it("the workflow runs only by hand and never touches the production database", () => {
    const w = readFileSync(".github/workflows/deploy-staging.yml", "utf8");
    expect(/^on:\n((?: .*\n)+)/m.exec(w)![1].trim()).toBe("workflow_dispatch:");
    expect(w).not.toMatch(/DATABASE_URL="\$PRODUCTION/);
    expect(w.indexOf("scripts/staging-config.mjs")).toBeLessThan(w.indexOf("prisma migrate deploy"));
  });
});

describe("robots.txt", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  it("hides the staging copy and keeps the live site visible", async () => {
    const rules = async () => { vi.resetModules(); return (await import("@/app/robots")).default().rules; };
    expect(await rules()).toEqual([expect.objectContaining({ allow: "/" })]);
    vi.stubEnv("NEXT_PUBLIC_STAGING", "true");
    expect(await rules()).toEqual([{ userAgent: "*", disallow: "/" }]);
  });
});
