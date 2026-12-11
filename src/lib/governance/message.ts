/** The exact text a wallet signs to vote. Deterministic so the server (and anyone) can rebuild and verify it. */
export function voteMessage(p: { proposalId: string; title: string; option: number; label: string; wallet: string }) {
  return [
    "OZRAN community poll vote (non-binding; no funds move, no transaction is sent)",
    `Poll: ${p.title}`,
    `Poll ID: ${p.proposalId}`,
    `Choice: ${p.option + 1}. ${p.label}`,
    `Wallet: ${p.wallet}`,
  ].join("\n");
}

export function phase(p: { startsAt: Date | string; endsAt: Date | string; closedAt: Date | string | null }, now = Date.now()): "upcoming" | "open" | "closed" {
  if (p.closedAt || new Date(p.endsAt).getTime() <= now) return "closed";
  return new Date(p.startsAt).getTime() > now ? "upcoming" : "open";
}
