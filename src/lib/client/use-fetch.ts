"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "./api";
import { isIdle, onResume } from "./activity";
import { fetchScope } from "./fetch-scope";
import { withUpstreamRetry } from "./upstream-retry";
import { scaleRefresh, usePrefsOptional } from "@/components/providers/preferences-provider";

/**
 * Minimal data hook with loading/error/refresh and optional polling (paused while nobody uses the tab, see activity.ts).
 *
 * `error` means there is nothing to show for this address. When a refresh fails while its data is on screen, the data
 * stays (a lost request must not take a page, or a half-filled form, away: BUG-031) and `stale` holds the failure.
 */
export function useApi<T>(path: string | null, opts: { refreshMs?: number; /** Keep polling while the tab is hidden (used by the copy bot). */ background?: boolean } = {}) {
  const [held, setHeld] = useState<{ path: string; data: T } | null>(null);
  const [failed, setFailed] = useState<{ path: string; error: Error } | null>(null);
  const [busy, setBusy] = useState<boolean>(!!path);
  const reqId = useRef(0);
  const heldPath = useRef<string | null>(null);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const { refreshRate } = usePrefsOptional();
  const every = scaleRefresh(opts.refreshMs, refreshRate);

  const load = useCallback(async (silent = false) => {
    if (!path) return;
    const id = ++reqId.current;
    if (!silent) setBusy(true);
    try {
      // With data on screen the next refresh is soon enough.
      const d = await withUpstreamRetry(path, () => api<T>(path), () => !mounted.current || id !== reqId.current || heldPath.current === path);
      if (id === reqId.current) {
        heldPath.current = path;
        setHeld({ path, data: d });
        setFailed(null);
      }
    } catch (e) {
      if (id === reqId.current) {
        setFailed({ path, error: e as Error });
        // The data stays on screen, so a refresh the person asked for says that it failed.
        if (!silent && heldPath.current === path) toast.error((e as Error).message);
      }
    } finally {
      if (id === reqId.current) setBusy(false);
    }
  }, [path]);

  useEffect(() => {
    if (!path) {
      reqId.current++; // an answer still on its way belongs to someone who has signed out
      heldPath.current = null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- data-fetching hook: state mirrors the remote resource for the current path
      setHeld(null);
      setFailed(null);
      setBusy(false);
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

  const setData = useCallback((next: T | null | ((d: T | null) => T | null)) => {
    setHeld((h) => {
      const d = typeof next === "function" ? (next as (d: T | null) => T | null)(h?.data ?? null) : next;
      return d === null || !path ? null : { path, data: d };
    });
  }, [path]);

  const data = held && path && fetchScope(held.path) === fetchScope(path) ? held.data : null;
  const failure = failed && failed.path === path ? failed.error : null;
  const current = data !== null && held?.path === path;
  return {
    data,
    error: current ? null : failure,
    stale: current ? failure : null,
    // The first render for a new address comes before its request starts; it is loading all the same.
    loading: busy || (!!path && !current && !failure),
    refresh: () => load(),
    setData,
  };
}
