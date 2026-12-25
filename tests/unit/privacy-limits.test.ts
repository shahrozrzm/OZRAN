/** CR-10: when the daily part of the retention runs, and that the permanent log does not take email addresses. */
import { describe, expect, it, vi } from "vitest";
import { maskEmail } from "@/lib/errors/scrub";
import { MONITOR_SLOT } from "@/lib/server/cron-plan";
import { inSlot } from "@/lib/server/db-wake";

vi.mock("@/lib/server/db", () => ({ db: {} }));
const { PRIVACY, privacyDue } = await import("@/lib/server/retention");

describe("daily privacy step", () => {
  it("is due in exactly one of the monitor's own slots a day", () => {
    const day = Date.UTC(2027, 0, 5);
    const slots = Array.from({ length: 1440 }, (_, m) => day + m * 60_000).filter((at) => inSlot(MONITOR_SLOT, at));
    expect(slots.length).toBe(48);
    expect(slots.filter((at) => privacyDue(new Date(at))).map((at) => new Date(at).toISOString().slice(11, 16))).toEqual(["03:31"]);
  });
  it("removes a session at most 90 days after its last use (sessions live 30 days)", () => {
    expect(30 + PRIVACY.sessionAfterExpiryDays).toBe(PRIVACY.loginDays);
  });
});

describe("email addresses in the audit log", () => {
  it("are shortened, wallets and other text are not", () => {
    expect(maskEmail("someone@example.com")).toBe("so…@example.com");
    expect(maskEmail("a@example.com")).toBe("a…@example.com");
    expect(maskEmail("So11111111111111111111111111111111111111112")).toBe("So11111111111111111111111111111111111111112");
    expect(maskEmail("two words@x")).toBe("two words@x");
  });
});
