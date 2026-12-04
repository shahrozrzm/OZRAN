import { z } from "zod";
export const zCreateAlert = z.object({
  assetId: z.string().min(3).max(80),
  targetUsd: z.number().positive().finite().max(1e12),
});
