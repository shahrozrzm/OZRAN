/** Docs pages by subject; the order here is also the reading order (previous / next). Content lives in messages under site.docs.pages.<slug>. */
export const DOC_GROUPS = {
  start: ["getting-started", "phantom", "wallets-security", "fees"],
  explore: ["market", "scanner", "portfolio"],
  create: ["token-creator", "token-management", "launchpad", "launch-intelligence"],
  trade: ["trading", "vaults"],
  developers: ["api"],
} as const;
export type DocGroup = keyof typeof DOC_GROUPS;
export type DocSlug = (typeof DOC_GROUPS)[DocGroup][number];
export const DOC_SLUGS = Object.values(DOC_GROUPS).flat() as DocSlug[];
