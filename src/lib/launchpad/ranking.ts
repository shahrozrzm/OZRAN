/**
 * Launchpad discovery: transparent sorting, filters, search and pagination over indexed curves. Pure and unit-tested.
 *
 * Rules shown to users (RANKING_CRITERIA): popularity (volume, traders) is ranked separately from safety signals,
 * which are only displayed next to each item and never change its position. Sponsored placements are never part of
 * a ranked list; they are returned separately and always labelled.
 */
import type { CurvePhase } from "./curve-phase";

export type RankTab = "trending" | "new" | "graduating" | "graduated" | "traders";
export const RANK_TABS: RankTab[] = ["trending", "new", "graduating", "graduated", "traders"];
export type RankWindow = "1h" | "24h" | "7d";

export type RankItem = {
  address: string; mint: string; name: string | null; symbol: string | null; imageUrl: string | null; creator: string;
  phase: CurvePhase; progressBps: number; createdAt: number; migratedAt: number | null; lpMode: "burn" | "lock";
  volumeSol: number; trades: number; traders: number; projectStatus: string | null; protectionActive: boolean;
};

/** What each tab sorts by, in order (ties fall through to the next key, then address for a stable order). */
export const RANKING_CRITERIA: Record<RankTab, string[]> = {
  trending: ["volumeSol", "traders", "createdAt"],
  new: ["createdAt"],
  graduating: ["progressBps", "volumeSol"],
  graduated: ["migratedAt"],
  traders: ["traders", "volumeSol"],
};

const TAB_FILTER: Record<RankTab, (i: RankItem) => boolean> = {
  trending: (i) => i.phase === "ACTIVE" && i.trades > 0,
  new: (i) => i.phase === "ACTIVE",
  graduating: (i) => i.phase === "ACTIVE",
  graduated: (i) => i.phase !== "ACTIVE",
  traders: (i) => i.traders > 0,
};

export type RankFilter = { q?: string; lpMode?: "burn" | "lock"; reviewedOnly?: boolean; protectedOnly?: boolean };

export function matches(i: RankItem, f: RankFilter) {
  if (f.lpMode && i.lpMode !== f.lpMode) return false;
  if (f.reviewedOnly && i.projectStatus !== "APPROVED") return false;
  if (f.protectedOnly && !i.protectionActive) return false;
  const q = f.q?.trim().toLowerCase();
  if (q) {
    const hay = [i.name, i.symbol, i.mint, i.address, i.creator].filter(Boolean).map((x) => x!.toLowerCase());
    if (!hay.some((h) => h.includes(q))) return false;
  }
  return true;
}

export function rank(items: readonly RankItem[], tab: RankTab, f: RankFilter = {}) {
  const keys = RANKING_CRITERIA[tab] as (keyof RankItem)[];
  return items.filter(TAB_FILTER[tab]).filter((i) => matches(i, f)).sort((a, b) => {
    for (const k of keys) {
      const d = Number(b[k] ?? 0) - Number(a[k] ?? 0);
      if (d) return d;
    }
    return a.address < b.address ? -1 : a.address > b.address ? 1 : 0;
  });
}

export function paginate<T>(items: readonly T[], page: number, pageSize: number) {
  const size = Math.max(1, Math.min(50, Math.floor(pageSize) || 20));
  const pages = Math.max(1, Math.ceil(items.length / size));
  const p = Math.max(1, Math.min(pages, Math.floor(page) || 1));
  return { items: items.slice((p - 1) * size, p * size), page: p, pages, total: items.length, pageSize: size };
}
