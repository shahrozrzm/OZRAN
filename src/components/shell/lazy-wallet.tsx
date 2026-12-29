"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { LazyWalletLive } from "./lazy-wallet-live";

type Live = typeof LazyWalletLive;
type Props = Pick<React.ComponentProps<Live>, "className" | "fullWidth" | "variant">;
const load = () => import("./lazy-wallet-live").then((m) => m.LazyWalletLive);

/**
 * "Connect wallet" for public pages. The wallet code is most of the site's JavaScript, so it is downloaded when the
 * button is used, or at once for a visitor who connected before (the wallet library remembers its name) or is signed in.
 */
export function LazyWalletButton({ className, fullWidth, variant = "metal" }: Props) {
  const t = useTranslations("wallet");
  const te = useTranslations("errors.api");
  const [live, setLive] = useState<{ C: Live; open: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let gone = false, known = false;
    try { known = !!(localStorage.getItem("walletName") ?? localStorage.getItem("ozran.signedIn")); } catch { /* storage blocked: wait for the click */ }
    if (known) load().then((C) => { if (!gone) setLive((l) => l ?? { C, open: false }); }, () => { /* the button still works */ });
    return () => { gone = true; };
  }, []);
  if (live) return <live.C className={className} fullWidth={fullWidth} variant={variant} defaultOpen={live.open} />;
  async function open() {
    setBusy(true);
    try { const C = await load(); setLive({ C, open: true }); } catch { toast.error(te("network")); } finally { setBusy(false); }
  }
  const warm = () => { load().catch(() => { /* reported on click */ }); };
  return (
    <Button variant={variant} size="sm" className={cn(fullWidth && "w-full", className)} loading={busy} onClick={open} onPointerEnter={warm} onFocus={warm} data-testid="connect-wallet">
      <Wallet /> {t("connect")}
    </Button>
  );
}
