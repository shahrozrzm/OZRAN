"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { QrCode, Wallet as WalletIcon, LogOut, Copy, Repeat, ShieldCheck, ExternalLink, Smartphone, ChevronDown, KeyRound, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useTxText } from "@/components/shell/use-tx-text";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { ReceiveDialog } from "@/components/shell/receive-dialog";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { useAuth } from "@/components/providers/auth-provider";
import { useNetwork } from "@/components/providers/network-provider";
import { cn, copyText, shortAddress, formatNumber } from "@/lib/utils";
import { usePathname } from "@/i18n/navigation";
import { newConnectRequest, rememberConnect } from "@/lib/client/phantom-deeplink";
import { attempt } from "@/lib/client/attempt";
import { rememberAppLink } from "@/lib/client/app-link";
import { walletChosen } from "@/lib/client/account-device";

/** In-app-browser link of the form <base><encoded url>?ref=<origin> (Phantom, Solflare and Backpack universal links). */
const browseLink = (base: string) => (url: string) => `${base}${encodeURIComponent(url)}?ref=${encodeURIComponent(new URL(url).origin)}`;

/**
 * Wallets we point people to when they are not installed. Any installed wallet that implements the Solana
 * Wallet Standard (all of these do) is detected automatically and listed above; `match` pairs a detected
 * wallet with its entry here. `multichain` wallets hold Solana next to other chains, so Solana must be enabled.
 */
const KNOWN: { name: string; match: RegExp; install: string; deepLink: (url: string) => string; multichain?: boolean }[] = [
  { name: "Phantom", match: /phantom/i, install: "https://phantom.com/download", deepLink: browseLink("https://phantom.app/ul/browse/") },
  { name: "Solflare", match: /solflare/i, install: "https://solflare.com/download", deepLink: browseLink("https://solflare.com/ul/v1/browse/") },
  { name: "Backpack", match: /backpack/i, install: "https://backpack.app/download", deepLink: browseLink("https://backpack.app/ul/v1/browse/") },
  { name: "MetaMask", match: /metamask/i, install: "https://metamask.io/download", deepLink: (url) => `https://link.metamask.io/dapp/${url.replace(/^https?:\/\//, "")}`, multichain: true },
  { name: "Trust Wallet", match: /trust/i, install: "https://trustwallet.com/download", deepLink: (url) => `https://link.trustwallet.com/open_url?coin_id=501&url=${encodeURIComponent(url)}`, multichain: true },
  { name: "Coinbase Wallet", match: /coinbase/i, install: "https://www.coinbase.com/wallet/downloads", deepLink: (url) => `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(url)}`, multichain: true },
  { name: "OKX Wallet", match: /okx/i, install: "https://www.okx.com/web3", deepLink: (url) => `https://web3.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${encodeURIComponent(url)}`)}`, multichain: true },
  { name: "Bitget Wallet", match: /bitget|bitkeep/i, install: "https://web3.bitget.com/en/wallet-download", deepLink: (url) => `https://bkcode.vip?action=dapp&url=${encodeURIComponent(url)}`, multichain: true },
];
const SHOW_FIRST = 4;
/** A wallet that is new, locked or half set up may never answer. After this long the picker says what to do. */
const NO_ANSWER_MS = 12_000;
/** In a wallet's own browser the wallet appears within a moment; after this long it has no Solana for this page. */
const NOT_FOUND_MS = 5_000;

function isMobile() {
  if (typeof navigator === "undefined") return false;
  // An iPad calls itself a Mac. Without this it was offered browser extensions, which it cannot install (BUG-143).
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

/** Android's Mobile Wallet Adapter: it hands off to the wallet app, so every request needs a fresh tap. */
const MWA = "Mobile Wallet Adapter";

/** True inside a wallet's own browser (Phantom, Solflare, Backpack…): never offer a link that reopens the page there. */
function inWalletBrowser() {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return /Phantom|Solflare|Backpack|Trust|MetaMaskMobile|OKApp|BitKeep|Bitget|CoinbaseWallet/i.test(navigator.userAgent) || !!w.phantom || !!w.solflare || !!w.backpack;
}

/**
 * OZRAN opened from an iPhone's home screen. iOS keeps its storage apart from Safari, and Phantom always returns to Safari:
 * the sign-in finishes there and this app collects it when it is opened again (BUG-039, src/lib/server/app-link.ts).
 */
function onIosHomeScreen() {
  if (typeof window === "undefined" || !/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)) return false;
  return (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone), (display-mode: minimal-ui)").matches;
}

export function WalletPicker({ open, onOpenChange, signInAfterConnect = true }: { open: boolean; onOpenChange: (v: boolean) => void; signInAfterConnect?: boolean }) {
  const t = useTranslations("wallet");
  const tc = useTranslations("common");
  const txText = useTxText();
  const { wallets, select, wallet, connect, connecting, connected, publicKey } = useWallet();
  const { user } = useAuth();
  const signIn = useWalletSignIn();
  const [pending, setPending] = useState<string | null>(null);
  // Latest sign-in function (it closes over the newly connected wallet), read when the delayed sign-in fires.
  const signInRef = useRef(signIn.run);
  useEffect(() => { signInRef.current = signIn.run; });

  const detected = wallets.filter((w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable);
  // Injected wallets (extension or the wallet's own browser). The Mobile Wallet Adapter alone does not count:
  // on an Android phone the most reliable way in is still the wallet's in-app browser.
  const injected = detected.filter((w) => w.adapter.name !== MWA);
  const missing = KNOWN.filter((k) => !detected.some((d) => k.match.test(d.adapter.name)));
  const [showAll, setShowAll] = useState(false);
  const mobile = isMobile();
  const insideWallet = mobile && inWalletBrowser();
  const { network } = useNetwork();
  const homeScreen = mobile && onIosHomeScreen();
  // Adding a wallet to an account that is signed in needs that session in Safari too: only the wallet's own browser works.
  const linkFromApp = homeScreen && !!user;
  const offerOpenIn = mobile && injected.length === 0 && !insideWallet;
  // Signed in with a wallet: signing in again changes nothing here. What is missing is a wallet that can sign on this page.
  const hasWallet = !!user?.wallets.length;
  const [primary, ...others] = missing;
  const rest = insideWallet ? [] : offerOpenIn ? others : missing;
  const shown = showAll ? rest : rest.slice(0, SHOW_FIRST);

  useEffect(() => {
    if (!pending) return;
    if (connected && publicKey && wallet?.adapter.connected) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reacts to the wallet adapter (external system) finishing its connection
      setPending(null);
      onOpenChange(false);
      if (!signInAfterConnect || user) return;
      if (wallet.adapter.name === MWA) {
        // The wallet app must be opened again to sign, and phones only allow that from a tap: ask for one.
        toast(t("signInDesc"), { duration: 20_000, action: { label: t("signIn"), onClick: () => void signInRef.current("login") } });
        return;
      }
      // The user just chose to connect: ask the wallet to sign the sign-in message (a message, never a transaction).
      // A short pause lets mobile wallets finish closing their connect sheet first, or they may drop the request.
      // Not cancelled on re-render: clearing `pending` above re-runs this effect straight away.
      setTimeout(() => void signInRef.current("login"), mobile ? 450 : 0);
      return;
    } else if (!connecting && wallet?.adapter.name === pending && !connected) {
      // The wallet closed without connecting (dismissed or rejected): release the button.
      const id = setTimeout(() => setPending((p) => (p === wallet?.adapter.name && !wallet?.adapter.connected ? null : p)), 1500);
      return () => clearTimeout(id);
    }
    // signIn is recreated every render; listing it would re-run (and cancel) the delayed sign-in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, wallet?.adapter.connected, wallet?.adapter.name, connecting, connected, publicKey, onOpenChange, signInAfterConnect, user, mobile]);

  // The wallet library waits for the wallet's answer without end, and only a fresh page can ask the same wallet again.
  const [silent, setSilent] = useState<string | null>(null);
  useEffect(() => {
    if (!pending) return;
    const id = setTimeout(() => setSilent(pending), NO_ANSWER_MS);
    return () => { clearTimeout(id); setSilent(null); };
  }, [pending]);
  const [notFound, setNotFound] = useState(false);
  const searching = open && insideWallet && detected.length === 0;
  useEffect(() => {
    if (!searching) return;
    const id = setTimeout(() => setNotFound(true), NOT_FOUND_MS);
    return () => { clearTimeout(id); setNotFound(false); };
  }, [searching]);
  const reload = <Button size="sm" variant="secondary" onClick={() => window.location.reload()} data-testid="wallet-reload"><RefreshCw /> {t("reload")}</Button>;

  const locale = useLocale();
  const pathname = usePathname();
  // Phone browser: Phantom opens to approve and then sends the user back here (see /auth/phantom).
  const phantomConnect = useMemo(
    () => (open && offerOpenIn && !linkFromApp && typeof window !== "undefined" ? newConnectRequest(locale, homeScreen) : null),
    [open, offerOpenIn, linkFromApp, homeScreen, locale],
  );
  const leftForSafari = useRef(false);
  useEffect(() => {
    if (user && leftForSafari.current) { leftForSafari.current = false; onOpenChange(false); }
  }, [user, onOpenChange]);
  const returnTo = () => {
    if (pathname === "/auth") return new URLSearchParams(window.location.search).get("next") ?? "/app";
    return pathname + window.location.search;
  };

  const openInApp = (k: (typeof KNOWN)[number], big = false, secondary = false) =>
    (
      <Button size={big ? "lg" : "sm"} variant={big && !secondary ? "metal" : "secondary"} className={cn(big && "w-full")} asChild>
        <a href={k.deepLink(window.location.href)} data-testid={big ? "open-in-wallet-primary" : undefined} aria-label={t("openInApp", { wallet: k.name })}><Smartphone /> {big ? t("openInApp", { wallet: k.name }) : t("openShort")}</a>
      </Button>
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t("chooseWallet")} description={t("chooseWalletDesc")}>
        <div className="space-y-2" data-testid="wallet-picker">
          {/* Phones: no extension exists, so the wallet's own in-app browser is the way in. */}
          {offerOpenIn && primary && (
            <div className="space-y-3 rounded-xl border border-accent/30 bg-accent/5 p-4">
              {hasWallet && !linkFromApp && (
                <>
                  <p className="text-sm text-fg-muted" data-testid="sign-in-wallet-app">{t("signInsideWallet", { wallet: primary.name })}</p>
                  {openInApp(primary, true)}
                  {phantomConnect && <div className="flex items-center gap-3 text-[11px] uppercase tracking-widest text-fg-subtle"><span className="h-px flex-1 bg-border" />{t("or")}<span className="h-px flex-1 bg-border" /></div>}
                </>
              )}
              {phantomConnect && (
                <>
                  <Button size="lg" variant={hasWallet ? "secondary" : "metal"} className="w-full" asChild>
                    <a href={phantomConnect.href} onClick={() => {
                      if (!phantomConnect.appSecret) return rememberConnect(phantomConnect, returnTo());
                      leftForSafari.current = true;
                      rememberAppLink(phantomConnect.appSecret);
                    }} data-testid="phantom-connect">
                      <Smartphone /> {t(hasWallet ? "addAnother" : "connectPhantom")}
                    </a>
                  </Button>
                  {!hasWallet && <><p className="text-xs text-fg-muted" data-testid={homeScreen ? "home-screen-steps" : undefined}>{t(homeScreen ? "homeScreenSteps" : "connectPhantomHint")}</p>
                  <div className="flex items-center gap-3 text-[11px] uppercase tracking-widest text-fg-subtle"><span className="h-px flex-1 bg-border" />{t("or")}<span className="h-px flex-1 bg-border" /></div></>}
                </>
              )}
              {hasWallet && !linkFromApp ? null : linkFromApp
                ? <p className="text-sm text-fg-muted" data-testid="home-screen-hint">{t("homeScreenHint")}</p>
                : <p className="text-sm text-fg-muted">{t("mobileHint")}</p>}
              {(!hasWallet || linkFromApp) && openInApp(primary, true, !!phantomConnect)}
            </div>
          )}
          {detected.map((w) => (
            <button
              key={w.adapter.name}
              disabled={pending === w.adapter.name && connecting}
              onClick={async () => {
                setPending(w.adapter.name);
                try {
                  const settled = walletChosen();
                  if (settled) await settled;
                  if (wallet?.adapter.name === w.adapter.name && !w.adapter.connected) await connect();
                  // At once: the wallet selected before reports "disconnected" a moment later, which would clear this choice.
                  else flushSync(() => select(w.adapter.name as WalletName));
                } catch (e) {
                  setPending(null);
                  const m = (e as Error).message;
                  if (!/reject/i.test(m)) toast.error(m ? txText(m) : t("connectFailed"));
                }
              }}
              className="flex w-full items-center gap-3 rounded-xl border border-border bg-surface-2/50 p-3 text-start transition-colors hover:border-border-strong hover:bg-surface-2 active:scale-[0.99] disabled:opacity-60"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={w.adapter.icon} alt="" className="size-8 rounded-lg" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{w.adapter.name === MWA ? t("mwaName") : w.adapter.name}</span>
                {w.adapter.name === MWA && <span className="block text-xs text-fg-subtle">{t("mwaDesc")}</span>}
              </span>
              <span className="text-xs text-positive">{pending === w.adapter.name && connecting ? t("connecting") : t("detected")}</span>
            </button>
          ))}

          {silent && silent === pending && (
            <div className="space-y-2 rounded-xl border border-warning/40 bg-warning/5 p-4 text-sm" role="status" data-testid="wallet-no-answer">
              <p>{t("noAnswer", { wallet: silent === MWA ? t("mwaName") : silent })}</p>
              {reload}
            </div>
          )}
          {insideWallet && notFound && detected.length === 0 && (
            <div className="space-y-2 rounded-xl border border-warning/40 bg-warning/5 p-4 text-sm" role="status" data-testid="wallet-not-found">
              <p>{t("notFoundInside")}</p>
              {reload}
            </div>
          )}
          {insideWallet && !notFound && detected.length === 0 && <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-fg-muted" data-testid="wallet-detecting">{t("detecting")}</p>}
          {!mobile && detected.length === 0 && <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-fg-muted">{t("noWallets")}</p>}

          {shown.map((k) => (
            <div key={k.name} className="flex items-center gap-3 rounded-xl border border-border p-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-surface-3"><WalletIcon className="size-4 text-fg-muted" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{k.name}</span>
                {(!mobile || k.multichain) && <span className="block text-xs text-fg-subtle">{mobile ? t("enableSolana") : t("notInstalled")}{!mobile && k.multichain && <> · {t("enableSolana")}</>}</span>}
              </span>
              {mobile ? openInApp(k) : (
                <Button size="sm" variant="ghost" asChild>
                  <a href={k.install} target="_blank" rel="noopener noreferrer">{t("install")} <ExternalLink /></a>
                </Button>
              )}
            </div>
          ))}
          {rest.length > shown.length && (
            <button type="button" onClick={() => setShowAll(true)} className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-border p-2.5 text-sm text-fg-muted hover:border-border-strong hover:text-fg" data-testid="more-wallets">
              {t("moreWallets", { n: formatNumber(rest.length - shown.length, locale) })} <ChevronDown className="size-4" />
            </button>
          )}
          {offerOpenIn && (
            <div className="flex items-center gap-3 rounded-xl border border-dashed border-border p-3" data-testid="other-wallet">
              <span className="min-w-0 flex-1 text-xs text-fg-muted">{t("otherWallet")}</span>
              <Button size="sm" variant="ghost" onClick={() => { void copyText(window.location.href).then((ok) => (ok ? toast.success(tc("copied")) : toast.error(tc("copyFailed")))); }}><Copy /> {t("copyPage")}</Button>
            </div>
          )}
          {!mobile && missing.length > 0 && (
            <div className="flex items-center gap-3 rounded-xl border border-dashed border-border p-3" data-testid="just-installed">
              <span className="min-w-0 flex-1 text-xs text-fg-muted">{t("justInstalled")}</span>
              {reload}
            </div>
          )}
          {network === "devnet" && <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-fg-muted" data-testid="devnet-wallet-hint">{t("devnetHint")}</p>}
          <p className="flex items-center gap-2 pt-2 text-xs text-fg-subtle"><KeyRound className="size-3.5" /> {t("signInNote")}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function useWalletSignIn() {
  const t = useTranslations("wallet");
  const txText = useTxText();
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
      else toast.error(txText(msg));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

const noChange = () => () => {};
function signedInBefore() {
  try { return !!localStorage.getItem("ozran.signedIn"); } catch { return false; }
}

/**
 * `account`: for the header and the menu, which say who is here. Someone signed in without a wallet connected in this
 * browser then sees their account's wallet and its balance (BUG-049). Elsewhere the button stands where something is
 * signed, and stays "Connect wallet".
 */
export function WalletButton({ className, fullWidth, variant = "metal", defaultOpen = false, account = false }: { className?: string; fullWidth?: boolean; variant?: "metal" | "secondary" | "outline"; defaultOpen?: boolean; account?: boolean }) {
  const t = useTranslations("wallet");
  const locale = useLocale();
  const tn = useTranslations("nav");
  const tc = useTranslations("common");
  const { publicKey: signer, disconnect, wallet, connected: ready } = useWallet();
  const mine = useMyWallet();
  const connected = ready && !!signer;
  const publicKey = connected ? signer : account ? mine.key : null;
  const { connection } = useConnection();
  const { network } = useNetwork();
  const { user, logout, loading } = useAuth();
  // Signed in at the last visit: until the session is read, do not say "Connect wallet".
  const expected = useSyncExternalStore(noChange, signedInBefore, () => false);
  const [open, setOpen] = useState(defaultOpen);
  const [receiving, setReceiving] = useState(false);
  const [read, setRead] = useState<{ of: string; sol: number } | null>(null);
  const signIn = useWalletSignIn();
  const address = publicKey?.toBase58();
  const linked = useMemo(() => !!user?.wallets.some((w) => w.address === address), [user, address]);

  useEffect(() => {
    if (!publicKey) return;
    let cancelled = false;
    const of = `${connection.rpcEndpoint}:${publicKey.toBase58()}`;
    connection.getBalance(publicKey).then((b) => !cancelled && setRead({ of, sol: b / LAMPORTS_PER_SOL })).catch(() => !cancelled && setRead(null));
    return () => { cancelled = true; };
  }, [publicKey, connection]);
  // Never the balance of the wallet or the network shown before.
  const balance = read && read.of === `${connection.rpcEndpoint}:${address}` ? read.sol : null;

  if (account && loading && expected && !address) return <Skeleton className={cn("h-9 w-28 rounded-xl", fullWidth && "w-full", className)} />;
  if (!address) {
    return (
      <>
        <Button variant={variant} size={fullWidth && !account ? "lg" : "sm"} className={cn(fullWidth && "w-full", className)} onClick={() => setOpen(true)} data-testid="connect-wallet">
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
          <Button variant="secondary" size="sm" className={cn("font-mono", fullWidth && "w-full", className)} data-testid="wallet-menu">
            {!connected ? <WalletIcon /> : wallet?.adapter.icon && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={wallet.adapter.icon} alt="" className="size-4 rounded" />
            )}
            <span dir="ltr">{shortAddress(address)}</span>
            <ChevronDown className="opacity-60" />
          </Button>
        </DropdownTrigger>
        <DropdownContent className="w-64">
          <DropdownLabel>{connected ? <>{wallet?.adapter.name} · {t("connected")}</> : t("accountWallet")}</DropdownLabel>
          <div className="px-2.5 pb-2">
            <p className="select-all break-all font-mono text-xs text-fg-muted" dir="ltr" data-testid="wallet-address">{address}</p>
            <p className="sensitive mt-1 text-sm tabular">{t("balance")}: {balance == null ? "—" : `${balance.toLocaleString(locale, { maximumFractionDigits: 4 })} SOL`}</p>
            {!connected && <p className="mt-2 text-xs text-fg-subtle" data-testid="wallet-not-connected">{t("accountWalletHint")}</p>}
          </div>
          <DropdownSeparator />
          {!user && (
            <DropdownItem onSelect={() => void signIn.run("login")}><ShieldCheck /> {t("signIn")}</DropdownItem>
          )}
          {connected && user && !linked && (
            <DropdownItem onSelect={() => void signIn.run("link")} data-testid="wallet-link"><ShieldCheck /> {t("linkThis")}</DropdownItem>
          )}
          <DropdownItem onSelect={() => setReceiving(true)} data-testid="wallet-receive"><QrCode /> {t("receive.title")}</DropdownItem>
          <DropdownItem onSelect={() => { void copyText(address).then((ok) => (ok ? toast.success(tc("copied")) : toast.error(tc("copyFailed")))); }}><Copy /> {t("copyAddress")}</DropdownItem>
          <DropdownItem onSelect={() => setOpen(true)} data-testid="wallet-change">{connected ? <Repeat /> : <WalletIcon />} {t(connected ? "change" : "connectToSign")}</DropdownItem>
          <DropdownSeparator />
          {connected && <DropdownItem onSelect={() => void attempt(disconnect)}><LogOut /> {t("disconnect")}</DropdownItem>}
          {user && <DropdownItem onSelect={() => void attempt(logout)} className="text-negative data-[highlighted]:text-negative"><LogOut /> {tn("signOut")}</DropdownItem>}
        </DropdownContent>
      </Dropdown>
      {/* Second, as in the return above: connecting swaps the two, and the picker must live on to finish the sign-in. */}
      <WalletPicker open={open} onOpenChange={setOpen} />
      <ReceiveDialog address={address} network={network} open={receiving} onOpenChange={setReceiving} />
    </>
  );
}
