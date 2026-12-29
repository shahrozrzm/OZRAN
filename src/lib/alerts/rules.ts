/** Pure price-alert rules (no I/O), shared by the server checker and tests. */
import { plainNumber } from "@/lib/number-input";

export type Direction = "above" | "below";

/** The direction is fixed at creation from the live price, so a target can never fire immediately. */
export function directionFor(targetUsd: number, currentUsd: number): Direction | null {
  if (!(targetUsd > 0) || !(currentUsd > 0) || targetUsd === currentUsd) return null;
  return targetUsd > currentUsd ? "above" : "below";
}

export function isTriggered(direction: string, targetUsd: number, priceUsd: number | null | undefined): boolean {
  if (priceUsd == null || !Number.isFinite(priceUsd) || priceUsd <= 0) return false;
  return direction === "above" ? priceUsd >= targetUsd : direction === "below" ? priceUsd <= targetUsd : false;
}

/** Secret the scheduled worker sends to the cron route: SHA-256 of the session secret plus a fixed label. */
export async function cronKey(sessionSecret: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${sessionSecret}:ozran-cron-v1`));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Plain USD string (interpolated into translated text as-is, so it is not re-rounded). */
export function alertUsd(n: number) {
  return "$" + (n >= 1 ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : plainNumber(n, 4));
}
