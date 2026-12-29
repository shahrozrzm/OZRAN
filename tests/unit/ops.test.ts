import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/db", () => ({ db: {} }));
import { formatAlert, shouldNotify } from "@/lib/ops/alerts";
import { normalize, SWITCHES } from "@/lib/ops/emergency";
import { programChange, treasuryDrop } from "@/lib/ops/monitor";

const SOL = 1_000_000_000n;
const H = 3_600_000;

describe("shouldNotify", () => {
  const now = Date.now();
  it("never sends info", () => expect(shouldNotify(null, "info", now)).toBe(false));
  it("sends a new or reopened alert", () => {
    expect(shouldNotify(null, "warning", now)).toBe(true);
    expect(shouldNotify({ status: "resolved", severity: "critical", notifiedAt: new Date(now) }, "warning", now)).toBe(true);
  });
  it("dedupes repeats of the same severity", () => {
    expect(shouldNotify({ status: "open", severity: "warning", notifiedAt: new Date(now - 10 * H) }, "warning", now)).toBe(false);
    expect(shouldNotify({ status: "acknowledged", severity: "critical", notifiedAt: new Date(now - 10 * H) }, "critical", now)).toBe(false);
  });
  it("sends on escalation", () => expect(shouldNotify({ status: "acknowledged", severity: "warning", notifiedAt: new Date(now) }, "critical", now)).toBe(true));
  it("re-sends an unacknowledged critical every 6 hours", () => {
    expect(shouldNotify({ status: "open", severity: "critical", notifiedAt: new Date(now - H) }, "critical", now)).toBe(false);
    expect(shouldNotify({ status: "open", severity: "critical", notifiedAt: new Date(now - 7 * H) }, "critical", now)).toBe(true);
  });
});

describe("formatAlert", () => {
  it("scrubs secrets and long addresses and links to the admin tab", () => {
    const text = formatAlert({ fingerprint: "x", severity: "critical", category: "security", title: "Leak Bearer abc.def.ghi", detail: "key 9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3 for ops@example.com" }, new Date("2026-01-01T00:00:00Z"), "https://ozran.example/");
    expect(text).toContain("🔴 OZRAN CRITICAL · security");
    expect(text).not.toContain("abc.def.ghi");
    expect(text).not.toContain("9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3");
    expect(text).not.toContain("ops@example.com");
    expect(text).toContain("https://ozran.example/app/admin?tab=ops");
  });
});

describe("treasuryDrop", () => {
  it("ignores growth, small and dust drops", () => {
    expect(treasuryDrop(10n * SOL, 12n * SOL)).toBeNull();
    expect(treasuryDrop(10n * SOL, 9n * SOL)).toBeNull(); // 10%
    expect(treasuryDrop(SOL, SOL / 2n + 1n)).toBeNull(); // ~50% but < 0.5 SOL
    expect(treasuryDrop(0n, 0n)).toBeNull();
  });
  it("warns at 20% and is critical at 50%", () => {
    expect(treasuryDrop(10n * SOL, 8n * SOL)).toEqual({ severity: "warning", pct: 20 });
    expect(treasuryDrop(10n * SOL, 4n * SOL)).toEqual({ severity: "critical", pct: 60 });
  });
});

describe("programChange", () => {
  const a = { authority: "AAA", slot: 100 };
  it("is silent on first sight and when nothing changed", () => {
    expect(programChange(undefined, a)).toBeNull();
    expect(programChange(a, { ...a })).toBeNull();
  });
  it("reports an authority change or a redeploy", () => {
    expect(programChange(a, { authority: null, slot: 100 })).toMatch(/immutable/);
    expect(programChange(a, { authority: "AAA", slot: 200 })).toMatch(/slot 200/);
  });
});

describe("emergency normalize", () => {
  it("defaults every switch to off and drops junk", () => {
    const s = normalize({ trading: { paused: true, reason: "x".repeat(500) }, uploads: { paused: "yes" }, withdrawals: { paused: true } });
    expect(Object.keys(s).sort()).toEqual([...SWITCHES].sort());
    expect(s.trading.paused).toBe(true);
    expect(s.trading.reason).toHaveLength(300);
    expect(s.uploads.paused).toBe(false);
    expect("withdrawals" in s).toBe(false);
    expect(normalize(null).tokenCreation.paused).toBe(false);
  });
});
