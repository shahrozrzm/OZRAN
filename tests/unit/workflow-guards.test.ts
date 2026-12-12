import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const wf = readFileSync(".github/workflows/launchpad-devnet.yml", "utf8");

describe("Launchpad Devnet workflow triggers", () => {
  it("deploys on program code changes but not on documentation edits", () => {
    const paths = wf.match(/^\s*paths:\s*(\[.*\])/m)?.[1];
    expect(paths).toBeDefined();
    const list = JSON.parse(paths!) as string[];
    expect(list).toContain("programs/**");
    expect(list).toContain("!programs/**/*.md");
    expect(list.indexOf("!programs/**/*.md")).toBeGreaterThan(list.indexOf("programs/**"));
  });

  it("targets Devnet only", () => {
    expect(wf).toContain("https://api.devnet.solana.com");
    expect(wf).not.toMatch(/mainnet-beta/);
  });

  it("does not redeploy (or spend Devnet SOL) when the chain already runs this build", () => {
    const deploy = wf.slice(wf.indexOf("- name: Deploy to Devnet"), wf.indexOf("- name: Deployed program equals this build"));
    const skip = deploy.indexOf('[ "$ONCHAIN" = "$BUILT_HASH" ]');
    expect(skip).toBeGreaterThan(0);
    expect(skip).toBeLessThan(deploy.indexOf("solana program extend"));
    expect(skip).toBeLessThan(deploy.indexOf("solana program deploy"));
  });

  it("checks the deployer balance before extending or deploying", () => {
    const deploy = wf.slice(wf.indexOf("- name: Deploy to Devnet"));
    expect(deploy.indexOf("SKIP_DEPLOY=1")).toBeLessThan(deploy.indexOf("solana program extend"));
  });
});
