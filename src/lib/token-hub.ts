import { ANNOUNCEMENT_STAGES, type AnnouncementStage } from "@/lib/site-content";

/**
 * What an administrator may change on the $OZRN page: which of these sections are shown, and a short progress note. The
 * status, the launch checks, Buy and Sell, the token facts, the official links and the safety text can never be hidden,
 * and no address, price, supply or allocation is stored here: those come from the code, the chain or a data provider.
 */
export const HUB_OPTIONAL = ["tokenomics", "activity", "utility", "updates"] as const;
export type HubOptional = (typeof HUB_OPTIONAL)[number];
export type HubProgress = { stage: AnnouncementStage; note: string; at: string };
export type HubSettings = { hidden: HubOptional[]; progress: HubProgress | null };
export const HUB_DEFAULTS: HubSettings = { hidden: [], progress: null };

/** Reads a stored value; anything unexpected is dropped. */
export function readHubSettings(raw: unknown): HubSettings {
  const v = (raw && typeof raw === "object" ? raw : {}) as { hidden?: unknown; progress?: unknown };
  const p = (v.progress && typeof v.progress === "object" ? v.progress : {}) as Partial<Record<keyof HubProgress, unknown>>;
  const stage = ANNOUNCEMENT_STAGES.find((s) => s === p.stage);
  return {
    hidden: HUB_OPTIONAL.filter((s) => Array.isArray(v.hidden) && v.hidden.includes(s)),
    progress: stage && typeof p.note === "string" && p.note && typeof p.at === "string" ? { stage, note: p.note.slice(0, 280), at: p.at } : null,
  };
}
