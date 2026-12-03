/**
 * Single source of truth for roadmap status. Update only when work is actually shipped.
 * "done" means released to production users — built-but-undeployed work stays "inProgress".
 */
export const ROADMAP: { key: string; status: "done" | "inProgress" | "planned"; period: string }[] = [
  { key: "s1", status: "inProgress", period: "Q4 2026" },
  { key: "s2", status: "inProgress", period: "Q4 2026" },
  { key: "s3", status: "inProgress", period: "Q4 2026" },
  { key: "s4", status: "inProgress", period: "Q1 2027" },
  { key: "s5", status: "inProgress", period: "Q1 2027" },
  { key: "s6", status: "planned", period: "Q2 2027" },
  { key: "s7", status: "planned", period: "Q2 2027" },
];

export const SOCIAL = {
  x: "https://x.com/THEOZRAN",
  telegram: "https://t.me/OZRANOfficial",
};
