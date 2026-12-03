"use client";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export type AdminTabProps = { permissions: string[] };
export const lamportsToSol = (l: string | number | bigint) => Number(BigInt(l)) / 1e9;

export function CsvButton({ href }: { href: string }) {
  const t = useTranslations("admin");
  return <Button asChild variant="secondary" size="sm"><a href={href} download><Download /> {t("exportCsv")}</a></Button>;
}

export function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const t = useTranslations("admin");
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-3 px-5 py-3 text-sm">
      <span className="tabular text-fg-muted">{t("pageOf", { page, pages })}</span>
      <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>{t("prev")}</Button>
      <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>{t("next")}</Button>
    </div>
  );
}

export const th = "px-4 py-2.5 text-start text-xs font-medium text-fg-subtle";
export const td = "px-4 py-2.5";
