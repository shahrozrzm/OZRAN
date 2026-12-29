"use client";
import { useTranslations } from "next-intl";
import { OctagonPause } from "lucide-react";
import { Notice } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";

export type EmergencySwitch = "tokenCreation" | "launchpadNew" | "launchpadContribute" | "trading" | "copyAutomation" | "uploads";

/** Reads the operators' emergency switches (public, cached 10 s on the server). Fails open in the UI: the server refuses anyway. */
export function useEmergency(s: EmergencySwitch): { paused: boolean; reason: string | null } {
  const { data } = useApi<{ paused: Record<string, boolean>; reasons: Record<string, string | null> }>("/api/platform/emergency", { refreshMs: 60_000 });
  return { paused: !!data?.paused[s], reason: data?.reasons[s] ?? null };
}

export function EmergencyNotice({ s }: { s: EmergencySwitch }) {
  const t = useTranslations("emergency");
  const { paused, reason } = useEmergency(s);
  if (!paused) return null;
  return <Notice tone="warning" icon={<OctagonPause className="size-4" />}><span data-testid={`emergency-${s}`}>{t("notice")}{reason ? ` (${reason})` : ""}</span></Notice>;
}
