import { CheckCircle2, CircleDashed, CircleDot, FlaskConical, Hourglass, Loader, Lock, Rocket, ShieldAlert, UserCheck, type LucideIcon } from "lucide-react";
import type { RoadmapStatus } from "@/lib/roadmap";

/** Each status has its own icon as well as a colour, so it never relies on colour alone. */
export const STATUS_META: Record<RoadmapStatus, { icon: LucideIcon; tone: "positive" | "accent" | "signal" | "neutral" | "negative" | "warning" }> = {
  completed: { icon: CheckCircle2, tone: "positive" },
  released: { icon: Rocket, tone: "positive" },
  partial: { icon: CircleDot, tone: "accent" },
  testing: { icon: FlaskConical, tone: "signal" },
  inProgress: { icon: Loader, tone: "signal" },
  planned: { icon: CircleDashed, tone: "neutral" },
  delayed: { icon: Hourglass, tone: "warning" },
  blocked: { icon: Lock, tone: "negative" },
  awaitingAudit: { icon: ShieldAlert, tone: "warning" },
  awaitingOwner: { icon: UserCheck, tone: "warning" },
};
