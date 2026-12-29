"use client";
import { useTranslations } from "next-intl";
import { Notice } from "@/components/ui/misc";

/** Stands in for the form of a service that is not open on Mainnet (src/lib/mainnet-services.ts). */
export function MainnetClosed({ className }: { className?: string }) {
  const t = useTranslations("common.serviceClosed");
  return <div className={className} data-testid="mainnet-closed"><Notice tone="signal" title={t("title")}>{t("text")}</Notice></div>;
}
