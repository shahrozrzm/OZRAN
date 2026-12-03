"use client";
import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { Wallet as WalletIcon, LogOut, Copy, Repeat, ShieldCheck, ExternalLink, Smartphone, ChevronDown, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { useAuth } from "@/components/providers/auth-provider";
import { useNetwork } from "@/components/providers/network-provider";
import { cn, shortAddress } from "@/lib/utils";

const KNOWN = [
  { name: "Phantom", install: "https://phantom.com/download", deepLink: (url: string) => `https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(new URL(url).origin)}` },
  { name: "Solflare", install: "https://solflare.com/download", deepLink: (url: string) => `https://solflare.com/ul/v1/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(new URL(url).origin)}` },
  { name: "Backpack", install: "https://backpack.app/download", deepLink: null },
];

function isMobile() {
  return typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function WalletPicker({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const t = useTranslations("wallet");
  const { wallets, select, wallet, connecting } = useWallet();
  const [pending, setPending] = useState<string | null>(null);

  const detected = wallets.filter((w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable);
  const missing = KNOWN.filter((k) => !detected.some((d) => d.adapter.name === k.name));
  const mobile = isMobile();
  const { network } = useNetwork();

  useEffect(() => {
    if (pending && wallet?.adapter.connected) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reacts to the wallet adapter (external system) finishing its connection
      setPending(null);
      onOpenChange(false);
    }
  }, [pending, wallet?.adapter.connected, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t("chooseWallet")} description={t("chooseWalletDesc")}>
        <div className="space-y-2" data-testid="wallet-picker">
          {detected.map((w) => (
            <button
              key={w.adapter.name}
              onClick={async () => {
                setPending(w.adapter.name);
                try {
                  if (wallet?.adapter.name === w.adapter.name && !w.adapter.connected) await w.adapter.connect();
                  else select(w.adapter.name as WalletName);
                } catch (e) {
                  setPending(null);
                  toast.error((e as Error).message);
                }
              }}
              className="flex w-full items-center gap-3 rounded-xl border border-border bg-surface-2/50 p-3 text-start transition-colors hover:border-border-strong hover:bg-surface-2"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={w.adapter.icon} alt="" className="size-8 rounded-lg" />
              <span className="flex-1 font-medium">{w.adapter.name}</span>
              <span className="text-xs text-positive">{pending === w.adapter.name && connecting ? t("connecting") : t("detected")}</span>
            </button>
          ))}
          {detected.length === 0 && <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-fg-muted">{t("noWallets")}</p>}

          {missing.map((k) => (
            <div key={k.name} className="flex items-center gap-3 rounded-xl border border-border p-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-surface-3"><WalletIcon className="size-4 text-fg-muted" /></span>
              <span className="flex-1">
                <span className="block font-medium">{k.name}</span>
                <span className="text-xs text-fg-subtle">{t("notInstalled")}</span>
              </span>
              {mobile && k.deepLink ? (
                <Button size="sm" variant="secondary" asChild>
                  <a href={k.deepLink(window.location.href)}><Smartphone /> {t("openInApp", { wallet: k.name })}</a>
                </Button>
              ) : (
                <Button size="sm" variant="ghost" asChild>
                  <a href={k.install} target="_blank" rel="noopener noreferrer">{t("install")} <ExternalLink /></a>
                </Button>
              )}
            </div>
          ))}
          {mobile && <p className="pt-1 text-xs text-fg-subtle">{t("mobileHint")}</p>}
          {network === "devnet" && <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-fg-muted" data-testid="devnet-wallet-hint">{t("devnetHint")}</p>}
          <p className="flex items-center gap-2 pt-2 text-xs text-fg-subtle"><KeyRound className="size-3.5" /> {t("chooseWalletDesc")}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function useWalletSignIn() {
  const t = useTranslations("wallet");
  const { signInWithWallet } = useAuth();
  const [busy, setBusy] = useState(false);
  const run = async (purpose: "login" | "link" = "login") => {
    setBusy(true);
    try {
      await signInWithWallet(purpose);
      toast.success(t("signedIn"));
      return true;
    } catch (e) {
      const msg = (e as Error).message;
      if (msg === "WALLET_CANNOT_SIGN") toast.error(t("cannotSign"));
      else if (/reject/i.test(msg)) toast.error(t("rejected"));
      else toast.error(msg);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

export function WalletButton({ className, fullWidth, variant = "metal" }: { className?: string; fullWidth?: boolean; variant?: "metal" | "secondary" | "outline" }) {
  const t = useTranslations("wallet");
  const tn = useTranslations("nav");
  const { publicKey, disconnect, wallet, connected } = useWallet();
  const { connection } = useConnection();
  const { network } = useNetwork();
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const signIn = useWalletSignIn();
  const address = publicKey?.toBase58();
  const linked = useMemo(() => !!user?.wallets.some((w) => w.address === address), [user, address]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- balance is read from the RPC (external system) for the connected key
    if (!publicKey) return setBalance(null);
    let cancelled = false;
    connection.getBalance(publicKey).then((b) => !cancelled && setBalance(b / LAMPORTS_PER_SOL)).catch(() => !cancelled && setBalance(null));
    return () => { cancelled = true; };
  }, [publicKey, connection, network]);

  if (!connected || !address) {
    return (
      <>
        <Button variant={variant} size="sm" className={cn(fullWidth && "w-full", className)} onClick={() => setOpen(true)} data-testid="connect-wallet">
          <WalletIcon /> {t("connect")}
        </Button>
        <WalletPicker open={open} onOpenChange={setOpen} />
      </>
    );
  }

  return (
    <>
      <Dropdown>
        <DropdownTrigger asChild>
          <Button variant="secondary" size="sm" className={cn("font-mono", fullWidth && "w-full", className)}>
            {wallet?.adapter.icon && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={wallet.adapter.icon} alt="" className="size-4 rounded" />
            )}
            <span dir="ltr">{shortAddress(address)}</span>
            <ChevronDown className="opacity-60" />
          </Button>
        </DropdownTrigger>
        <DropdownContent className="w-64">
          <DropdownLabel>{wallet?.adapter.name} · {t("connected")}</DropdownLabel>
          <div className="px-2.5 pb-2">
            <p className="font-mono text-xs text-fg-muted" dir="ltr">{shortAddress(address, 8, 8)}</p>
            <p className="mt-1 text-sm tabular">{t("balance")}: {balance == null ? "—" : `${balance.toLocaleString(undefined, { maximumFractionDigits: 4 })} SOL`}</p>
          </div>
          <DropdownSeparator />
          {!user && (
            <DropdownItem onSelect={() => void signIn.run("login")}><ShieldCheck /> {t("signIn")}</DropdownItem>
          )}
          {user && !linked && (
            <DropdownItem onSelect={() => void signIn.run("link")}><ShieldCheck /> {t("signIn")}</DropdownItem>
          )}
          <DropdownItem onSelect={() => { void navigator.clipboard.writeText(address); toast.success(t("copyAddress")); }}><Copy /> {t("copyAddress")}</DropdownItem>
          <DropdownItem onSelect={() => setOpen(true)}><Repeat /> {t("change")}</DropdownItem>
          <DropdownSeparator />
          <DropdownItem onSelect={() => void disconnect()}><LogOut /> {t("disconnect")}</DropdownItem>
          {user && <DropdownItem onSelect={() => void logout()} className="text-negative data-[highlighted]:text-negative"><LogOut /> {tn("signOut")}</DropdownItem>}
        </DropdownContent>
      </Dropdown>
      <WalletPicker open={open} onOpenChange={setOpen} />
    </>
  );
}
