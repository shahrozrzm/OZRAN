"use client";
import { useMemo } from "react";
import { useApi } from "./use-fetch";
import type { MarketToken } from "@/lib/market/types";

/** Assets that /api/market/batch takes in one request; a list holds up to 200. */
export const BATCH = 100;
type Res = { items: MarketToken[]; missing: string[] };

const pathOf = (ids: string[]) => (ids.length ? `/api/market/batch?ids=${ids.map(encodeURIComponent).join(",")}` : null);

/** Market data of a person's own list, in its order, with one or two requests. Only assets of this very list are returned. */
export function useMarketBatch(ids: string[], refreshMs = 60_000) {
  const a = useApi<Res>(pathOf(ids.slice(0, BATCH)), { refreshMs });
  const b = useApi<Res>(pathOf(ids.slice(BATCH, 2 * BATCH)), { refreshMs });
  const items = useMemo(() => {
    const found = new Map([...(a.data?.items ?? []), ...(b.data?.items ?? [])].map((t) => [t.id, t]));
    return ids.flatMap((id) => found.get(id) ?? []);
  }, [ids, a.data, b.data]);
  const missing = useMemo(() => {
    const none = new Set([...(a.data?.missing ?? []), ...(b.data?.missing ?? [])]);
    return ids.filter((id) => none.has(id));
  }, [ids, a.data, b.data]);
  const loading = a.loading || b.loading;
  return {
    items: items.length || (!loading && (a.data || b.data)) ? items : null,
    missing, loading, error: a.error ?? b.error,
    refresh: () => { if (a.error || !b.error) void a.refresh(); if (b.error || !a.error) void b.refresh(); },
  };
}
