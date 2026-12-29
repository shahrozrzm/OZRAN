"use client";
import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Dialog as D } from "radix-ui";
import { Search, ScanSearch, Wallet, ArrowRight, Loader2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { NAV } from "./nav-config";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { api } from "@/lib/client/api";
import { cn, formatUsd } from "@/lib/utils";
import { TokenIcon } from "@/components/market/token-icon";

type Hit = { id: string; symbol: string; name: string; icon: string | null; priceUsd: number | null; verified?: boolean };

export function SearchPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const t = useTranslations("nav");
  const tc = useTranslations("common");
  const ts = useTranslations("search");
  const locale = useLocale();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [loading, setLoading] = useState(false);
  /** Why the token search failed (already in the reader's language), so it is not shown as "no results" (BUG-019). */
  const [searchError, setSearchError] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- palette state resets each time it closes
    if (!open) { setQ(""); setHits([]); setSearchError(null); setCursor(0); }
  }, [open]);

  useEffect(() => {
    const query = q.trim();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- search results come from the network; clearing on short queries is part of that sync
    if (query.length < 2) { setHits([]); setSearchError(null); return; }
    setLoading(true);
    const ctl = new AbortController();
    const id = setTimeout(async () => {
      try {
        const d = await api<{ items: Hit[] }>(`/api/market/search?q=${encodeURIComponent(query)}`, { signal: ctl.signal });
        setHits(d.items.slice(0, 8));
        setSearchError(null);
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return; // a newer query took over
        setHits([]);
        setSearchError((e as Error)?.message || String(e)); // api() errors arrive translated (ApiErrorLocalizer)
      } finally {
        setLoading(false);
      }
    }, 220);
    return () => { clearTimeout(id); ctl.abort(); };
  }, [q]);

  const pages = useMemo(() => {
    const flat = NAV.flatMap((n) => (n.children ? n.children : [n]));
    const query = q.trim().toLowerCase();
    return flat.filter((p) => !query || t(p.key).toLowerCase().includes(query)).slice(0, query ? 6 : 8);
  }, [q, t]);

  const isAddr = isValidSolanaAddress(q.trim());
  type Action = { key: string; label: React.ReactNode; icon: React.ReactNode; go: () => void };
  const actions: Action[] = [
    ...(isAddr
      ? [
          { key: "scan-token", label: ts("scanAsToken"), icon: <ScanSearch className="size-4" />, go: () => router.push(`/app/scanner/token?address=${q.trim()}`) },
          { key: "scan-wallet", label: ts("scanAsWallet"), icon: <Wallet className="size-4" />, go: () => router.push(`/app/scanner/wallet?address=${q.trim()}`) },
        ]
      : []),
    ...hits.map((h) => ({
      key: `tok-${h.id}`,
      label: (
        <span className="flex w-full items-center gap-2">
          <span className="font-medium text-fg">{h.symbol}</span>
          <span className="truncate text-fg-subtle">{h.name}</span>
          <span className="ms-auto tabular text-fg-muted">{formatUsd(h.priceUsd, locale)}</span>
        </span>
      ),
      icon: <TokenIcon src={h.icon} symbol={h.symbol} size={20} />,
      go: () => router.push(`/app/market/${h.id}`),
    })),
    ...pages.map((p) => {
      const Icon = p.icon;
      return { key: `page-${p.key}`, label: t(p.key), icon: <Icon className="size-4" />, go: () => router.push(p.href) };
    }),
  ];

  const run = (a: Action) => { onOpenChange(false); a.go(); };

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
        <D.Content className="fixed inset-x-3 top-[10vh] z-50 mx-auto max-w-xl overflow-hidden rounded-2xl border border-border bg-bg-elevated shadow-2xl outline-none" aria-describedby={undefined}>
          <D.Title className="sr-only">{tc("search")}</D.Title>
          <div className="flex items-center gap-3 border-b border-border px-4">
            <Search className="size-4 text-fg-subtle" />
            <input
              autoFocus
              value={q}
              onChange={(e) => { setQ(e.target.value); setCursor(0); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(c + 1, actions.length - 1)); }
                if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
                if (e.key === "Enter" && actions[cursor]) run(actions[cursor]);
              }}
              placeholder={tc("searchPlaceholder")}
              className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-fg-subtle"
              data-testid="search-input"
            />
            {loading && <Loader2 className="size-4 animate-spin text-fg-subtle" />}
          </div>
          <ul className="max-h-[60vh] overflow-y-auto p-2 scrollbar-thin" role="listbox">
            {searchError && <li role="alert" className="mx-1 mb-1 rounded-xl border border-warning/30 bg-warning/8 px-3 py-2.5 text-sm text-warning" data-testid="search-error">{searchError}</li>}
            {actions.length === 0 && !searchError && <li className="px-3 py-8 text-center text-sm text-fg-muted">{ts("noResults")}</li>}
            {actions.map((a, i) => (
              <li key={a.key} role="option" aria-selected={i === cursor}>
                <button onMouseEnter={() => setCursor(i)} onClick={() => run(a)} className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm text-fg-muted", i === cursor && "bg-surface-2 text-fg")}>
                  <span className="flex size-5 items-center justify-center">{a.icon}</span>
                  <span className="min-w-0 flex-1 truncate">{a.label}</span>
                  <ArrowRight className="size-3.5 opacity-40 rtl:rotate-180" />
                </button>
              </li>
            ))}
          </ul>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
