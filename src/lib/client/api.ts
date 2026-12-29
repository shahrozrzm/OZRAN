"use client";

export class ClientApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

/**
 * Optional translator for generic API errors (sign-in required, not found, rate limited, ...), keyed by error code.
 * Registered by <ApiErrorLocalizer> inside the intl provider; returns undefined to keep the server's message.
 */
type ErrorTranslator = (code: string, message: string, details: unknown, status: number) => string | undefined;
let translateError: ErrorTranslator | null = null;
export function setApiErrorTranslator(fn: ErrorTranslator | null) {
  translateError = fn;
}
function localized(status: number, code: string, message: string, details?: unknown) {
  try {
    return translateError?.(code, message, details, status) ?? message;
  } catch {
    return message;
  }
}

/** The error the server gives when a market data provider refuses, for a provider this browser asked itself. */
export const upstreamError = (provider: string, why: string) =>
  new ClientApiError(502, "UPSTREAM_ERROR", localized(502, "UPSTREAM_ERROR", `${provider} is unavailable (${why})`, { provider }), { provider });

/** Typed fetch for OZRAN's `{ ok, data | error }` envelope. */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      credentials: "same-origin",
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new ClientApiError(0, "NETWORK", localized(0, "NETWORK", "Network error. Check your connection and try again."));
  }
  let body: { ok: boolean; data?: T; error?: { code: string; message: string; details?: unknown } } | null = null;
  try {
    body = await res.json();
  } catch {
    throw new ClientApiError(res.status, "BAD_RESPONSE", localized(res.status, "BAD_RESPONSE", `Unexpected response (${res.status})`));
  }
  if (!res.ok || !body?.ok) {
    const code = body?.error?.code ?? "ERROR";
    throw new ClientApiError(res.status, code, localized(res.status, code, body?.error?.message ?? `Request failed (${res.status})`, body?.error?.details), body?.error?.details);
  }
  return body.data as T;
}
