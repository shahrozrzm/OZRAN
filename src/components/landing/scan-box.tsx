"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { addressIn } from "@/lib/address-in";

/**
 * The shortest way from the first page to a result. A plain form with an address of its own: it also works while the
 * page's scripts are still loading. Always Mainnet, where the tokens are that people ask about.
 */
export function ScanBox() {
  const t = useTranslations("landing");
  const ts = useTranslations("scanner.token");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [wrong, setWrong] = useState(false);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const address = addressIn(String(new FormData(e.currentTarget).get("address") ?? ""));
    setWrong(!address);
    if (address) router.push(`/app/scanner/token?address=${address}&network=mainnet`);
  };

  return (
    <form action={`/${locale}/app/scanner/token`} method="get" onSubmit={submit} className="card glass max-w-xl p-3 sm:p-4" data-testid="home-scan">
      <label htmlFor="home-scan-address" className="block px-1 text-sm font-semibold">{t("scanTitle")}</label>
      <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
          <Input id="home-scan-address" name="address" required placeholder={ts("placeholder")} dir="auto" className="h-12 px-10 font-mono text-[13px] placeholder:font-sans" aria-invalid={wrong} aria-describedby={wrong ? "home-scan-error" : "home-scan-note"} spellCheck={false} autoComplete="off" autoCapitalize="none" onChange={() => setWrong(false)} />
        </div>
        <input type="hidden" name="network" value="mainnet" />
        <Button type="submit" size="lg" variant="metal">{ts("scan")}</Button>
      </div>
      {wrong
        ? <p id="home-scan-error" role="alert" className="mt-2 px-1 text-xs text-negative">{tc("invalidAddress")}</p>
        : <p id="home-scan-note" className="mt-2 px-1 text-xs leading-relaxed text-fg-muted">{t("scanNote")}</p>}
    </form>
  );
}
