import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ROADMAP, ROADMAP_HIGHLIGHTS, ROADMAP_STATUSES, roadmapCounts } from "@/lib/roadmap";

const LOCALES = ["en", "fa", "ru", "zh", "es", "ar"];

describe("roadmap data", () => {
  it("has 24 unique categories, each with one of the seven statuses", () => {
    // A status may have no items (none is "blocked" since backups started working); the filter then shows its empty text.
    expect(ROADMAP).toHaveLength(24);
    expect(new Set(ROADMAP.map((i) => i.key)).size).toBe(24);
    for (const i of ROADMAP) expect(ROADMAP_STATUSES, i.key).toContain(i.status);
    const counts = roadmapCounts();
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(24);
    expect(counts.completed).toBeLessThan(24);
  });

  it("only depends on existing items, never on itself, and links docs that exist", () => {
    const keys = new Set(ROADMAP.map((i) => i.key));
    for (const it of ROADMAP) {
      for (const d of it.deps) { expect(keys.has(d), `${it.key} -> ${d}`).toBe(true); expect(d).not.toBe(it.key); }
      expect(it.verify.length, it.key).toBeGreaterThan(0);
      expect(it.docs.length, it.key).toBeGreaterThan(0);
      for (const doc of it.docs) expect(existsSync(`docs/${doc}`), doc).toBe(true);
    }
    for (const k of ROADMAP_HIGHLIGHTS) expect(keys.has(k)).toBe(true);
  });

  it("keeps honest guard rails: nothing on-chain is marked completed before an audit, Mainnet waits on the owner", () => {
    const byKey = Object.fromEntries(ROADMAP.map((i) => [i.key, i]));
    for (const k of ["curveProgram", "liquidityLock", "tradingVault", "launchProtection"]) expect(byKey[k].status).toBe("awaitingAudit");
    expect(byKey.externalAudit.status).toBe("awaitingOwner");
    expect(byKey.mainnet.status).toBe("awaitingOwner");
    expect(byKey.mainnet.deps).toEqual(expect.arrayContaining(["externalAudit", "backups"]));
  });

  it("has every text in all six locales", () => {
    for (const loc of LOCALES) {
      const r = JSON.parse(readFileSync(`src/messages/${loc}.json`, "utf8")).roadmap;
      for (const s of ROADMAP_STATUSES) { expect(r.status[s], `${loc} status.${s}`).toBeTruthy(); expect(r.statusHint[s]).toBeTruthy(); }
      for (const it of ROADMAP) for (const f of ["title", "description", "done", "remaining"]) expect(r.items[it.key]?.[f], `${loc} ${it.key}.${f}`).toBeTruthy();
      for (const v of new Set(ROADMAP.flatMap((i) => i.verify))) expect(r.verify[v], `${loc} verify.${v}`).toBeTruthy();
    }
  });
});
