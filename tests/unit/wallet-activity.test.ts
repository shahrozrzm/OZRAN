import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const rpc = vi.fn();
const notify = vi.fn();
const rows = [
  { id: "1", userId: "u1", address: "busy", label: "A", lastSignature: "old" },
  { id: "2", userId: "u2", address: "busy", label: "B", lastSignature: "old" },
  { id: "3", userId: "u3", address: "busy", label: "C", lastSignature: null },
  { id: "4", userId: "u4", address: "broken", label: "D", lastSignature: "old" },
];
vi.mock("@/lib/server/rpc", () => ({ rpc: (...a: unknown[]) => rpc(...a) }));
vi.mock("@/lib/server/notify", () => ({ notify: (...a: unknown[]) => notify(...a) }));
vi.mock("@/lib/server/db", () => ({ db: { watchedWallet: { findMany: async () => rows, update: vi.fn(), updateMany: async () => ({ count: 1 }) } } }));

describe("watched wallet activity", () => {
  beforeEach(() => { rpc.mockReset(); notify.mockReset(); vi.spyOn(console, "error").mockImplementation(() => {}); });
  it("asks the network once per address and still tells every watcher", async () => {
    rpc.mockImplementation(async (_n: string, _m: string, [address]: [string]) => {
      if (address === "broken") throw new Error("rate limit");
      return [{ signature: "new", err: null }, { signature: "old", err: null }];
    });
    const { checkWalletActivity } = await import("@/lib/alerts/wallets");
    const r = await checkWalletActivity();
    expect(rpc).toHaveBeenCalledTimes(2);
    // u3 has no baseline yet, and one failing address does not stop the others.
    expect(notify.mock.calls.map((c) => c[0]).sort()).toEqual(["u1", "u2"]);
    expect(r).toEqual({ checked: 4, fired: 2 });
  });
});
