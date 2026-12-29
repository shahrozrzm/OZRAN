import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RELEASES, ROADMAP, ROADMAP_CATEGORIES, ROADMAP_HIGHLIGHTS, ROADMAP_HISTORY, ROADMAP_REVIEWED, ROADMAP_STATUSES, roadmapCounts } from "@/lib/roadmap";

import { locales as LOCALES } from "@/i18n/routing";

describe("roadmap data", () => {
  it("has 28 unique items, each with an area, a date and one of the known statuses", () => {
    // A status may have no items (none is "blocked" since backups started working); the filter then shows its empty text.
    expect(ROADMAP).toHaveLength(28);
    expect(new Set(ROADMAP.map((i) => i.key)).size).toBe(28);
    for (const i of ROADMAP) { expect(ROADMAP_STATUSES, i.key).toContain(i.status); expect(i.since <= ROADMAP_REVIEWED, i.key).toBe(true); }
    for (const c of ROADMAP_CATEGORIES) expect(ROADMAP.some((i) => i.category === c), c).toBe(true);
    const counts = roadmapCounts();
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(28);
    expect(counts.completed).toBeLessThan(27);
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

  it("the history leads to the current statuses, newest first", () => {
    const byKey = Object.fromEntries(ROADMAP.map((i) => [i.key, i]));
    const latest = new Set<string>();
    for (const [n, h] of ROADMAP_HISTORY.entries()) {
      if (n) expect(h.date <= ROADMAP_HISTORY[n - 1].date).toBe(true);
      if (!latest.has(h.key)) expect(h).toMatchObject({ to: byKey[h.key].status, date: byKey[h.key].since });
      latest.add(h.key);
    }
  });

  it("lists releases newest first and links only commits that the public history has (BUG-151)", () => {
    // `main` begins on 2026-12-29: a link to an older commit would lead out of the repository's history.
    for (const [n, r] of RELEASES.entries()) {
      if (n) expect(r.date <= RELEASES[n - 1].date, r.key).toBe(true);
      if (r.date < "2026-12-29") expect(r.commit, r.key).toBeUndefined();
      else expect(r.commit, r.key).toMatch(/^[0-9a-f]{7}$/);
    }
    expect(new Set(RELEASES.map((r) => r.key)).size).toBe(RELEASES.length);
  });

  it("has every text in every locale", () => {
    for (const loc of LOCALES) {
      const r = JSON.parse(readFileSync(`src/messages/${loc}.json`, "utf8")).roadmap;
      for (const s of ROADMAP_STATUSES) { expect(r.status[s], `${loc} status.${s}`).toBeTruthy(); expect(r.statusHint[s]).toBeTruthy(); }
      for (const it of ROADMAP) for (const f of ["title", "description", "done", "remaining"]) expect(r.items[it.key]?.[f], `${loc} ${it.key}.${f}`).toBeTruthy();
      for (const c of ROADMAP_CATEGORIES) expect(r.category[c], `${loc} category.${c}`).toBeTruthy();
      for (const x of RELEASES) expect(r.releases[x.key], `${loc} releases.${x.key}`).toBeTruthy();
      for (const v of new Set(ROADMAP.flatMap((i) => i.verify))) expect(r.verify[v], `${loc} verify.${v}`).toBeTruthy();
    }
  });
});
