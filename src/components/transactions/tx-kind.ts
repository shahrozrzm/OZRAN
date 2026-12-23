"use client";
import { useTranslations } from "next-intl";

/** The name of a recorded transaction kind ("token_create") in the reader's language; an unknown kind stays readable. */
export function useTxKind() {
  const t = useTranslations("txCenter.kind");
  return (kind: string) => (t.has(kind as "swap") ? t(kind as "swap") : kind.replace(/_/g, " "));
}
