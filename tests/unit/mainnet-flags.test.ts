import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without type declarations
import { resolveFlag, resolveMainnetFlags } from "../../scripts/resolve-mainnet-flags.mjs";

describe("deploy-time Mainnet switch", () => {
  it("is OFF when the repository variable is missing or empty", () => {
    expect(resolveFlag("ENABLE_MAINNET", undefined)).toEqual({ value: "false", defaulted: true });
    expect(resolveFlag("ENABLE_MAINNET", "")).toEqual({ value: "false", defaulted: true });
    expect(resolveFlag("ENABLE_MAINNET", "   ")).toEqual({ value: "false", defaulted: true });
  });
  it("accepts true/false, ignoring case and spaces", () => {
    expect(resolveFlag("ENABLE_MAINNET", "true").value).toBe("true");
    expect(resolveFlag("ENABLE_MAINNET", " TRUE ").value).toBe("true");
    expect(resolveFlag("ENABLE_MAINNET", "False").value).toBe("false");
  });
  it("refuses anything else, so a typo cannot silently pick a network", () => {
    for (const bad of ["yes", "1", "on", "ture", "mainnet", "true,false"]) expect(() => resolveFlag("ENABLE_MAINNET", bad)).toThrow(/must be "true" or "false"/);
  });
  it("refuses Launchpad Mainnet without Mainnet", () => {
    expect(() => resolveMainnetFlags({ RAW_LAUNCHPAD_MAINNET: "true" })).toThrow(/ENABLE_MAINNET/);
    expect(resolveMainnetFlags({ RAW_ENABLE_MAINNET: "true", RAW_LAUNCHPAD_MAINNET: "true" }).launchpad.value).toBe("true");
    expect(resolveMainnetFlags({}).mainnet.value).toBe("false");
  });
  it("CLI prints exports and fails with a non-zero exit on bad input", () => {
    const run = (env: Record<string, string>) => execFileSync("node", ["scripts/resolve-mainnet-flags.mjs"], { env: { PATH: process.env.PATH ?? "", ...env } as unknown as NodeJS.ProcessEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    expect(run({})).toContain("export NEXT_PUBLIC_ENABLE_MAINNET=false");
    expect(run({ RAW_ENABLE_MAINNET: "true" })).toContain("export NEXT_PUBLIC_ENABLE_MAINNET=true");
    expect(() => run({ RAW_ENABLE_MAINNET: "yes" })).toThrow();
  });
});

describe("deploy workflow guards", () => {
  const wf = readFileSync(".github/workflows/deploy-cloudflare.yml", "utf8");
  it("never falls back to true for a Mainnet switch", () => {
    expect(wf).not.toMatch(/ENABLE_MAINNET\s*\|\|\s*'true'/);
    expect(wf).not.toMatch(/LAUNCHPAD_MAINNET\s*\|\|\s*'true'/);
    expect(wf).not.toMatch(/NEXT_PUBLIC_ENABLE_MAINNET:\s*\$\{\{/);
  });
  it("resolves the switches with the strict script before building", () => {
    const at = wf.indexOf("node scripts/resolve-mainnet-flags.mjs");
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(wf.indexOf("npm run cf:deploy"));
  });
  it("ships Mainnet off in the checked-in Worker config", () => {
    expect(readFileSync("wrangler.jsonc", "utf8")).toMatch(/"NEXT_PUBLIC_ENABLE_MAINNET":\s*"false"/);
  });
});
