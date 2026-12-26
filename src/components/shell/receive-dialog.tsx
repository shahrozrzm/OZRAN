"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/misc";
import { Qr } from "@/components/ui/qr";
import { copyText } from "@/lib/utils";

/**
 * Where to send coins to: the whole address, as a code and as text. A wallet has the same address on every Solana
 * network; a vault is an account that exists on one network only, so what is sent to it on another is out of reach.
 */
export function ReceiveDialog({ address, network, vault = false, open, onOpenChange }: { address: string; network: "devnet" | "mainnet"; vault?: boolean; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("wallet.receive");
  const tc = useTranslations("common");
  const [done, setDone] = useState<"copied" | "copyFailed" | null>(null);
  const net = tc(network);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t(vault ? "vaultTitle" : "title")} description={t("desc")} data-testid="receive-dialog">
        <div className="grid justify-items-center gap-4">
          <Qr text={address} label={t("qr")} />
          <p className="w-full select-all break-all rounded-xl border border-border bg-surface-2/60 p-3 text-center font-mono text-sm" dir="ltr" data-testid="receive-address">{address}</p>
          <Button className="w-full" onClick={async () => { setDone((await copyText(address)) ? "copied" : "copyFailed"); setTimeout(() => setDone(null), 2000); }}>{done === "copied" ? <Check /> : <Copy />} <span aria-live="polite">{done ? tc(done) : t("copy")}</span></Button>
          <Notice tone={vault ? "warning" : "neutral"} className="w-full">{t(vault ? "vaultNote" : "note", { network: net })}</Notice>
        </div>
      </DialogContent>
    </Dialog>
  );
}
