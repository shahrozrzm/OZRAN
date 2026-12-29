import { api, ClientApiError } from "./api";

export type TokenAction = "revoke_mint" | "revoke_freeze" | "make_immutable" | "mint_more";

/**
 * Adds a confirmed change to the token's history. The chain has already done it, so a failure here is only reported
 * (as the returned reason): keeping the form open for "another try" would mint the same amount again (BUG-100).
 */
export async function noteTokenAction(tokenId: string, json: { action: TokenAction; signature: string; amount?: string }, waitMs = 1500): Promise<string | null> {
  for (let i = 0; ; i++) {
    try { await api(`/api/tokens/${tokenId}/actions`, { method: "POST", json }); return null; } catch (e) {
      if (i > 0 && e instanceof ClientApiError && e.status === 409) return null; // the first try had arrived after all
      if (i === 1) return (e as Error).message;
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}
