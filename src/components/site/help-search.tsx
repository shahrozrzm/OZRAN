"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Input } from "@/components/ui/input";
import { searchHelp, type HelpEntry } from "@/lib/help-search";

/** Finds guides and questions as you type. Everything searched is already on the page, so nothing you type is sent anywhere. */
export function HelpSearch({ entries }: { entries: HelpEntry[] }) {
  const t = useTranslations("help");
  const [q, setQ] = useState("");
  const box = useRef<HTMLInputElement>(null);
  // The box is on the page before its script is. Text typed in that gap stays visible but React never hears of it, so read it once.
  useEffect(() => {
    const early = box.current?.value;
    if (early) queueMicrotask(() => setQ((now) => now || early));
  }, []);
  const hits = useMemo(() => searchHelp(entries, q), [entries, q]);
  const active = q.trim().length >= 2;
  return (
    <div role="search">
      <div className="relative">
        <Search className="pointer-events-none absolute inset-y-0 start-4 my-auto size-4 text-fg-subtle" aria-hidden />
        <Input ref={box} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("placeholder")} aria-label={t("placeholder")} className="h-12 ps-11 text-base" data-testid="help-search" />
      </div>
      <p className="sr-only" aria-live="polite">{active ? t("results", { n: hits.length }) : ""}</p>
      {active && (
        <div className="card mt-2 overflow-hidden" data-testid="help-results">
          {!hits.length ? <p className="p-5 text-sm text-fg-muted">{t("noResults")}</p> : (
            <ul className="divide-y divide-border">{hits.map((h) => (
              <li key={h.href}><Link href={h.href} className="block px-5 py-3.5 hover:bg-surface-2"><span className="block text-sm font-medium">{h.title}</span><span className="mt-0.5 line-clamp-2 text-xs text-fg-muted">{h.text}</span></Link></li>
            ))}</ul>
          )}
        </div>
      )}
    </div>
  );
}
