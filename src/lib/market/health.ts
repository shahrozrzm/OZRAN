import type { ProviderHealth, ProviderId } from "./types";

const state = new Map<ProviderId, { ok: boolean; lastError: string | null; at: number }>();

export function markHealth(id: ProviderId, ok: boolean, err: string | null) {
  state.set(id, { ok, lastError: err, at: Date.now() });
}

export function getHealth(id: ProviderId, configured: boolean, note?: string): ProviderHealth {
  const s = state.get(id);
  return { id, configured, ok: s ? s.ok : null, lastError: s?.lastError ?? null, lastCheckedAt: s ? new Date(s.at).toISOString() : null, note };
}
