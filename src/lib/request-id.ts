/**
 * Correlation id for API requests: a well-formed incoming x-request-id (from a proxy or client) is kept, otherwise a
 * new one is made. Middleware passes it to the route handler and echoes it on the response so logs and reports line up.
 * Edge-safe (no Node imports).
 */
export const REQUEST_ID_HEADER = "x-request-id";
const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Request id of the GETs worker.ts sends through Next.js while the Worker starts (see isWorkerWarmup). */
export const WORKER_WARMUP_REQUEST_ID = "worker-startup-warmup";

export function requestIdFor(given: string | null | undefined) {
  // The warm-up id is reserved: a client that sends it gets a fresh id, like any malformed one.
  return given && given !== WORKER_WARMUP_REQUEST_ID && REQUEST_ID.test(given) ? given : crypto.randomUUID();
}

/**
 * Startup warm-up state (BUG-002). worker.ts imports this file separately from the Next.js bundle, so the state lives
 * on globalThis under a registry symbol, shared by both copies. `running` is true only while worker.ts's global scope
 * runs the warm-up, before the Worker can receive any request, so no client can ever be inside that window.
 */
const WARMUP = Symbol.for("ozran.worker-startup-warmup");
type WarmupState = { running: boolean; result?: string };
function warmupState(): WarmupState {
  const g = globalThis as unknown as Record<symbol, WarmupState | undefined>;
  return (g[WARMUP] ??= { running: false });
}

/** worker.ts: open the warm-up window before the first warm-up request, close it with the outcome (e.g. "5/5"). */
export function setWorkerWarmup(running: boolean, result?: string) {
  const state = warmupState();
  state.running = running;
  if (result !== undefined) state.result = result;
}

/** True only for worker.ts's own warm-up GETs during startup. The same header from a client never qualifies. */
export function isWorkerWarmup(req: { method?: string; headers?: { get?(name: string): string | null } }) {
  return warmupState().running && req.method === "GET" && req.headers?.get?.(REQUEST_ID_HEADER) === WORKER_WARMUP_REQUEST_ID;
}

/** This isolate's warm-up outcome ("5/5" = every warm-up GET answered 204), or undefined where none ran (Node). */
export function workerWarmupResult(): string | undefined {
  return warmupState().result;
}
