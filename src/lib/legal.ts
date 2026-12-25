/** Version of the Terms of Service in force (bump when the Terms change; recorded with every fee acceptance). */
export const TERMS_VERSION = "2026-12-09";

/** The date each legal page shows as "updated". Change it together with the page's text. */
export const LEGAL_UPDATED = {
  terms: TERMS_VERSION, privacy: "2026-12-25", risk: "2026-12-09", launchpad: "2026-12-09", "acceptable-use": "2026-12-09", cookies: "2026-12-09",
} as const;
export type LegalDoc = keyof typeof LEGAL_UPDATED;
export const LEGAL_DOCS = Object.keys(LEGAL_UPDATED) as LegalDoc[];
