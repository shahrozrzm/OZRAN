import { z } from "zod";
import { zAddress } from "@/lib/server/validators";

export const zBaseAmount = z.string().regex(/^[1-9]\d{0,19}$/, "Amount must be a positive integer in base units").refine((s) => BigInt(s) <= 18_446_744_073_709_551_615n, "Amount too large");
export const zSlippage = z.coerce.number().int().min(1).max(5000);
export const QuoteQuery = z.object({ inputMint: zAddress, outputMint: zAddress, amount: zBaseAmount, slippageBps: zSlippage.default(50) }).refine((q) => q.inputMint !== q.outputMint, "Input and output must differ");
