"use client";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { reportError } from "@/components/providers/error-reporter";

/** Friendly fallback for unexpected errors. Shows only the opaque digest, never error details. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("errors");
  useEffect(() => { console.error("[ui] unhandled error", error.digest ?? ""); reportError(error); }, [error]);
  return (
    <main className="grid min-h-[70dvh] place-items-center px-6 py-16 text-center">
      <div className="max-w-md">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl border border-border bg-surface-2 text-warning"><AlertTriangle className="size-6" /></span>
        <h1 className="mt-5 font-display text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="mt-2 text-sm text-fg-muted">{t("body")}</p>
        {error.digest && <p className="mt-3 font-mono text-[11px] text-fg-subtle" dir="ltr">{t("ref", { id: error.digest })}</p>}
        <div className="mt-6 flex justify-center gap-2">
          <Button onClick={reset}><RotateCcw /> {t("retry")}</Button>
          <Button variant="secondary" asChild><Link href="/"><Home /> {t("home")}</Link></Button>
        </div>
      </div>
    </main>
  );
}
