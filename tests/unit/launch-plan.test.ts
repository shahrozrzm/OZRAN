import { describe, expect, it } from "vitest";
import { TEMPLATES, TEMPLATE_IDS, parseSavedWizard, planLaunch, type LaunchForm } from "@/lib/launchpad/launch-plan";
import { analyzeLaunch, type IntelInput } from "@/lib/launchpad/launch-intel";

const now = 1_800_000_000;
const supply = 1_000_000_000n * 10n ** 6n; // 1B tokens, 6 decimals
const input = { balance: supply, supply, decimals: 6, platformFeeBps: 100, now };

function plan(f: LaunchForm, p = input) {
  const r = planLaunch(f, p);
  if ("error" in r) throw new Error(r.error);
  return r;
}

describe("launch templates", () => {
  it.each(TEMPLATE_IDS)("%s produces arguments the program accepts", (id) => {
    const r = plan(TEMPLATES[id]);
    expect(r.err).toBeNull();
    expect(r.overBalance).toBe(false);
    expect(r.args.creatorFeeBps).toBeLessThanOrEqual(100);
  });

  it("the fair template keeps almost nothing back; the vesting template keeps a team share to lock", () => {
    expect(Number((plan(TEMPLATES.fair).retained * 100n) / supply)).toBeLessThan(5);
    expect(Number((plan(TEMPLATES.vesting).retained * 100n) / supply)).toBeGreaterThan(10);
  });

  it("only fills form fields; the derived arguments follow the visible values", () => {
    const f = { ...TEMPLATES.community, creatorFeePct: "0.25" };
    expect(plan(f).args.creatorFeeBps).toBe(25);
    expect(plan(TEMPLATES.community).args.creatorFeeBps).toBe(50);
  });
});

describe("planLaunch", () => {
  it("puts curvePct of the wallet balance on the curve and keeps the remainder", () => {
    const r = plan({ ...TEMPLATES.beginner, curvePct: "50" });
    expect(r.args.curveSupply).toBe(supply / 2n);
    expect(r.deposit).toBe(r.args.curveSupply + r.args.migrationTokens);
    expect(r.retained).toBe(supply - r.deposit);
  });

  it("converts max sell and max wallet from percent of total supply", () => {
    const r = plan({ ...TEMPLATES.beginner, maxSellPct: "0.5", maxWalletPct: "2" });
    expect(r.args.maxSellTokens).toBe(supply / 200n);
    expect(r.args.maxWalletTokens).toBe(supply / 50n);
  });

  it("reports the program's own validation error, not a guess", () => {
    expect(plan({ ...TEMPLATES.beginner, reserve: "0.05" }).err).toBe("reserveTooSmall");
    expect(plan({ ...TEMPLATES.beginner, protectionMin: String(25 * 60) }).err).toBe("protectionTooLong");
    expect(plan({ ...TEMPLATES.beginner, lpMode: "lock", lockDays: "0" }).err).toBe("lpLockRange");
  });

  it("flags a deposit larger than the balance", () => {
    expect(plan({ ...TEMPLATES.beginner, curvePct: "100" }).overBalance).toBe(true);
  });

  it("returns zero instead of computing on empty input", () => {
    expect(planLaunch({ ...TEMPLATES.beginner, graduationSol: "" }, input)).toEqual({ error: "zero" });
  });
});

describe("parseSavedWizard", () => {
  it("restores a saved state", () => {
    const s = { v: 1, mint: "Mint111", template: "fair", mode: "advanced", step: "protection", form: { ...TEMPLATES.fair } };
    expect(parseSavedWizard(JSON.stringify(s))).toEqual(s);
  });
  it("drops malformed or unknown values", () => {
    const r = parseSavedWizard(JSON.stringify({ v: 1, template: "x", mode: "god", step: "pay", form: { curvePct: 5, lpMode: "rug", extra: "1" } }));
    expect(r?.template).toBe("beginner");
    expect(r?.mode).toBe("beginner");
    expect(r?.step).toBe("start");
    expect(r?.form.curvePct).toBe(TEMPLATES.beginner.curvePct);
    expect(r?.form.lpMode).toBe("burn");
    expect(r?.form).not.toHaveProperty("extra");
  });
  it("ignores junk", () => {
    expect(parseSavedWizard("{")).toBeNull();
    expect(parseSavedWizard(JSON.stringify({ v: 2 }))).toBeNull();
    expect(parseSavedWizard(null)).toBeNull();
  });
});

describe("analyzeLaunch", () => {
  function intel(f: LaunchForm, extra: Partial<IntelInput> = {}) {
    const r = plan(f);
    return analyzeLaunch({
      args: r.args, now, supply, walletBalance: supply, deposit: r.deposit, sold: r.sold, poolSol: r.poolSol,
      startPrice: r.startPrice, gradPrice: r.gradPrice, mintAuthority: null, freezeAuthority: null, classic: true,
      holders: [], creator: "me", ...extra,
    });
  }
  const ids = (r: ReturnType<typeof analyzeLaunch>) => Object.fromEntries(r.findings.map((x) => [x.id, x.level]));

  it("a launch with no protection at all is a risk", () => {
    const r = intel({ ...TEMPLATES.beginner, protectionMin: "0", protectionMaxBuy: "0", oneBuyPerSlot: false, maxBuy: "0", maxWalletPct: "0" });
    expect(ids(r).noProtection).toBe("risk");
    expect(ids(r).instantStart).toBe("caution");
  });

  it("measures what the creator keeps outside the curve", () => {
    const r = intel({ ...TEMPLATES.beginner, curvePct: "40" });
    const f = r.findings.find((x) => x.id === "creatorRetained")!;
    expect(f.level).toBe("risk");
    expect(Number(f.values.pct)).toBeGreaterThan(20);
  });

  it("burned LP is reported as good; a short lock as caution", () => {
    expect(ids(intel(TEMPLATES.beginner)).lpBurned).toBe("good");
    expect(ids(intel({ ...TEMPLATES.beginner, lpMode: "lock", lockDays: "30" })).lpLocked).toBe("caution");
    expect(ids(intel({ ...TEMPLATES.beginner, lpMode: "lock", lockDays: "365" })).lpLocked).toBe("info");
  });

  it("missing holder data is unavailable, never a pass", () => {
    const r = intel(TEMPLATES.beginner, { holders: null });
    expect(r.unavailable).toContain("holders");
    expect(r.findings.some((x) => x.id === "largeHolder")).toBe(false);
  });

  it("a large holder other than the creator is flagged", () => {
    const r = intel(TEMPLATES.beginner, { walletBalance: supply / 2n, holders: [{ owner: "me", amount: supply / 2n }, { owner: "whale", amount: supply / 4n }] });
    expect(ids(r).largeHolder).toBe("caution");
    expect(ids(r).heldElsewhere).toBe("caution");
  });

  it("mint authorities and Token-2022 are risks", () => {
    const r = intel(TEMPLATES.beginner, { mintAuthority: "x", freezeAuthority: "y", classic: false });
    expect(ids(r)).toMatchObject({ mintAuthority: "risk", freezeAuthority: "risk", token2022: "risk" });
  });

  it("sorts risks first and never emits a score", () => {
    const r = intel({ ...TEMPLATES.beginner, protectionMin: "0", oneBuyPerSlot: false, protectionMaxBuy: "0" });
    const order = r.findings.map((x) => x.level);
    expect(order.indexOf("risk")).toBeLessThan(order.lastIndexOf("good") === -1 ? Infinity : order.lastIndexOf("good"));
    expect(r).not.toHaveProperty("score");
  });
});
