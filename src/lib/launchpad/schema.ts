import { z } from "zod";
import { zAddress, zNetwork, zOptUrl, zText } from "@/lib/server/validators";

const zImage = z.string().trim().max(300).refine((u) => u === "" || /^https:\/\//.test(u) || /^\/api\/uploads\/[a-f0-9]{32}\.(png|jpg|webp|gif)$/.test(u), "Invalid image URL").optional();

export const ProjectInput = z.object({
  name: zText(64).pipe(z.string().min(2)),
  tokenName: zText(32).pipe(z.string().min(1)),
  tokenSymbol: zText(10).pipe(z.string().min(1)),
  tokenMint: zAddress.optional().or(z.literal("")).transform((v) => v || undefined),
  network: zNetwork,
  description: zText(5000).pipe(z.string().min(40, "Describe the project in at least 40 characters")),
  logoUrl: zImage, bannerUrl: zImage,
  website: zOptUrl, twitter: zOptUrl, telegram: zOptUrl, discord: zOptUrl, whitepaper: zOptUrl,
  roadmap: z.array(z.object({ title: zText(80).pipe(z.string().min(1)), description: zText(400).optional(), quarter: zText(16).optional() })).max(20).default([]),
  team: z.array(z.object({ name: zText(64).pipe(z.string().min(1)), role: zText(64).optional(), link: zOptUrl })).max(30).default([]),
  tokenomics: z.array(z.object({ label: zText(40).pipe(z.string().min(1)), percent: z.number().min(0).max(100) })).max(12).default([])
    .refine((t) => t.length === 0 || Math.abs(t.reduce((s, x) => s + x.percent, 0) - 100) < 0.01, "Tokenomics must total 100%"),
});
export type ProjectInputT = z.infer<typeof ProjectInput>;

const zUnits = z.string().regex(/^\d{1,30}$/, "Must be an integer in base units");
export const LaunchInput = z.object({
  model: z.enum(["FIXED_PRICE", "WHITELIST", "PUBLIC", "FAIR_LAUNCH", "POOL"]),
  acceptedMint: zAddress,
  hardCap: zUnits, softCap: zUnits.optional(),
  minContribution: zUnits, maxContribution: zUnits,
  tokenAllocation: zUnits,
  liquidityPercent: z.number().int().min(0).max(100),
  startsAt: z.coerce.date(), endsAt: z.coerce.date(),
  vesting: z.object({ tgePercent: z.number().min(0).max(100), cliffDays: z.number().int().min(0).max(3650), durationDays: z.number().int().min(0).max(3650) }).optional(),
  refundPolicy: zText(1000).optional(),
  whitelist: z.array(zAddress).max(5000).default([]),
}).superRefine((l, ctx) => {
  const big = (s: string) => BigInt(s);
  if (big(l.hardCap) <= 0n) ctx.addIssue({ code: "custom", path: ["hardCap"], message: "Hard cap must be positive" });
  if (l.softCap && big(l.softCap) > big(l.hardCap)) ctx.addIssue({ code: "custom", path: ["softCap"], message: "Soft cap cannot exceed hard cap" });
  if (big(l.minContribution) > big(l.maxContribution)) ctx.addIssue({ code: "custom", path: ["minContribution"], message: "Minimum exceeds maximum" });
  if (big(l.maxContribution) > big(l.hardCap)) ctx.addIssue({ code: "custom", path: ["maxContribution"], message: "Maximum exceeds hard cap" });
  if (l.endsAt <= l.startsAt) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End must be after start" });
  if (l.model === "WHITELIST" && !l.whitelist.length) ctx.addIssue({ code: "custom", path: ["whitelist"], message: "Whitelist sale needs at least one address" });
});

export function slugify(name: string) {
  return name.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "project";
}

/** Derived timing state of a launch. Contributions remain disabled regardless (no audited sale program). */
export function launchPhase(l: { status: string; startsAt: Date | string; endsAt: Date | string }, now = Date.now()) {
  if (l.status === "CANCELLED") return "cancelled";
  const s = new Date(l.startsAt).getTime(), e = new Date(l.endsAt).getTime();
  return now < s ? "upcoming" : now <= e ? "window" : "ended";
}
