/** Edge-safe referral code helpers (used by middleware and the server). */
export const REFERRAL_COOKIE = "ozran_ref";
export const REFERRAL_COOKIE_DAYS = 30;
/** Crockford-style alphabet without look-alikes (no 0/O, 1/I/L). */
export const REFERRAL_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE = new RegExp(`^[${REFERRAL_ALPHABET}]{8}$`);

/** Normalises a ?ref= value; returns null when it is not a well-formed code. */
export function parseReferralCode(raw: string | null | undefined): string | null {
  const v = raw?.trim().toUpperCase();
  return v && CODE.test(v) ? v : null;
}
