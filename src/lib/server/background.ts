import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { onCloudflare } from "./db";

/**
 * Lets work go on after the answer has been sent, for things the person need not wait for (a message to staff, an e-mail).
 * On Cloudflare a request's unfinished work is dropped with its answer unless the platform is told to wait for it.
 * Failures are logged, never thrown.
 */
export function inBackground(label: string, work: Promise<unknown>) {
  const safe = work.catch((e: Error) => console.error(`[${label}] failed`, e.message));
  if (!onCloudflare) return;
  try { getCloudflareContext().ctx.waitUntil(safe); } catch { /* outside a request (a build step): nothing to extend */ }
}
