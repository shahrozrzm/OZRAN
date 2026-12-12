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
});
