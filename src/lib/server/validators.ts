import { z } from "zod";
import { isValidSolanaAddress } from "@/lib/auth/siws";

export const zAddress = z.string().trim().refine(isValidSolanaAddress, "Invalid Solana address");
export const zAssetId = z.string().trim().refine((v) => isValidSolanaAddress(v) || /^cg:[a-z0-9-]{1,64}$/.test(v), "Invalid asset id");
export const zNetwork = z.enum(["devnet", "mainnet"]);
export const zUrl = z.string().trim().url().max(300).refine((u) => /^https:\/\//.test(u), "Must be an https URL");
export const zOptUrl = z.union([zUrl, z.literal("")]).optional().transform((v) => (v ? v : undefined));
export const zSignature = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/, "Invalid transaction signature");
/** Strips control characters and trims. React escapes on render; this keeps stored text clean. */
export const zText = (max: number) => z.string().transform((s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim()).pipe(z.string().max(max));
