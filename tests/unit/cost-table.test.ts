/** CR-09: the price a person sees before creating a token is complete: every line, the total, and dollars on Mainnet. */
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { render } from "../stubs/render";

const price = vi.hoisted(() => ({ usd: undefined as number | undefined, asked: [] as (string | null)[] }));
vi.mock("@/lib/client/use-fetch", () => ({
  useApi: (path: string | null) => { price.asked.push(path); return { data: path && price.usd ? { prices: { So11111111111111111111111111111111111111112: { usdPrice: price.usd } } } : null }; },
}));
const { CostTable } = await import("@/components/tokens/cost-table");

// The network's deposits for a standard token today: mint, token account, details at Metaplex.
const RENT = 540_750 + 754_475 + 1_892_625;
const table = (props: Partial<Parameters<typeof CostTable>[0]> = {}, locale: "en" | "fa" = "en") =>
  render(createElement(CostTable, { rent: RENT, feeLamports: 50_000_000n, program: "SPL_TOKEN", network: "devnet", ...props }), locale);

describe("cost of a new token", () => {
  it("lists every line and adds them up (standard token)", () => {
    const { cell, html } = table();
    expect(["rent", "network", "metaplex", "platform", "total"].map((k) => cell(`cost-${k}`))).toEqual(["0.003188 SOL", "0.000010 SOL", "0.010000 SOL", "0.050000 SOL", "0.063198 SOL"]);
    expect(html).toContain("Devnet SOL is free test money");
    expect(cell("cost-usd")).toBeUndefined();
    expect(price.asked.at(-1)).toBeNull(); // no price is asked for on the test network
  });
  it("has no Metaplex line for a Token-2022 token", () => {
    const { cell } = table({ program: "TOKEN_2022", rent: 2_200_000 });
    expect(cell("cost-metaplex")).toBeUndefined();
    expect(cell("cost-total")).toBe("0.052210 SOL");
  });
  it("shows dollars on Mainnet only when there is a price, and no invented one otherwise", () => {
    price.usd = 200;
    const { cell, html } = table({ network: "mainnet" });
    expect(cell("cost-usd")).toBe("$12.64");
    expect(html).not.toContain("free test money");
    price.usd = undefined;
    expect(table({ network: "mainnet" }).cell("cost-usd")).toBeUndefined();
  });
  it("shows no total before the deposits and OZRAN's fee are known, and says so when there is no OZRAN fee", () => {
    expect(table({ rent: null }).cell("cost-total")).toBe("…");
    const unread = table({ feeLamports: null, network: "mainnet" });
    expect([unread.cell("cost-platform"), unread.cell("cost-total"), unread.cell("cost-usd")]).toEqual(["…", "…", undefined]); // not known is not "None"
    const free = table({ feeLamports: 0n });
    expect(free.cell("cost-platform")).toBe("None");
    expect(free.cell("cost-total")).toBe("0.013198 SOL");
  });
  it("writes the numbers in the reader's language", () => {
    expect(table({}, "fa").cell("cost-total")).toBe("۰٫۰۶۳۱۹۸ SOL");
  });
});
