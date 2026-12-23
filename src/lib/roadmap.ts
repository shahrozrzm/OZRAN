import { OFFICIAL_LINKS } from "@/lib/site-content";

/**
 * Single source of truth for the public roadmap. Update a status only with evidence (a test run, a Devnet
 * transaction, a live check or an audit report) and change the item's text in all seven locales at the same time.
 *
 * Status rules:
 * - completed: built, tested and live for users (on Devnet where the feature touches funds).
 * - partial: live, but a named part is missing.
 * - inProgress: being built now.
 * - planned: designed or described only.
 * - blocked: cannot move until something outside the code happens (named in "remaining").
 * - awaitingAudit: built and tested, but on-chain code that needs an independent audit before Mainnet.
 * - awaitingOwner: needs a decision, payment or approval from the owner.
 */
export const ROADMAP_STATUSES = ["completed", "partial", "inProgress", "planned", "blocked", "awaitingAudit", "awaitingOwner"] as const;
export type RoadmapStatus = (typeof ROADMAP_STATUSES)[number];

export const ROADMAP_CATEGORIES = ["foundation", "uiux", "tokenCreator", "launchpad", "trading", "analytics", "security", "community", "mobile", "mainnet"] as const;
export type RoadmapCategory = (typeof ROADMAP_CATEGORIES)[number];

export const VERIFY_METHODS = ["unit", "integration", "e2e", "rust", "devnet", "i18n", "ci", "live", "audit", "owner"] as const;
export type VerifyMethod = (typeof VERIFY_METHODS)[number];

export type RoadmapItem = {
  key: string;
  category: RoadmapCategory;
  /** The day this status was set, from the commit that set it. */
  since: string;
  status: RoadmapStatus;
  /** Other item keys this one waits on. */
  deps: string[];
  verify: VerifyMethod[];
  /** Files in docs/ with the details and evidence. */
  docs: string[];
};

export const ROADMAP_REVIEWED = "2026-12-23";

export const ROADMAP: RoadmapItem[] = [
  { key: "foundation", category: "foundation", since: "2026-12-18", status: "partial", deps: [], verify: ["integration", "e2e", "live"], docs: ["ARCHITECTURE.md", "SECURITY.md"] },
  { key: "languages", category: "uiux", since: "2026-12-18", status: "partial", deps: [], verify: ["i18n", "e2e"], docs: ["ARCHITECTURE.md", "ACCESSIBILITY.md"] },
  { key: "markets", category: "analytics", since: "2026-12-18", status: "completed", deps: [], verify: ["unit", "e2e", "live"], docs: ["INTELLIGENCE.md"] },
  { key: "tokenCreator", category: "tokenCreator", since: "2026-12-16", status: "completed", deps: ["mainnet"], verify: ["integration", "devnet", "e2e"], docs: ["EVIDENCE.md", "TRANSACTION_INTEGRITY_REPORT.md"] },
  { key: "curveProgram", category: "launchpad", since: "2026-12-16", status: "awaitingAudit", deps: ["externalAudit"], verify: ["rust", "devnet"], docs: ["BONDING_CURVE_SPEC.md", "LIQUIDITY_MIGRATION.md", "AUDIT_PACKAGE.md"] },
  { key: "launchWizard", category: "launchpad", since: "2026-12-16", status: "completed", deps: ["curveProgram"], verify: ["unit", "e2e", "devnet"], docs: ["LAUNCH_INTELLIGENCE.md", "EVIDENCE.md"] },
  { key: "launchProtection", category: "launchpad", since: "2026-12-16", status: "awaitingAudit", deps: ["externalAudit"], verify: ["rust", "devnet", "e2e"], docs: ["ANTI_SNIPER_AND_LAUNCH_PROTECTION.md"] },
  { key: "multiDex", category: "launchpad", since: "2026-12-16", status: "planned", deps: ["curveProgram", "externalAudit"], verify: ["rust", "devnet", "audit"], docs: ["LIQUIDITY_MIGRATION.md"] },
  { key: "liquidityLock", category: "launchpad", since: "2026-12-16", status: "awaitingAudit", deps: ["externalAudit"], verify: ["rust", "devnet", "unit"], docs: ["LIQUIDITY_LOCK_AND_VESTING.md"] },
  { key: "creatorStudio", category: "tokenCreator", since: "2026-12-16", status: "completed", deps: [], verify: ["integration", "e2e"], docs: ["CREATOR_REPUTATION.md"] },
  { key: "trading", category: "trading", since: "2026-12-16", status: "completed", deps: ["mainnet"], verify: ["integration", "e2e"], docs: ["TRANSACTION_INTEGRITY_REPORT.md"] },
  { key: "tradingVault", category: "trading", since: "2026-12-16", status: "awaitingAudit", deps: ["externalAudit"], verify: ["rust", "devnet"], docs: ["TRADING_VAULT_DESIGN.md"] },
  { key: "copyTrading", category: "trading", since: "2026-12-16", status: "partial", deps: ["tradingVault", "externalAudit"], verify: ["integration", "devnet"], docs: ["COPY_BOT_UPGRADE_PLAN.md"] },
  { key: "txCenter", category: "trading", since: "2026-12-18", status: "completed", deps: [], verify: ["unit", "integration", "e2e"], docs: ["FEATURE_REPORT.md"] },
  { key: "intelligence", category: "analytics", since: "2026-12-16", status: "completed", deps: [], verify: ["unit", "e2e"], docs: ["TRUST_SCORE.md", "LAUNCH_INTELLIGENCE.md"] },
  { key: "securityCenter", category: "security", since: "2026-12-16", status: "completed", deps: [], verify: ["integration", "e2e", "live"], docs: ["INCIDENT_RESPONSE.md", "SECURITY.md"] },
  { key: "externalAudit", category: "security", since: "2026-12-16", status: "awaitingOwner", deps: [], verify: ["audit", "owner"], docs: ["AUDIT_PACKAGE.md"] },
  { key: "developerApi", category: "foundation", since: "2026-12-16", status: "completed", deps: [], verify: ["unit", "integration", "e2e"], docs: ["DEVELOPER_API.md"] },
  { key: "governance", category: "community", since: "2026-12-16", status: "partial", deps: ["externalAudit"], verify: ["e2e"], docs: ["INTELLIGENCE.md"] },
  { key: "adminOps", category: "foundation", since: "2026-12-18", status: "completed", deps: [], verify: ["integration", "e2e"], docs: ["OPERATIONS.md", "SECURITY.md"] },
  { key: "notifications", category: "mobile", since: "2026-12-16", status: "partial", deps: [], verify: ["integration", "owner"], docs: ["OPERATIONS.md"] },
  { key: "backups", category: "foundation", since: "2026-12-18", status: "partial", deps: [], verify: ["ci", "owner"], docs: ["OPERATIONS_AND_RECOVERY.md"] },
  { key: "observability", category: "foundation", since: "2026-12-16", status: "partial", deps: [], verify: ["e2e", "ci", "live"], docs: ["OPERATIONS.md"] },
  { key: "tokenHub", category: "community", since: "2026-12-23", status: "partial", deps: ["mainnet"], verify: ["unit", "e2e"], docs: ["OZRAN_TOKEN_HUB.md"] },
  { key: "mobileApp", category: "mobile", since: "2026-12-23", status: "partial", deps: [], verify: ["e2e", "ci"], docs: ["ACCESSIBILITY.md", "PERFORMANCE_REPORT.md"] },
  { key: "mainnet", category: "mainnet", since: "2026-12-16", status: "awaitingOwner", deps: ["externalAudit", "backups", "curveProgram", "tradingVault"], verify: ["audit", "owner"], docs: ["MAINNET_READINESS_REPORT.md", "OZRN_TOKENOMICS_SCENARIOS.md", "SQUADS_OWNER_REHEARSAL.md"] },
];

/** Status changes, newest first, taken from the commits that changed this file. Add a line with every change of status. */
export const ROADMAP_HISTORY: { date: string; key: string; from: RoadmapStatus; to: RoadmapStatus }[] = [
  { date: "2026-12-18", key: "languages", from: "inProgress", to: "partial" },
  { date: "2026-12-18", key: "markets", from: "partial", to: "completed" },
  { date: "2026-12-18", key: "txCenter", from: "partial", to: "completed" },
  { date: "2026-12-18", key: "adminOps", from: "partial", to: "completed" },
  { date: "2026-12-18", key: "backups", from: "blocked", to: "partial" },
  { date: "2026-12-18", key: "foundation", from: "completed", to: "partial" },
];

/** Releases to the live site, newest first: the day and commit of a successful production deployment. Never list one before it is live. */
export const RELEASES: { date: string; commit: string; key: string }[] = [
  { date: "2026-12-19", commit: "03a8fbf", key: "busyProvider" },
  { date: "2026-12-18", commit: "4b7be67", key: "pnl" },
  { date: "2026-12-18", commit: "ab59d7b", key: "visuals" },
  { date: "2026-12-17", commit: "27d920d", key: "backups" },
  { date: "2026-12-16", commit: "ea7b068", key: "creatorTools" },
];
export const commitUrl = (sha: string) => `${OFFICIAL_LINKS.github}/commit/${sha}`;

/** Shown on the home page: a cross-section of done, waiting and blocked work, never only the good news. */
export const ROADMAP_HIGHLIGHTS = ["launchWizard", "securityCenter", "curveProgram", "backups", "mainnet"];

export const DOCS_BASE = "https://github.com/shahrozrzm/OZRAN/blob/HEAD/docs/";

export function roadmapCounts(items: RoadmapItem[] = ROADMAP) {
  return Object.fromEntries(ROADMAP_STATUSES.map((s) => [s, items.filter((i) => i.status === s).length])) as Record<RoadmapStatus, number>;
}

export const SOCIAL = { x: OFFICIAL_LINKS.x, telegram: OFFICIAL_LINKS.telegram };
