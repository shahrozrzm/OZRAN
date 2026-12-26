import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FORMER_SITE_HOSTS, signInHost, siteOrigin } from "@/lib/site-address";
import { OFFICIAL_LINKS } from "@/lib/site-content";
import { checkSameOrigin } from "@/lib/server/origin";

const NOW = "https://ozran.ir";
const FORMER = "https://ozran.nova-eb45ca.workers.dev";
/** What the settings name today: the former address, until ozran.ir is active (docs/DOMAIN.md). */
const LIVE = FORMER;
const FOREIGN = "https://evil.example";

vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
vi.mock("@/lib/server/db", () => ({ db: { tokenMetadata: { findUnique: vi.fn(async () => ({ name: "Test", symbol: "TST", image: "/api/uploads/a.png" })) } } }));

describe("the site's addresses", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("the sign-in message names the address the visitor is on, and never a foreign one", () => {
    expect(signInHost("ozran.ir", NOW)).toBe("ozran.ir");
    expect(signInHost(new URL(FORMER).host, NOW)).toBe(new URL(FORMER).host);
    for (const h of ["evil.example", "ozran.ir.evil.example", "nova-eb45ca.workers.dev", "x.ozran.nova-eb45ca.workers.dev", ""]) expect(signInHost(h, NOW), h).toBe("ozran.ir");
  });
  it("links back stay on the visitor's address, and never lead to a foreign one", () => {
    expect([siteOrigin("ozran.ir", `${NOW}/`), siteOrigin(new URL(FORMER).host, NOW), siteOrigin("evil.example", NOW)]).toEqual([NOW, FORMER, NOW]);
  });
  it("Google sends a visitor back to the address they started from: the sign-in cookie exists only there", async () => {
    for (const [k, v] of [["APP_URL", NOW], ["GOOGLE_CLIENT_ID", "id"], ["GOOGLE_CLIENT_SECRET", "secret"]]) vi.stubEnv(k, v);
    const { GET } = await import("@/app/api/auth/google/route");
    const back = async (site: string) => new URL((await GET(new NextRequest(`${site}/api/auth/google`))).headers.get("location")!).searchParams.get("redirect_uri");
    expect([await back(NOW), await back(FORMER), await back(FOREIGN)]).toEqual([NOW, FORMER, NOW].map((s) => `${s}/api/auth/google/callback`));
  });
  it("a token's file names its picture at the address it was asked from", async () => {
    vi.stubEnv("APP_URL", NOW);
    const { GET } = await import("@/app/api/tokens/metadata/[id]/route");
    const image = async (site: string) => (await (await GET(new Request(`${site}/api/tokens/metadata/x`), { params: Promise.resolve({ id: "c".repeat(25) }) })).json()).image;
    expect([await image(NOW), await image(FORMER), await image(FOREIGN)]).toEqual([NOW, FORMER, NOW].map((s) => `${s}/api/uploads/a.png`));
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
    expect([config.vars.APP_URL, config.vars.NEXT_PUBLIC_APP_URL, OFFICIAL_LINKS.website]).toEqual([LIVE, LIVE, LIVE]);
    expect(config.workers_dev).toBe(true);
    expect(FORMER_SITE_HOSTS).toEqual([new URL(FORMER).host]);
    for (const f of [".github/workflows/deploy-cloudflare.yml", ".github/workflows/db-backup.yml", "scripts/uptime-check.mjs"]) {
      expect(read(f), f).toContain(LIVE);
      expect(read(f), f).not.toContain(LIVE === FORMER ? NOW : FORMER);
    }
  });
});
