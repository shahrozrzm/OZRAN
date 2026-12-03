import type { ProviderId } from "./types";
import { markHealth } from "./health";

export class ProviderError extends Error {
  constructor(public provider: ProviderId, public status: number, message: string) {
    super(message);
  }
}

export async function fetchJson<T>(provider: ProviderId, url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const { timeoutMs = 10_000, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs), headers: { Accept: "application/json", ...rest.headers } });
  } catch (e) {
    const msg = (e as Error).name === "TimeoutError" ? "timeout" : (e as Error).message;
    markHealth(provider, false, msg);
    throw new ProviderError(provider, 0, msg);
  }
  if (!res.ok) {
    // 4xx (other than 429) means the request was rejected (e.g. no route), not that the provider is down.
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      const body = (await res.json().catch(() => null)) as { error?: string; message?: string; errorCode?: string } | null;
      markHealth(provider, true, null);
      throw new ProviderError(provider, res.status, body?.error ?? body?.message ?? body?.errorCode ?? `HTTP ${res.status}`);
    }
    const msg = res.status === 429 ? "rate limited" : `HTTP ${res.status}`;
    markHealth(provider, false, msg);
    throw new ProviderError(provider, res.status, msg);
  }
  markHealth(provider, true, null);
  return (await res.json()) as T;
}
