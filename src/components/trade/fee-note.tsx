"use client";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

/** Under every OZRAN trading fee: where it goes, and the Terms it is paid under (CR-23). */
export function FeeNote() {
  const t = useTranslations("trade");
  return (
    <p className="text-[11px] text-fg-subtle" data-testid="fee-note">
      {t("feeNote")} {t.rich("feeTerms", { link: (c) => <Link href="/legal/terms#fees" target="_blank" className="text-accent underline">{c}</Link> })}
    </p>
  );
}
