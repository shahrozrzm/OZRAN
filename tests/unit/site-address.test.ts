import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FORMER_SITE_HOSTS, signInHost } from "@/lib/site-address";
import { OFFICIAL_LINKS } from "@/lib/site-content";
import { checkSameOrigin } from "@/lib/server/origin";

const NOW = "https://ozran.ir";
const FORMER = "https://ozran.nova-eb45ca.workers.dev";

describe("the site's addresses", () => {
  it("the sign-in message names the address the visitor is on, and never a foreign one", () => {
    expect(signInHost("ozran.ir", NOW)).toBe("ozran.ir");
    expect(signInHost(new URL(FORMER).host, NOW)).toBe(new URL(FORMER).host);
    for (const h of ["evil.example", "ozran.ir.evil.example", "nova-eb45ca.workers.dev", "x.ozran.nova-eb45ca.workers.dev", ""]) expect(signInHost(h, NOW), h).toBe("ozran.ir");
  });
  it("requests from both addresses are accepted on their own address, others are refused", () => {
    const from = (origin: string, to: string) => () => checkSameOrigin(new Headers({ origin }), () => to, NOW);
    expect(from(NOW, NOW)).not.toThrow();
    expect(from(FORMER, FORMER)).not.toThrow();
    expect(from("https://evil.example", NOW)).toThrow();
    expect(from("https://evil.example", FORMER)).toThrow();
    expect(from(FORMER, NOW)).toThrow();
  });
  it("every setting names the same address, and the former one stays on", () => {
    const read = (f: string) => readFileSync(f, "utf8");
    const config = JSON.parse(read("wrangler.jsonc").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n"));
    expect([config.vars.APP_URL, config.vars.NEXT_PUBLIC_APP_URL, OFFICIAL_LINKS.website]).toEqual([NOW, NOW, NOW]);
    expect(config.workers_dev).toBe(true);
    expect(FORMER_SITE_HOSTS).toEqual([new URL(FORMER).host]);
    for (const f of [".github/workflows/deploy-cloudflare.yml", ".github/workflows/db-backup.yml", "scripts/uptime-check.mjs"]) {
      expect(read(f), f).toContain(NOW);
      expect(read(f), f).not.toContain(FORMER);
    }
  });
});
