/**
 * Which translation messages are sent to the browser, per part of the site. Every page used to embed all of its
 * locale's messages (160–250 KB); server components read messages on the server and need none of this.
 * tests/unit/client-messages.test.ts follows the import graph from each route group and fails if a client component
 * uses a namespace that is not listed here, so keep the lists in step with the code.
 */

/** Used by the root providers and the error / not-found pages, which render outside any route-group layout. */
export const SHELL_NAMESPACES = ["errors", "pwa", "ui"] as const;

/** Public site: landing, legal, docs, fees, status and the other (site) pages. */
export const SITE_NAMESPACES = [
  ...SHELL_NAMESPACES,
  "common", "creator", "emergency", "faq", "help", "landing", "launchpad", "market.chart", "market.detail", "nav", "network", "official", "ozrn", "roadmap",
  "scanner.token", "securityCenter", "site.status", "tokens", "trade", "transparency", "tx", "vaults", "wallet",
] as const;

/** The public token pages (header, footer and a copy button): there are hundreds, so each carries as little as possible. */
export const TOKEN_PAGE_NAMESPACES = [...SHELL_NAMESPACES, "common", "landing", "nav", "network"] as const;

/** Sign-in pages. */
export const AUTH_NAMESPACES = [...SHELL_NAMESPACES, "auth", "common", "nav", "network", "tx", "wallet"] as const;

/** Never needed in the browser: long legal/docs texts and page metadata are rendered on the server, and the Telegram bot answers from there. */
const SERVER_ONLY = new Set(["site", "meta", "scanBot"]);

type Messages = Record<string, unknown>;

/** Copies only the given dot-separated paths ("site.status", "wallet") out of a messages object. */
export function pickMessages(all: Messages, paths: readonly string[]): Messages {
  const out: Messages = {};
  for (const path of paths) {
    const keys = path.split(".");
    let src: unknown = all;
    for (const k of keys) src = src && typeof src === "object" ? (src as Messages)[k] : undefined;
    if (src === undefined) continue;
    let dst = out;
    keys.slice(0, -1).forEach((k) => { dst = (dst[k] ??= {}) as Messages; });
    dst[keys[keys.length - 1]] = src;
  }
  return out;
}

/** Everything a client component in the signed-in app may need (the app is large; it gets all but server-only texts). */
export function appMessages(all: Messages): Messages {
  return Object.fromEntries(Object.entries(all).filter(([k]) => !SERVER_ONLY.has(k)));
}
