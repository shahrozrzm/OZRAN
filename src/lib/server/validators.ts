import { z } from "zod";
import bs58 from "bs58";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { Errors } from "./api";

export const zAddress = z.string().trim().refine(isValidSolanaAddress, "Invalid Solana address");
export const zAssetId = z.string().trim().refine((v) => isValidSolanaAddress(v) || /^cg:[a-z0-9-]{1,64}$/.test(v), "Invalid asset id");
export const zNetwork = z.enum(["devnet", "mainnet"]);
export const zUrl = z.string().trim().url().max(300).refine((u) => /^https:\/\//.test(u), "Must be an https URL");
export const zOptUrl = z.union([zUrl, z.literal("")]).optional().transform((v) => (v ? v : undefined));
/** A transaction signature: base58 that decodes to exactly 64 bytes (anything else is refused here, not by the RPC). */
export function isSignature(v: string) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(v)) return false;
  try { return bs58.decode(v).length === 64; } catch { return false; }
}
export const zSignature = z.string().refine(isSignature, "Invalid transaction signature");
/** Strips control characters and trims. React escapes on render; this keeps stored text clean. */
export const zText = (max: number) => z.string().transform((s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim()).pipe(z.string().max(max));

/** A route segment, URL-decoded; malformed escapes ("%E0%A4%A") are a 400, not a 500. */
export function decodeSegment(raw: string) {
  try { return decodeURIComponent(raw); } catch { throw Errors.badRequest("Invalid path"); }
}
