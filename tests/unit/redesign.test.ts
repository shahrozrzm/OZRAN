/** Pure parts behind the trading terminal, the help search and the grouped navigation. No network, no database. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { placeMarks, sma } from "@/lib/market/chart-tools";
import { marketOf } from "@/lib/trade/market-of";
import { searchHelp } from "@/lib/help-search";
import { NAV, NAV_GROUPS } from "@/components/shell/nav-config";
import { DOC_SLUGS } from "@/lib/docs";
import en from "@/messages/en.json";

const m = vi.hoisted(() => ({ trades: vi.fn(async () => ({ pool: "P", trades: [] })) }));
vi.mock("@/lib/server/token-trades", () => ({ tokenTrades: m.trades }));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
vi.mock("@/lib/market/cache", () => ({ sharedCached: (_k: string, _ms: number, f: () => unknown) => f() }));

const SOL = "So11111111111111111111111111111111111111112", USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const bars = [0, 60, 120, 180].map((time, i) => ({ time, close: i + 1 }));

describe("chart tools", () => {
  it("averages only full windows", () => {
    expect(sma(bars, 2)).toEqual([{ time: 60, value: 1.5 }, { time: 120, value: 2.5 }, { time: 180, value: 3.5 }]);
    expect(sma(bars, 5)).toEqual([]);
  });
  it("puts a trade on its own bar and drops trades outside the chart", () => {
    expect(placeMarks(bars, [{ time: 179, side: "sell" }, { time: 60, side: "buy" }, { time: 239, side: "buy" }, { time: 240, side: "buy" }, { time: -1, side: "sell" }]))
      .toEqual([{ time: 60, side: "buy" }, { time: 120, side: "sell" }, { time: 180, side: "buy" }]);
    expect(placeMarks(bars.slice(0, 1), [{ time: 0, side: "buy" }])).toEqual([]);
  });
});

it("shows the market of the coin that is not the payment side", () => {
  expect(marketOf(SOL, JUP)).toBe(JUP);
  expect(marketOf(JUP, USDC)).toBe(JUP);
  expect(marketOf(SOL, USDC)).toBe(SOL);
});

describe("help search", () => {
  const entries = [
    { href: "/a", title: "Fees", text: "What you pay to trade" }, { href: "/b", title: "Trading", text: "Swaps and fees" },
    { href: "/c", title: "كيف پول", text: "نگه‌داری" }, { href: "/d", title: "Récupération", text: "" },
  ];
  it("needs every word and lists title matches first", () => {
    expect(searchHelp(entries, "fees").map((e) => e.href)).toEqual(["/a", "/b"]);
    expect(searchHelp(entries, "fees swaps").map((e) => e.href)).toEqual(["/b"]);
    expect(searchHelp(entries, "f")).toEqual([]);
    expect(searchHelp(entries, "zzz")).toEqual([]);
  });
  it("ignores accents and Arabic or Persian letter variants", () => {
    expect(searchHelp(entries, "recuperation")).toHaveLength(1);
    expect(searchHelp(entries, "کیف")).toHaveLength(1);
    expect(searchHelp(entries, "نگه داری")).toHaveLength(1);
  });
});

it("every navigation item belongs to a group that has a name, and no item is lost", () => {
  expect(NAV).toHaveLength(18);
  for (const g of NAV_GROUPS) {
    expect(NAV.some((n) => n.group === g), g).toBe(true);
    if (g !== "main") expect((en.nav.groups as Record<string, string>)[g], g).toBeTruthy();
  }
});

it("every documentation page is in exactly one group", () => {
  expect([...DOC_SLUGS].sort()).toEqual(Object.keys(en.site.docs.pages).sort());
});

describe("GET /api/market/trades/[mint]", () => {
  beforeEach(() => m.trades.mockClear());
  const get = async (mint: string) => (await import("@/app/api/market/trades/[mint]/route")).GET(new NextRequest("http://localhost/x"), { params: Promise.resolve({ mint }) });
  it("refuses anything that is not an address, without asking the provider", async () => {
    expect((await get("..%2Fpools")).status).toBe(400);
    expect(m.trades).not.toHaveBeenCalled();
  });
  it("answers for an address", async () => {
    const r = await get(JUP);
    expect(r.status).toBe(200);
    expect(m.trades).toHaveBeenCalledWith(JUP);
  });
});

it("every action a person can see in their activity list has a name", () => {
  const files = execSync('grep -rlE "category: \\"(auth|user|tx)\\"" src/app src/lib', { encoding: "utf8" }).trim().split("\n");
  const names = en.profile.actions as Record<string, string>;
  const codes = files.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/action: "([a-z_.]+)",[^\n]{0,40}category: "(?:auth|user|tx)"/g)].map((x) => x[1]));
  expect(codes.length).toBeGreaterThan(20);
  for (const c of codes) expect(names[c.replace(/\./g, "_")], c).toBeTruthy();
});
