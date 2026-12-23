"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { isIdle, onResume } from "./activity";
import { scaleRefresh, usePrefsOptional } from "@/components/providers/preferences-provider";

/** Minimal data hook with loading/error/refresh and optional polling (paused while nobody uses the tab, see activity.ts). */
export function useApi<T>(path: string | null, opts: { refreshMs?: number; /** Keep polling while the tab is hidden (used by the copy bot). */ background?: boolean } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState<boolean>(!!path);
  const reqId = useRef(0);
  const { refreshRate } = usePrefsOptional();
  const every = scaleRefresh(opts.refreshMs, refreshRate);

  const load = useCallback(async (silent = false) => {
    if (!path) return;
    const id = ++reqId.current;
    if (!silent) setLoading(true);
    try {
      const d = await api<T>(path);
      if (id === reqId.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (id === reqId.current) setError(e as Error);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    if (!path) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- data-fetching hook: state mirrors the remote resource for the current path
      setData(null);
      setLoading(false);
      return;
    }
    void load();
    if (!every) return;
    const t = setInterval(() => {
      if (opts.background || (document.visibilityState === "visible" && !isIdle())) void load(true);
    }, every);
    const off = opts.background ? undefined : onResume(() => void load(true));
    return () => { clearInterval(t); off?.(); };
  }, [path, load, every, opts.background]);

  return { data, error, loading, refresh: () => load(), setData };
}
