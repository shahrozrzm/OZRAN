import { describe, expect, it } from "vitest";
import { READ_RETRY_DELAYS_MS, notRateLimited, readWithRetry } from "@/lib/client/read-retry";

// BUG-021: a failed wallet balance read is tried again, at most 3 more times, then given up.
function reader(failures: number, error: unknown = new Error("502 Bad Gateway")) {
  let calls = 0;
  return { read: async () => { calls++; if (calls <= failures) throw error; return 7n; }, calls: () => calls };
}
function sleeper() {
  const waits: number[] = [];
  return { sleep: async (ms: number) => { waits.push(ms); }, waits };
}

describe("readWithRetry", () => {
  it("returns the first good read without waiting", async () => {
    const r = reader(0), s = sleeper();
    expect(await readWithRetry(r.read, { sleep: s.sleep })).toEqual({ ok: true, value: 7n });
    expect(r.calls()).toBe(1);
    expect(s.waits).toEqual([]);
  });

  it("a read that fails and then works gives the value, with growing pauses", async () => {
    const r = reader(2), s = sleeper();
    expect(await readWithRetry(r.read, { sleep: s.sleep })).toEqual({ ok: true, value: 7n });
    expect(r.calls()).toBe(3);
    expect(s.waits).toEqual([1000, 2000]);
  });

  it("gives up after 3 extra reads", async () => {
    const r = reader(99), s = sleeper();
    expect(await readWithRetry(r.read, { sleep: s.sleep })).toEqual({ ok: false });
    expect(r.calls()).toBe(1 + READ_RETRY_DELAYS_MS.length);
    expect(READ_RETRY_DELAYS_MS.length).toBeLessThanOrEqual(3);
    expect(s.waits).toEqual([1000, 2000, 4000]);
  });

  it("does not retry an error that is not retryable (the RPC client already retried a 429)", async () => {
    const r = reader(99, new Error("failed to get balance: Error: 429 Too Many Requests: {}")), s = sleeper();
    expect(await readWithRetry(r.read, { sleep: s.sleep, retryable: notRateLimited })).toEqual({ ok: false });
    expect(r.calls()).toBe(1);
  });

  it("stops once the result is no longer wanted", async () => {
    let stopped = false;
    const r = reader(99), s = { sleep: async () => { stopped = true; } };
    expect(await readWithRetry(r.read, { sleep: s.sleep, stopped: () => stopped })).toEqual({ ok: false });
    expect(r.calls()).toBe(1);
  });
});

describe("notRateLimited", () => {
  it("tells a 429 from other failures", () => {
    expect(notRateLimited(new Error("429 Too Many Requests: slow down"))).toBe(false);
    expect(notRateLimited(new Error("502 Bad Gateway: upstream"))).toBe(true);
    expect(notRateLimited(new TypeError("Failed to fetch"))).toBe(true);
    expect(notRateLimited("boom")).toBe(true);
  });
});
