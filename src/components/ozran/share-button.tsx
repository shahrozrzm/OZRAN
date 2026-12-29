"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/utils";

/** Passes on the address of this page: the phone's own share sheet, or a copy where there is none. */
export function SharePageButton() {
  const t = useTranslations("ozrn");
  const tc = useTranslations("common");
  const [done, setDone] = useState<"copied" | "copyFailed" | null>(null);
  async function share() {
    const url = location.origin + location.pathname;
    if (typeof navigator.share === "function") {
      try { await navigator.share({ title: document.title, url }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    setDone((await copyText(url)) ? "copied" : "copyFailed");
    setTimeout(() => setDone(null), 2000);
  }
  return <Button variant="secondary" size="lg" onClick={() => void share()} data-testid="hub-share">{done === "copied" ? <Check /> : <Share2 />} <span aria-live="polite">{done ? tc(done) : t("share")}</span></Button>;
}
