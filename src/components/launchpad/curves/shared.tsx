"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { useTxText } from "@/components/shell/use-tx-text";
import { txText as generalText } from "@/lib/client/tx-errors";
import { curveErrorFrom } from "@/lib/launchpad/curve";
import type { CurvePhase } from "@/lib/launchpad/curve-phase";

/** JSON views returned by /api/launchpad/curves* (bigints as strings). */
export type CurveView = {
  address: string; network: "devnet" | "mainnet"; mint: string; creator: string; platformTreasury: string; ozranTreasury: boolean; projectId: string | null;
  tokenName: string | null; tokenSymbol: string | null; imageUrl: string | null; decimals: number; phase: CurvePhase;
  virtualSol: string; virtualToken: string; vs: string; vt: string; realSol: string; realToken: string; curveSupply: string; migrationTokens: string;
  graduationSol: string; migrationReserve: string; platformFeeBps: number; creatorFeeBps: number;
  protection: { maxBuySol: string; maxSellTokens: string; maxWalletTokens: string; protectionMaxBuySol: string; noSell: boolean; oneBuyPerSlot: boolean };
  startAt: string; protectionEndAt: string; lpMode: "burn" | "lock"; lpLockSeconds: number; buys: number; sells: number; volumeSol: string;
  createdAt: string; graduatedAt: string | null; migratedAt: string | null; pool: string | null; lpMint: string | null; lpAmount: string | null;
  lpUnlockAt: string | null; lpWithdrawn: boolean; poolSol: string | null; poolTokens: string | null; burnedTokens: string | null;
  migrationAttempts: number; nextMigrationAt: string | null; lastMigrationError: string | null; progressBps: number; indexedAt: string;
  /** Staff took it out of the lists; its page stays open. */
  hidden: boolean;
};
export type LockView = {
  address: string; mint: string; funder: string; beneficiary: string; category: string; total: string; claimed: string;
  startAt: string; cliffAt: string; endAt: string; tranches: { ts: number; amount: string }[]; indexedAt: string; verified: true;
};
export type MigrationView = { attempt: number; status: string; trigger: string; signature: string | null; error: string | null; startedAt: string; finishedAt: string | null };

export const lamportsToSol = (x: string | bigint | null | undefined) => (x == null ? 0 : Number(x) / 1e9);

/** Prices of new tokens are tiny; keep 4 significant digits and switch to exponent form below 0.0001. */
export function fmtPrice(v: number) {
  if (!Number.isFinite(v) || v === 0) return "0";
  return v < 1e-4 ? v.toExponential(3) : v.toPrecision(4);
}

const PHASE_TONE: Record<CurvePhase, "accent" | "signal" | "positive" | "warning" | "negative"> = {
  ACTIVE: "accent", THRESHOLD_REACHED: "signal", MIGRATION_PENDING: "signal", MIGRATED: "positive", MIGRATION_FAILED: "warning", MANUAL_INTERVENTION: "negative",
};
export function PhaseBadge({ phase }: { phase: CurvePhase }) {
  const t = useTranslations("curves.phase");
  return <Badge tone={PHASE_TONE[phase]} data-testid="curve-phase">{t(phase)}</Badge>;
}

/** Translation key (inside `curves.errors`) for a wallet, network or program error. */
export function txErrorKey(message: string): string {
  const name = curveErrorFrom(message);
  if (name) return name;
  if (/reject/i.test(message) && !message.startsWith("TX_REJECTED")) return "rejected";
  if (message === "INSUFFICIENT_FUNDS") return "insufficient";
  if (message === "TX_FAILED") return "txFailed";
  if (message === "TX_EXPIRED") return "txExpired";
  if (message === "TX_UNCONFIRMED") return "txUnconfirmed";
  if (message === "WALLET_NOT_CONNECTED") return "connect";
  return "unknown";
}

/** The text for an error of a curve or lock transaction: the program's own reasons first, then the general ones. */
export function useCurveErrorText() {
  const te = useTranslations("curves.errors");
  const txText = useTxText();
  return (e: unknown) => {
    const message = e instanceof Error ? e.message : String(e);
    const key = txErrorKey(message);
    if (key !== "unknown") return te(key as Parameters<typeof te>[0]);
    return generalText(message) ? txText(message) : te("unknown");
  };
}

export function useNowSec(ms = 1000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => { const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

/** "2d 4h", "3h 12m", "45s" — for countdowns. */
export function shortDuration(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86_400), h = Math.floor((s % 86_400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s % 60}s`;
  return `${s}s`;
}
