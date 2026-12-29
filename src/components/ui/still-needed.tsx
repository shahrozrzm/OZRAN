"use client";
import { useLocale, useTranslations } from "next-intl";
import { formatNumber } from "@/lib/utils";

/** [is it missing?, the field's own label, the least number of characters] */
export type Need = readonly [missing: boolean, label: string, min?: number];

/**
 * Why the button below is still off, in the words of the form's own fields. A grey button without a reason
 * looks broken. Nothing is shown when nothing is missing.
 */
export function StillNeeded({ items, className }: { items: readonly Need[]; className?: string }) {
  const t = useTranslations("common");
  const locale = useLocale();
  const missing = items.filter(([m]) => m).map(([, label, min]) => (min ? t("atLeast", { label, n: formatNumber(min, locale) }) : label));
  if (!missing.length) return null;
  return <p className={`text-xs text-fg-muted ${className ?? ""}`} data-testid="still-needed">{t("stillNeeded", { list: new Intl.ListFormat(locale, { type: "conjunction" }).format(missing) })}</p>;
}
