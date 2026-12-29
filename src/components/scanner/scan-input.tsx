"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import type { NetworkId } from "@/lib/env";

export function ScanInput({ initial, network, onNetwork, onScan, placeholder, busy, label }: {
  initial?: string; network: NetworkId; onNetwork: (n: NetworkId) => void; onScan: (address: string) => void; placeholder: string; busy?: boolean; label: string;
}) {
  const tc = useTranslations("common");
  const [value, setValue] = useState(initial ?? "");
  const [err, setErr] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- input follows the address in the URL when it changes
  useEffect(() => { if (initial) setValue(initial); }, [initial]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const v = value.trim();
    if (!isValidSolanaAddress(v)) return setErr(tc("invalidAddress"));
    setErr(null);
    onScan(v);
  };
  return (
    <form onSubmit={submit} className="card p-3 sm:p-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
          <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} className="h-12 ps-10 font-mono text-[13px] placeholder:font-sans" dir="ltr" aria-label={placeholder} aria-invalid={!!err} spellCheck={false} autoComplete="off" data-testid="scan-input" />
        </div>
        <Select value={network} onChange={(e) => onNetwork(e.target.value as NetworkId)} className="h-12 sm:w-36" aria-label={tc("network")}>
          <option value="mainnet">{tc("mainnet")}</option>
          <option value="devnet">{tc("devnet")}</option>
        </Select>
        <Button type="submit" size="lg" variant="metal" loading={busy} data-testid="scan-submit">{label}</Button>
      </div>
      {err && <p className="mt-2 text-xs text-negative" role="alert">{err}</p>}
    </form>
  );
}
