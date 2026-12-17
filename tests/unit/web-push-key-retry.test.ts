/**
 * BUG-013 regression: pushToUser cached the promise of the VAPID key import. When that import failed once (for any
 * reason), the rejected promise stayed cached for as long as the server instance lived and every later push failed
 * without trying again. Now a failed import is dropped and the next push imports the key again.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ importVapidKey: vi.fn(), findMany: vi.fn(async () => [] as unknown[]) }));
vi.mock("@/lib/push/vapid", () => ({ importVapidKey: m.importVapidKey, isAllowedPushEndpoint: () => true, vapidAuthorization: vi.fn() }));
vi.mock("@/lib/server/db", () => ({ db: { pushSubscription: { findMany: m.findMany } } }));
vi.mock("@/lib/env", () => ({ serverEnv: () => ({ vapidPublicKey: "PUB", vapidPrivateKey: "PRIV", appUrl: "https://ozran.example" }) }));

describe("web push: a failed VAPID key import is retried", () => {
  beforeEach(() => { m.importVapidKey.mockReset(); m.findMany.mockClear(); });

  it("imports again on the next push after a failure, then keeps the good key", async () => {
    const { pushToUser } = await import("@/lib/server/web-push");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    m.importVapidKey.mockRejectedValueOnce(new Error("transient")).mockResolvedValue({} as CryptoKey);
    expect(await pushToUser("u1")).toEqual({ sent: 0 });
    expect(m.findMany).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 0));
    expect(await pushToUser("u1")).toEqual({ sent: 0 });
    expect(m.importVapidKey).toHaveBeenCalledTimes(2);
    expect(m.findMany).toHaveBeenCalledTimes(1);
    await pushToUser("u1");
    expect(m.importVapidKey).toHaveBeenCalledTimes(2);
    errors.mockRestore();
  });
});
