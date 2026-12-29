"use client";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { reportError } from "@/components/providers/error-reporter";
import { isFileLoadError, reloadOnce } from "@/lib/client/file-load-error";

/** Friendly fallback for unexpected errors. Shows only the opaque digest, never error details. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("errors");
  // The browser remembers a file that failed, so `reset` alone would show this page again even with a good connection.
  const file = isFileLoadError(error);
  useEffect(() => {
    if (file && reloadOnce()) return;
    console.error("[ui] unhandled error", error.digest ?? "");
    reportError(error);
  }, [error, file]);
  return (
    <main className="grid min-h-[70dvh] place-items-center px-6 py-16 text-center">
      <div className="max-w-md">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl border border-border bg-surface-2 text-warning"><AlertTriangle className="size-6" /></span>
        <h1 className="mt-5 font-display text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="mt-2 text-sm text-fg-muted">{file ? t("api.network") : t("body")}</p>
        {error.digest && <p className="mt-3 font-mono text-[11px] text-fg-subtle" dir="ltr">{t("ref", { id: error.digest })}</p>}
        <div className="mt-6 flex justify-center gap-2">
          <Button onClick={file ? () => location.reload() : reset}><RotateCcw /> {t("retry")}</Button>
          <Button variant="secondary" asChild><Link href="/"><Home /> {t("home")}</Link></Button>
        </div>
      </div>
    </main>
  );
}
