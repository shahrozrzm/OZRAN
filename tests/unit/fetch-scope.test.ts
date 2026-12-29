import { describe, expect, it } from "vitest";
import { fetchScope } from "@/lib/client/fetch-scope";

/** Which old data may stay on screen while a new address loads (BUG-031). */
describe("fetchScope", () => {
  const same = (a: string, b: string) => fetchScope(a) === fetchScope(b);
  it("keeps the rows for another page, filter or sort of the same list", () => {
    expect(same("/api/market/tokens?page=1", "/api/market/tokens?page=2&sort=volume")).toBe(true);
    expect(same("/api/trade/limit/orders?wallet=A&status=open", "/api/trade/limit/orders?wallet=A&status=history")).toBe(true);
  });
  it("drops the data of another network, wallet, mint or thing", () => {
    expect(same("/api/portfolio?network=devnet", "/api/portfolio?network=mainnet")).toBe(false);
    expect(same("/api/launchpad/curve-config?network=devnet", "/api/launchpad/curve-config?network=mainnet")).toBe(false);
    expect(same("/api/trade/limit/orders?wallet=A", "/api/trade/limit/orders?wallet=B")).toBe(false);
    expect(same("/api/trade/history?mint=A", "/api/trade/history?mint=B")).toBe(false);
    expect(same("/api/market/token/A", "/api/market/token/B")).toBe(false);
  });
});
