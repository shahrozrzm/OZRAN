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

/**
 * BUG-037: image registries refuse GitHub's shared runners at times ("Data limit exceeded", seen three times on
 * 2026-12-24 in the browser tests). The nightly backup must not be lost to that: it needs a second source and new tries.
 */
describe("the backup's restore test", () => {
  const text = readFileSync(".github/workflows/db-backup.yml", "utf8");
  it("downloads its scratch database from two sources, with several tries", () => {
    expect(text).toMatch(/for try in 1 2 3/);
    expect(text).toMatch(/for from in "public\.ecr\.aws\/docker\/library\/postgres" "postgres"/);
    expect(text).not.toMatch(/docker run[^\n]*"postgres:/); // no download hidden in a run without a retry
  });
});

describe("the Safari-engine tests", () => {
  it("run against a server that comes back when its bundler stops by itself (TEST-2)", () => {
    const wf = readFileSync(".github/workflows/browser-matrix.yml", "utf8");
    expect(wf).toMatch(/- browser: webkit\n\s+server: node scripts\/e2e-dev-server\.mjs\n/);
    expect(readFileSync("scripts/e2e-dev-server.mjs", "utf8")).toMatch(/\.on\("exit"[\s\S]+setTimeout\(start,/);
  });

  it("run as a guest unless somebody asks for signed-in accounts by hand", () => {
    const wf = readFileSync(".github/workflows/browser-matrix.yml", "utf8");
    expect(wf).toContain("E2E_GUEST: ${{ inputs.signed_in && '0' || '1' }}"); // a push has no inputs: guest
    expect(wf).toMatch(/signed_in:\n[\s\S]*?default: false/);
    const rule = /const ACCOUNT = \/(.+)\/;/.exec(readFileSync("playwright.config.ts", "utf8"))![1];
    for (const call of ["await signIn(request, context, baseURL!)", "await installFakePhantom(context)", "await routeFakePhantomDeeplinks(context)", 'INSERT INTO "Session" (id)']) expect(call).toMatch(new RegExp(rule));
  });
});
