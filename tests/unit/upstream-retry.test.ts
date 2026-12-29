/** BUG-019: a market list whose provider refused a short burst is asked again before the page shows an error. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ClientApiError } from "@/lib/client/api";
import { __setUpstreamPause, withUpstreamRetry } from "@/lib/client/upstream-retry";

const refused = () => new ClientApiError(502, "UPSTREAM_ERROR", "jupiter is unavailable (rate limited)");
const PATH = "/api/market/tokens?category=top";
const never = () => false;
let pauses: number[] = [];
beforeEach(() => { pauses = []; __setUpstreamPause(async (ms) => { pauses.push(ms); }); });

describe("withUpstreamRetry", () => {
  it("returns the answer of a later try", async () => {
    const read = vi.fn().mockRejectedValueOnce(refused()).mockRejectedValueOnce(refused()).mockResolvedValue("list");
    await expect(withUpstreamRetry(PATH, read, never)).resolves.toBe("list");
    expect(read).toHaveBeenCalledTimes(3);
    expect(pauses[0]).toBeGreaterThanOrEqual(2_000);
    expect(pauses[1]).toBeLessThan(8_500);
  });
  it("reports the refusal after three tries", async () => {
    const read = vi.fn().mockImplementation(async () => { throw refused(); });
    await expect(withUpstreamRetry(PATH, read, never)).rejects.toMatchObject({ code: "UPSTREAM_ERROR" });
    expect(read).toHaveBeenCalledTimes(3);
  });
  it.each([
    ["another part of the site", "/api/launchpad/sales", refused()],
    ["the chart, which has its own second source", "/api/market/chart/x?tf=1h", refused()],
    ["the trades, likewise", "/api/market/trades/x", refused()],
    ["our own rate limit", PATH, new ClientApiError(429, "RATE_LIMITED", "slow down")],
    ["a wrong request", PATH, new ClientApiError(400, "BAD_REQUEST", "no")],
    ["no network", PATH, new ClientApiError(0, "NETWORK", "offline")],
  ])("shows it at once: %s", async (_n, path, error) => {
    const read = vi.fn().mockRejectedValue(error);
    await expect(withUpstreamRetry(path, read, never)).rejects.toBe(error);
    expect(read).toHaveBeenCalledTimes(1);
  });
  it("does not ask again for a page that was left, also when it is left during the pause", async () => {
    const read = vi.fn().mockImplementation(async () => { throw refused(); });
    await expect(withUpstreamRetry(PATH, read, () => true)).rejects.toThrow();
    expect(read).toHaveBeenCalledTimes(1);
    let left = false;
    __setUpstreamPause(async () => { left = true; });
    await expect(withUpstreamRetry(PATH, read, () => left)).rejects.toThrow();
    expect(read).toHaveBeenCalledTimes(2);
  });
});
