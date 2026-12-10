/**
 * Per-leader results of an automation (stage A3): what the bot spent copying each leader's buys, the realised result
 * of the sells it copied, and how many trades went through. Only CONFIRMED trades count; open positions have no
 * realised result yet. Pure: takes execution rows, so it is easy to test and to reuse.
 */
export type ExecRow = { leader: string; side: string; status: string; lamports: bigint; pnlLamports: bigint | null };
export type LeaderPnl = { leader: string; buys: number; sells: number; spentLamports: bigint; realisedLamports: bigint };

export function leaderPnl(rows: readonly ExecRow[]): LeaderPnl[] {
  const by = new Map<string, LeaderPnl>();
  for (const r of rows) {
    if (r.status !== "CONFIRMED") continue;
    const x = by.get(r.leader) ?? { leader: r.leader, buys: 0, sells: 0, spentLamports: 0n, realisedLamports: 0n };
    if (r.side === "sell") { x.sells++; x.realisedLamports += r.pnlLamports ?? 0n; } else { x.buys++; x.spentLamports += r.lamports; }
    by.set(r.leader, x);
  }
  return [...by.values()].sort((a, b) => (b.realisedLamports > a.realisedLamports ? 1 : b.realisedLamports < a.realisedLamports ? -1 : b.buys + b.sells - a.buys - a.sells));
}
