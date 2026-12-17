/**
 * Correlation id for API requests: a well-formed incoming x-request-id (from a proxy or client) is kept, otherwise a
 * new one is made. Middleware passes it to the route handler and echoes it on the response so logs and reports line up.
 * Edge-safe (no Node imports).
 */
export const REQUEST_ID_HEADER = "x-request-id";
const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

export function requestIdFor(given: string | null | undefined) {
  return given && REQUEST_ID.test(given) ? given : crypto.randomUUID();
}

/** Request id of the one request worker.ts sends through Next.js while the Worker starts (see /api/health). */
export const WORKER_WARMUP_REQUEST_ID = "worker-startup-warmup";
