"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Layers, Repeat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";
import { useNetwork } from "@/components/providers/network-provider";
import { MainnetClosed } from "@/components/shell/mainnet-closed";
import { isServiceOpen } from "@/lib/mainnet-services";
import { cn } from "@/lib/utils";
import { DevnetTrade, PoolTrade } from "./devnet-trade";
import { SwapForm } from "./swap-form";

/**
 * The Trade page: the Jupiter swap form or a Raydium pool, depending on the network, the link and the chosen tab.
 * `link`: the query of the page address. It is empty in the first HTML; the terminal mounts this again for a linked mint.
 */
export function SwapPanel({ link: params, onPair }: { link: URLSearchParams; onPair?: (from: string, to: string) => void }) {
  const t = useTranslations("trade");
  const { network, setNetwork, mainnetEnabled } = useNetwork();
  const linkedMint = params.get("mint") ?? undefined;
  const [mode, setMode] = useState<"swap" | "pool">(linkedMint ? "pool" : "swap");
  // A link from a token page names the token's network; follow it once.
  const linkedNet = params.get("network");
  const followed = useRef(false);
  useEffect(() => {
    if (followed.current || (linkedNet !== "devnet" && linkedNet !== "mainnet")) return;
    followed.current = true;
    if (linkedNet !== network && (linkedNet === "devnet" || mainnetEnabled)) setNetwork(linkedNet);
  }, [linkedNet, network, mainnetEnabled, setNetwork]);
  if (network !== "mainnet") {
    // Jupiter has no Devnet liquidity: Devnet trading goes straight to Raydium CPMM pools.
    return (
      <div className="space-y-4">
        {params.get("output") && <Notice tone="warning" title={t("mainnetOnlyTitle")} className="mx-auto max-w-lg">{t("mainnetOnly")}</Notice>}
        <DevnetTrade initialMint={linkedMint} />
        {isServiceOpen("swaps") && <Button className="mx-auto flex w-full max-w-lg" variant="ghost" onClick={() => setNetwork("mainnet")}>{t("switchMainnet")}</Button>}
      </div>
    );
  }

  // Trades and new pools directly on Raydium are built in this browser, so the closed service is stopped here too.
  if (!isServiceOpen("swaps")) return <MainnetClosed className="mx-auto w-full max-w-lg" />;

  // Mainnet: Jupiter routes established tokens; new tokens (e.g. just created on OZRAN) trade, or get
  // their first pool, directly on Raydium CPMM until aggregators index them.
  const modeTabs = (
    <div className="mx-auto mb-3 flex w-full max-w-lg gap-1 rounded-xl border border-border bg-surface/60 p-1" role="tablist">
      {([["swap", Repeat, t("modeSwap")], ["pool", Layers, t("modePool")]] as const).map(([k, Icon, label]) => (
        <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => setMode(k)} data-testid={`mode-${k}`} className={cn("flex min-w-0 flex-auto items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium sm:flex-1 sm:text-sm", mode === k ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>
          <Icon className="size-4 shrink-0" /> {label}
        </button>
      ))}
    </div>
  );
  if (mode === "pool") return <div>{modeTabs}<PoolTrade initialMint={linkedMint} /></div>;

  return <div>{modeTabs}<SwapForm output={params.get("output")} onPair={onPair} /></div>;
}
