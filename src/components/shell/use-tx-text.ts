"use client";
import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { txText } from "@/lib/client/tx-errors";

/** Turns an error of a transaction flow into a text for people, in the page's language. */
export function useTxText() {
  const t = useTranslations("tx");
  return useCallback((e: unknown) => {
    const message = typeof e === "string" ? e : e instanceof Error ? e.message : String(e ?? "");
    const x = txText(message);
    if (x) return t(x.key as Parameters<typeof t>[0], x.values);
    return message.length > 240 ? `${message.slice(0, 240)}…` : message;
  }, [t]);
}
