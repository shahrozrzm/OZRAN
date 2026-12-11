/**
 * The full (cron) run waits for a webhook-triggered run that holds the network, instead of losing the minute; a
 * webhook run that finds the network busy just stops. The lease itself is mocked; no database, no network.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";

const lease = vi.hoisted(() => ({ busyTimes: 0, calls: 0 }));
vi.mock("@/lib/server/lease", () => ({
  withLease: vi.fn(async (name: string) => {
    lease.calls++;
    if (lease.calls <= lease.busyTimes) return { busy: true };
    return { busy: false, value: { network: name.split(":")[1], automations: 0, sent: 0, skipped: 0, failed: 0, confirmed: 0 } };
  }),
}));
vi.mock("@/lib/server/db", () => ({ db: {} }));

const saved = { n: process.env.COPY_AUTOMATION_NETWORKS, k: process.env.SWIG_EXECUTOR_KEY };
afterEach(() => {
  if (saved.n === undefined) delete process.env.COPY_AUTOMATION_NETWORKS; else process.env.COPY_AUTOMATION_NETWORKS = saved.n;
  if (saved.k === undefined) delete process.env.SWIG_EXECUTOR_KEY; else process.env.SWIG_EXECUTOR_KEY = saved.k;
  vi.useRealTimers();
});

describe("executor lease: cron waits, webhook does not", () => {
  const on = () => {
    process.env.COPY_AUTOMATION_NETWORKS = "devnet";
    process.env.SWIG_EXECUTOR_KEY = JSON.stringify(Array.from(Keypair.generate().secretKey));
  };

  it("the cron retries while a webhook run holds the network", async () => {
    on(); lease.calls = 0; lease.busyTimes = 2;
    vi.useFakeTimers();
    const { runCopyAutomation } = await import("@/lib/swig/executor");
    const p = runCopyAutomation();
    await vi.advanceTimersByTimeAsync(20_000);
    const r = await p as { runs: { busy?: true }[] };
    expect(lease.calls).toBe(3);
    expect(r.runs[0].busy).toBeUndefined();
  });

  it("gives up after about 30 s, reported as busy", async () => {
    on(); lease.calls = 0; lease.busyTimes = 100;
    vi.useFakeTimers();
    const { runCopyAutomation } = await import("@/lib/swig/executor");
    const p = runCopyAutomation();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await p).toMatchObject({ runs: [{ busy: true }] });
    expect(lease.calls).toBe(7);
  });

  it("a webhook run does not wait", async () => {
    on(); lease.calls = 0; lease.busyTimes = 100;
    const { runCopyAutomation } = await import("@/lib/swig/executor");
    expect(await runCopyAutomation(Date.now(), { network: "devnet", leaders: ["L"] })).toMatchObject({ runs: [{ busy: true }] });
    expect(lease.calls).toBe(1);
  });
});
