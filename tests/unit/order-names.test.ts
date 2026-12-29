/** An order in the list says which tokens it is about, and pages beyond the first can be reached (BUG-137). */
import { createElement } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { render } from "../stubs/render";

vi.mock("server-only", () => ({}));
const market = vi.fn();
const known = vi.fn();
vi.mock("@/lib/market", () => ({ getTokensByIds: market }));
vi.mock("@/lib/server/known-mints", () => ({ knownMints: known }));
const { tokenNames } = await import("@/lib/server/token-names");
const { OrderPager, orderToken } = await import("@/components/trade/order-list-parts");

const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const FAKE = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
beforeEach(() => { market.mockReset().mockResolvedValue([]); known.mockReset().mockResolvedValue(new Map()); });

it("names what the market knows, asks our own list only for the rest, and never for SOL", async () => {
  market.mockResolvedValue([{ id: USDC, symbol: "USDC", verified: true }]);
  known.mockResolvedValue(new Map([[FAKE, { symbol: "USDC", decimals: 6 }]]));
  expect(await tokenNames([SOL, USDC, FAKE, USDC])).toEqual({ [SOL]: { symbol: "SOL", verified: true }, [USDC]: { symbol: "USDC", verified: true }, [FAKE]: { symbol: "USDC", verified: false } });
  expect(market).toHaveBeenCalledExactlyOnceWith([USDC, FAKE]);
  expect(known).toHaveBeenCalledExactlyOnceWith([FAKE]);
});

it("a list is shown without names when both are down", async () => {
  market.mockRejectedValue(new Error("busy"));
  known.mockRejectedValue(new Error("down"));
  expect(await tokenNames([SOL, USDC])).toEqual({ [SOL]: { symbol: "SOL", verified: true } });
  market.mockClear();
  await tokenNames([]);
  expect(market).not.toHaveBeenCalled();
});

it("shows the address of a token that only calls itself USDC", () => {
  const tokens = { [USDC]: { symbol: "USDC", verified: true }, [FAKE]: { symbol: "USDC", verified: false } };
  expect(orderToken(USDC, tokens)).toBe("USDC");
  expect(orderToken(FAKE, tokens)).toMatch(/^USDC \(9Wz.+WWM\)$/);
  expect(orderToken(SOL)).toMatch(/^So1.+112$/);
});

it("offers other pages only when there are any, and the way back from an empty last page", () => {
  const show = (page: number, pages: number) => render(createElement(OrderPager, { page, pages, onPage: () => {} }), "fa").html;
  expect(show(1, 1)).toBe("");
  expect(show(1, 0)).toBe("");
  expect(show(1, 3)).toContain("۱ / ۳");
  expect(show(1, 3).match(/disabled=""/g)).toHaveLength(1);
  expect(show(2, 1)).toContain("۲ / ۲");
});
