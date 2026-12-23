"use client";
import { useTranslations } from "next-intl";
import { ErrorState } from "./misc";

/**
 * For `dynamic(() => import(…).catch(partMissing))`: a part the visitor needs, whose file next/dynamic loads after the
 * page. On a weak connection it can fail, and without the `.catch` React replaces the whole page with the error page.
 * A decoration uses `noDecoration` instead. tests/unit/lazy-parts.test.ts checks that every part has one of the two.
 */
export const partMissing = () => Missing;

function Missing() {
  const t = useTranslations("errors.api");
  // A reload, not a second import: after a deploy the old file is gone for good.
  return <ErrorState message={t("network")} onRetry={() => location.reload()} />;
}
