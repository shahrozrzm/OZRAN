/**
 * A token page or API path may name the token by its database id or by its mint address (what users copy from an
 * explorer or a wallet). Either way, only the caller's own tokens match.
 */
export function ownTokenWhere(ref: string, creatorId: string) {
  return { creatorId, OR: [{ id: ref }, { mint: ref }] };
}
