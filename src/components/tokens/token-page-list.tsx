"use client";
import { useState } from "react";
import { ArrowRight, ScanSearch, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link } from "@/i18n/navigation";
import { addressIn } from "@/lib/address-in";

export interface TokenGroup { kind: string; title: string; items: { mint: string; name: string; symbol: string }[] }

/** The tokens with a page of their own, with a search in the list. An address that is not in it leads to the live scanner. */
export function TokenPageList({ groups, texts }: { groups: TokenGroup[]; texts: { search: string; none: string; checkThis: string } }) {
  const [query, setQuery] = useState("");
  const address = addressIn(query);
  const word = query.trim().replace(/^\$/, "").toLowerCase();
  const fits = (c: TokenGroup["items"][number]) => address ? c.mint === address : `${c.name}\n${c.symbol}`.toLowerCase().includes(word);
  const shown = groups.map((g) => ({ ...g, items: g.items.filter(fits) })).filter((g) => g.items.length > 0);
  return (
    <>
      <div className="relative mt-8 max-w-xl" role="search">
        <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
        <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={texts.search} aria-label={texts.search} dir="auto" maxLength={200} className="h-12 px-10" autoComplete="off" autoCapitalize="none" spellCheck={false} data-testid="token-page-search" />
      </div>
      <div role="status">
        {shown.length === 0 && (
          <div className="card mt-6 max-w-xl p-5" data-testid="token-page-none">
            {address
              ? <Button asChild><Link href={`/app/scanner/token?address=${address}&network=mainnet`} prefetch={false}><ScanSearch aria-hidden />{texts.checkThis}</Link></Button>
              : <p className="text-sm text-fg-muted">{texts.none}</p>}
          </div>
        )}
      </div>
      {shown.map((g) => (
        <section key={g.kind} className="mt-12" aria-labelledby={`kind-${g.kind}`}>
          <h2 id={`kind-${g.kind}`} className="font-display text-2xl font-semibold">{g.title}</h2>
          <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.items.map((c) => (
              <li key={c.mint}><Link href={`/token/${c.mint}`} prefetch={false} className="card group flex h-full items-center gap-3 px-4 py-3.5" data-testid="token-page-link">
                <span className="min-w-0 flex-1"><bdi className="block truncate font-medium">{c.name}</bdi><bdi className="mt-0.5 block text-xs text-fg-muted">{c.symbol}</bdi></span>
                <ArrowRight className="size-4 shrink-0 text-fg-subtle group-hover:text-fg rtl:-scale-x-100" aria-hidden />
              </Link></li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
