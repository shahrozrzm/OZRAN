/** Docs page order. Content lives in messages under site.docs.pages.<slug>. */
export const DOC_SLUGS = ["getting-started", "wallets-security", "market", "scanner", "token-creator", "launchpad", "launch-intelligence", "trading", "vaults", "portfolio", "api"] as const;
export type DocSlug = (typeof DOC_SLUGS)[number];
