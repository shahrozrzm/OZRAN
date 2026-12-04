import { z } from "zod";
import { zText } from "@/lib/server/validators";

export const zFollowSettings = z.object({
  label: zText(48).pipe(z.string().min(1)),
  sizing: z.enum(["fixed", "ratio"]),
  fixedLamports: z.string().regex(/^\d{1,18}$/).transform(BigInt).refine((v) => v >= 1_000_000n && v <= 1_000_000_000_000n, "Between 0.001 and 1000 SOL"),
  ratioBps: z.number().int().min(10).max(10_000),
  maxLamports: z.string().regex(/^\d{1,18}$/).transform(BigInt).refine((v) => v >= 1_000_000n && v <= 1_000_000_000_000n, "Between 0.001 and 1000 SOL"),
  slippageBps: z.number().int().min(1).max(5_000),
  copySells: z.boolean(),
  enabled: z.boolean(),
});

export const serializeFollow = (f: { fixedLamports: bigint; maxLamports: bigint } & Record<string, unknown>) => ({ ...f, fixedLamports: f.fixedLamports.toString(), maxLamports: f.maxLamports.toString() });

