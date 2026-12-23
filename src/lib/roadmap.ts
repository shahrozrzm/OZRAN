import { OFFICIAL_LINKS } from "@/lib/site-content";

/**
 * Single source of truth for the public roadmap. Update a status only with evidence (a test run, a Devnet
 * transaction, a live check or an audit report) and change the item's text in all six locales at the same time.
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

export const VERIFY_METHODS = ["unit", "integration", "e2e", "rust", "devnet", "i18n", "ci", "live", "audit", "owner"] as const;
export type VerifyMethod = (typeof VERIFY_METHODS)[number];

export type RoadmapItem = {
  key: string;
  status: RoadmapStatus;
  /** Other item keys this one waits on. */
  deps: string[];
  verify: VerifyMethod[];
  /** Files in docs/ with the details and evidence. */
  docs: string[];
};

export const ROADMAP_REVIEWED = "2026-12-18";

export const ROADMAP: RoadmapItem[] = [
  { key: "foundation", status: "partial", deps: [], verify: ["integration", "e2e", "live"], docs: ["ARCHITECTURE.md", "SECURITY.md"] },
  { key: "languages", status: "partial", deps: [], verify: ["i18n", "e2e"], docs: ["ARCHITECTURE.md", "ACCESSIBILITY.md"] },
  { key: "markets", status: "completed", deps: [], verify: ["unit", "e2e", "live"], docs: ["INTELLIGENCE.md"] },
  { key: "tokenCreator", status: "completed", deps: ["mainnet"], verify: ["integration", "devnet", "e2e"], docs: ["EVIDENCE.md", "TRANSACTION_INTEGRITY_REPORT.md"] },
  { key: "curveProgram", status: "awaitingAudit", deps: ["externalAudit"], verify: ["rust", "devnet"], docs: ["BONDING_CURVE_SPEC.md", "LIQUIDITY_MIGRATION.md", "AUDIT_PACKAGE.md"] },
  { key: "launchWizard", status: "completed", deps: ["curveProgram"], verify: ["unit", "e2e", "devnet"], docs: ["LAUNCH_INTELLIGENCE.md", "EVIDENCE.md"] },
  { key: "launchProtection", status: "awaitingAudit", deps: ["externalAudit"], verify: ["rust", "devnet", "e2e"], docs: ["ANTI_SNIPER_AND_LAUNCH_PROTECTION.md"] },
  { key: "multiDex", status: "planned", deps: ["curveProgram", "externalAudit"], verify: ["rust", "devnet", "audit"], docs: ["LIQUIDITY_MIGRATION.md"] },
  { key: "liquidityLock", status: "awaitingAudit", deps: ["externalAudit"], verify: ["rust", "devnet", "unit"], docs: ["LIQUIDITY_LOCK_AND_VESTING.md"] },
  { key: "creatorStudio", status: "completed", deps: [], verify: ["integration", "e2e"], docs: ["CREATOR_REPUTATION.md"] },
  { key: "trading", status: "completed", deps: ["mainnet"], verify: ["integration", "e2e"], docs: ["TRANSACTION_INTEGRITY_REPORT.md"] },
  { key: "tradingVault", status: "awaitingAudit", deps: ["externalAudit"], verify: ["rust", "devnet"], docs: ["TRADING_VAULT_DESIGN.md"] },
  { key: "copyTrading", status: "partial", deps: ["tradingVault", "externalAudit"], verify: ["integration", "devnet"], docs: ["COPY_BOT_UPGRADE_PLAN.md"] },
  { key: "txCenter", status: "completed", deps: [], verify: ["unit", "integration", "e2e"], docs: ["FEATURE_REPORT.md"] },
  { key: "intelligence", status: "completed", deps: [], verify: ["unit", "e2e"], docs: ["TRUST_SCORE.md", "LAUNCH_INTELLIGENCE.md"] },
  { key: "securityCenter", status: "completed", deps: [], verify: ["integration", "e2e", "live"], docs: ["INCIDENT_RESPONSE.md", "SECURITY.md"] },
  { key: "externalAudit", status: "awaitingOwner", deps: [], verify: ["audit", "owner"], docs: ["AUDIT_PACKAGE.md"] },
  { key: "developerApi", status: "completed", deps: [], verify: ["unit", "integration", "e2e"], docs: ["DEVELOPER_API.md"] },
  { key: "governance", status: "partial", deps: ["externalAudit"], verify: ["e2e"], docs: ["INTELLIGENCE.md"] },
  { key: "adminOps", status: "completed", deps: [], verify: ["integration", "e2e"], docs: ["OPERATIONS.md", "SECURITY.md"] },
  { key: "notifications", status: "partial", deps: [], verify: ["integration", "owner"], docs: ["OPERATIONS.md"] },
  { key: "backups", status: "partial", deps: [], verify: ["ci", "owner"], docs: ["OPERATIONS_AND_RECOVERY.md"] },
  { key: "observability", status: "partial", deps: [], verify: ["e2e", "ci", "live"], docs: ["OPERATIONS.md"] },
  { key: "mainnet", status: "awaitingOwner", deps: ["externalAudit", "backups", "curveProgram", "tradingVault"], verify: ["audit", "owner"], docs: ["MAINNET_READINESS_REPORT.md", "OZRN_TOKENOMICS_SCENARIOS.md", "SQUADS_OWNER_REHEARSAL.md"] },
];

/** Shown on the home page: a cross-section of done, waiting and blocked work, never only the good news. */
export const ROADMAP_HIGHLIGHTS = ["launchWizard", "securityCenter", "curveProgram", "backups", "mainnet"];

export const DOCS_BASE = "https://github.com/shahrozrzm/OZRAN/blob/HEAD/docs/";

export function roadmapCounts(items: RoadmapItem[] = ROADMAP) {
  return Object.fromEntries(ROADMAP_STATUSES.map((s) => [s, items.filter((i) => i.status === s).length])) as Record<RoadmapStatus, number>;
}

export const SOCIAL = { x: OFFICIAL_LINKS.x, telegram: OFFICIAL_LINKS.telegram };
