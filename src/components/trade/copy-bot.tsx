"use client";
import { deviceStore } from "@/lib/client/device-store";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { PublicKey } from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { toast } from "sonner";
import { Bell, Bot, Check, ExternalLink, FlaskConical, Loader2, Power, ShieldCheck, SlidersHorizontal, X } from "lucide-react";
import { useTxText } from "@/components/shell/use-tx-text";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/input";
import { Notice, Switch } from "@/components/ui/misc";
import { WalletButton } from "@/components/shell/wallet-button";
import { executeCopy, previewCopy, type CopyPlan, type CopyPreview } from "@/lib/client/copy-exec";
import { capBuy, dayKey, DEFAULT_BOT, screenMint, screenQuote, screenSignal, type BotSettings, type SkipReason } from "@/lib/copy-trade/bot";
import { emptyBook, paperBuy, paperSell, parseBook, serializeBook, type PaperBook } from "@/lib/copy-trade/paper";
import { explorerUrl } from "@/lib/solana/constants";
import { PaperBookView } from "./paper-book";
import { useRecordTrade } from "./use-record-trade";
import { parseAmount } from "@/lib/solana/token-builder";
import { cn, fromBaseUnits, shortAddress } from "@/lib/utils";

export type BotSignalIn = { signature: string; blockTime: number | null; side: "buy" | "sell"; mint: string; decimals: number; soldShareBps: number | null; label: string; slippageBps: number; suggestedLamports: string | null };

type Item = {
  s: BotSignalIn;
  status: "checking" | "ready" | "skipped" | "sending" | "sent" | "failed" | "paper";
  reason?: SkipReason;
  plan?: CopyPlan;
  preview?: CopyPreview;
  signature?: string;
  error?: string;
};

const SETTINGS_KEY = "ozran.copyBot.v1";
const SPENT_KEY = "ozran.copyBot.spent";
const MAX_ITEMS = 30;

type StoredSettings = Omit<BotSettings, "dailyCapLamports"> & { dailyCapLamports: string };

function loadSettings(): BotSettings {
  try {
    const raw = JSON.parse(deviceStore.getItem(SETTINGS_KEY) ?? "null") as StoredSettings | null;
    if (!raw) return DEFAULT_BOT;
    return { ...DEFAULT_BOT, ...raw, dailyCapLamports: BigInt(raw.dailyCapLamports) };
  } catch {
    return DEFAULT_BOT;
  }
}
const saveSettings = (s: BotSettings) => deviceStore.setItem(SETTINGS_KEY, JSON.stringify({ ...s, dailyCapLamports: s.dailyCapLamports.toString() }));

/** SOL the user approved through the bot today (this browser only). Counts signed buys, not prepared ones. */
function spentToday(mode: BotSettings["mode"]): bigint {
  try {
    const v = JSON.parse(deviceStore.getItem(`${SPENT_KEY}.${mode}`) ?? "null") as { day: string; lamports: string } | null;
    return v && v.day === dayKey(Date.now()) ? BigInt(v.lamports) : 0n;
  } catch {
    return 0n;
  }
}
const addSpent = (mode: BotSettings["mode"], lamports: bigint) => deviceStore.setItem(`${SPENT_KEY}.${mode}`, JSON.stringify({ day: dayKey(Date.now()), lamports: (spentToday(mode) + lamports).toString() }));
const bookKey = (network: string) => `ozran.copyBot.paper.${network}`;

/**
 * Copy bot: watches the signal feed, filters each new trade with on-chain checks, prepares a quote and alerts the user.
 * It stops at the wallet: every order is signed by the user, one tap at a time. OZRAN holds no keys and cannot sign.
 */
export function CopyBot({ signals, network, running, onRunningChange }: { signals: BotSignalIn[] | undefined; network: "devnet" | "mainnet"; running: boolean; onRunningChange: (on: boolean) => void }) {
  const t = useTranslations("copyTrade.bot");
  const txText = useTxText();
  const locale = useLocale();
  const wallet = useWallet();
  const { connection } = useConnection();
  const [cfg, setCfg] = useState<BotSettings>(DEFAULT_BOT);
  const [showSettings, setShowSettings] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [spent, setSpent] = useState(0n);
  const [book, setBook] = useState<PaperBook>(emptyBook());
  const bookRef = useRef(book);
  const startedAt = useRef(0);
  const seen = useRef(new Set<string>());
  const recordTrade = useRecordTrade();
  const signing = useRef(0n); // buys sent to the wallet and not counted as spent yet
  const paper = cfg.mode === "paper";

  useEffect(() => {
    const c = loadSettings();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read saved settings once, after hydration
    setCfg(c); setSpent(spentToday(c.mode));
  }, []);
  useEffect(() => {
    const b = parseBook(deviceStore.getItem(bookKey(network)));
    bookRef.current = b;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- each network has its own paper book
    setBook(b);
  }, [network]);
  const commitBook = useCallback((fn: (b: PaperBook) => PaperBook) => {
    const next = fn(bookRef.current);
    bookRef.current = next;
    deviceStore.setItem(bookKey(network), serializeBook(next));
    setBook(next);
  }, [network]);

  const update = (patch: Partial<BotSettings>) => {
    if (patch.mode && patch.mode !== cfg.mode) { onRunningChange(false); setItems([]); setSpent(spentToday(patch.mode)); }
    setCfg((c) => { const n = { ...c, ...patch }; saveSettings(n); return n; });
  };
  const patchItem = (sig: string, patch: Partial<Item>) => setItems((list) => list.map((it) => (it.s.signature === sig ? { ...it, ...patch } : it)));

  // A wallet or network change stops the bot: its queue was prepared for the previous one.
  const owner = wallet.publicKey?.toBase58() ?? null;
  useEffect(() => {
    if (running) onRunningChange(false);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- orders sized for the previous wallet or network must not stay approvable
    setItems((list) => (list.length ? [] : list));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to the wallet or network changing
  }, [owner, network]);

  function start() {
    if (!paper && !wallet.publicKey) return;
    startedAt.current = Math.floor(Date.now() / 1000);
    seen.current = new Set();
    setItems([]);
    setSpent(spentToday(cfg.mode));
    onRunningChange(true);
    if (cfg.notify && typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
  }

  const notify = useCallback((s: BotSignalIn) => {
    const text = t(cfg.mode === "paper" ? (s.side === "buy" ? "notifyPaperBuy" : "notifyPaperSell") : s.side === "buy" ? "notifyBuy" : "notifySell", { label: s.label, mint: shortAddress(s.mint, 4, 4) });
    toast.info(text);
    if (cfg.notify && typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
      try { new Notification("OZRAN", { body: text, tag: s.signature }); } catch { /* some mobile browsers only allow notifications from a service worker */ }
    }
  }, [cfg.notify, cfg.mode, t]);

  /** Runs the on-chain checks for one signal and prepares its order. Never signs. */
  const prepare = useCallback(async (s: BotSignalIn) => {
    const isPaper = cfg.mode === "paper";
    if (!isPaper && !wallet.publicKey) return;
    try {
      const acc = await connection.getParsedAccountInfo(new PublicKey(s.mint), "confirmed");
      const info = (acc.value?.data as { parsed?: { info?: { mintAuthority: string | null; freezeAuthority: string | null } } } | undefined)?.parsed?.info;
      if (!info) return patchItem(s.signature, { status: "skipped", reason: "noQuote" });
      const mintSkip = screenMint(info, cfg);
      if (mintSkip) return patchItem(s.signature, { status: "skipped", reason: mintSkip });

      let amountIn: bigint | null;
      if (s.side === "buy") {
        amountIn = s.suggestedLamports ? capBuy(BigInt(s.suggestedLamports), spentToday(cfg.mode), cfg) : null;
        if (amountIn == null) return patchItem(s.signature, { status: "skipped", reason: "cap" });
      } else if (isPaper) {
        const held = bookRef.current.positions.find((p) => p.mint === s.mint)?.tokens ?? 0n;
        amountIn = (held * BigInt(s.soldShareBps ?? 10_000)) / 10_000n;
        if (amountIn <= 0n) return patchItem(s.signature, { status: "skipped", reason: "nothingToSell" });
      } else {
        const res = await connection.getParsedTokenAccountsByOwner(wallet.publicKey!, { mint: new PublicKey(s.mint) }, "confirmed");
        const bal = res.value.reduce((sum, a) => sum + BigInt((a.account.data.parsed as { info: { tokenAmount: { amount: string } } }).info.tokenAmount.amount), 0n);
        amountIn = (bal * BigInt(s.soldShareBps ?? 10_000)) / 10_000n;
        if (amountIn <= 0n) return patchItem(s.signature, { status: "skipped", reason: "nothingToSell" });
      }
      const plan: CopyPlan = { network, side: s.side, mint: s.mint, amountIn, slippageBps: s.slippageBps };
      const preview = await previewCopy(connection, plan);
      const quoteSkip = screenQuote(preview, cfg);
      if (quoteSkip) return patchItem(s.signature, { status: "skipped", reason: quoteSkip, preview });
      if (isPaper) {
        // Simulated fill at the live quote's expected output. No wallet, no transaction.
        const at = Math.floor(Date.now() / 1000);
        // Another signal may have used the rest of the day's limit while this one was being checked.
        if (s.side === "buy" && capBuy(amountIn, spentToday("paper"), cfg) !== amountIn) return patchItem(s.signature, { status: "skipped", reason: "cap" });
        if (s.side === "buy") { commitBook((b) => paperBuy(b, { at, mint: s.mint, label: s.label, solIn: amountIn + preview.feeLamports, tokensOut: preview.out })); addSpent("paper", amountIn); setSpent(spentToday("paper")); }
        else commitBook((b) => paperSell(b, { at, mint: s.mint, label: s.label, tokensIn: amountIn, solOut: preview.out > preview.feeLamports ? preview.out - preview.feeLamports : 0n }));
        patchItem(s.signature, { status: "paper", plan, preview });
      } else patchItem(s.signature, { status: "ready", plan, preview });
      notify(s);
    } catch {
      patchItem(s.signature, { status: "skipped", reason: "noQuote" });
    }
  }, [connection, wallet.publicKey, cfg, network, notify, commitBook]);

  // Screen each new signal once while the bot runs.
  useEffect(() => {
    if (!running || !signals) return;
    const nowSec = Math.floor(Date.now() / 1000);
    const fresh: Item[] = [];
    for (const s of [...signals].reverse()) {
      const reason = screenSignal(s, cfg, { nowSec, startedAtSec: startedAt.current, seen: seen.current });
      if (reason === "seen") continue;
      seen.current.add(s.signature);
      if (reason === "beforeStart") continue; // history from before the bot started is not a signal
      fresh.push(reason ? { s, status: "skipped", reason } : { s, status: "checking" });
    }
    if (!fresh.length) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- queue new signals as the feed delivers them
    setItems((list) => [...fresh.reverse(), ...list].slice(0, MAX_ITEMS));
    fresh.filter((i) => i.status === "checking").forEach((i) => void prepare(i.s));
  }, [signals, running, cfg, prepare]);

  async function approve(it: Item) {
    if (!it.plan || !it.preview) return;
    // A prepared order goes stale too: re-check its age at the moment of approval.
    if (it.s.blockTime != null && Date.now() / 1000 - it.s.blockTime > cfg.maxAgeSec) return patchItem(it.s.signature, { status: "skipped", reason: "stale" });
    if (it.plan.side === "buy" && capBuy(it.plan.amountIn, spentToday("live") + signing.current, cfg) !== it.plan.amountIn) return patchItem(it.s.signature, { status: "skipped", reason: "cap" });
    const reserved = it.plan.side === "buy" ? it.plan.amountIn : 0n;
    signing.current += reserved;
    patchItem(it.s.signature, { status: "sending" });
    try {
      const r = await executeCopy(connection, wallet, it.plan, it.preview);
      if (it.plan.side === "buy") { addSpent("live", it.plan.amountIn); setSpent(spentToday("live")); }
      patchItem(it.s.signature, { status: "sent", signature: r.signature });
      if (r.confirmed && it.plan.network === "mainnet") void recordTrade(r.signature, "mainnet");
      (r.confirmed ? toast.success : toast.warning)(r.confirmed ? t("sent") : t("pending"));
    } catch (e) {
      const m = (e as Error).message;
      // The price moved since the order was prepared: re-quote and leave it ready, so the user sees the new numbers
      // and can approve again (or dismiss). Nothing was signed.
      if (m.startsWith("TX_REJECTED: The price moved")) {
        try {
          const preview = await previewCopy(connection, it.plan);
          patchItem(it.s.signature, { status: "ready", preview, error: undefined });
          toast.warning(t("requoted"));
        } catch {
          patchItem(it.s.signature, { status: "failed", error: txText(m) });
        }
        return;
      }
      // The user declining in the wallet leaves the order ready; OZRAN's own check refusing it marks it failed with the reason.
      const declined = !m.startsWith("TX_REJECTED: ") && /reject/i.test(m);
      patchItem(it.s.signature, { status: declined ? "ready" : "failed", error: declined ? undefined : txText(m) });
      toast.error(declined ? t("rejected") : txText(m));
    } finally {
      signing.current -= reserved;
    }
  }

  const sol = (l: bigint) => Number(fromBaseUnits(l, 9)).toLocaleString(locale, { maximumFractionDigits: 4 });
  const capSol = fromBaseUnits(cfg.dailyCapLamports, 9);
  const readyCount = items.filter((i) => i.status === "ready").length;

  return (
    <Card className="mb-6 overflow-hidden p-0" data-testid="copy-bot">
      <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
        <span className={cn("grid size-10 place-items-center rounded-xl border border-border", running ? "bg-positive/15 text-positive" : "bg-surface-2 text-fg-muted")}><Bot className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-display font-semibold"><span className="whitespace-nowrap">{t("title")}</span> {running ? <Badge tone="positive">{t("on")}</Badge> : <Badge>{t("off")}</Badge>}{paper && <Badge tone="signal"><FlaskConical className="size-3" /> {t("paperBadge")}</Badge>}{readyCount > 0 && <Badge tone="warning">{t("readyCount", { count: readyCount })}</Badge>}</p>
          <p className="text-xs text-fg-muted tabular">{t("spent", { spent: sol(spent), cap: Number(capSol).toLocaleString(locale) })}</p>
        </div>
        <Button size="icon" variant="ghost" aria-label={t("settings")} aria-expanded={showSettings} onClick={() => setShowSettings((v) => !v)}><SlidersHorizontal /></Button>
        <div className="w-full sm:w-auto [&>*]:w-full">
          {!paper && !wallet.publicKey ? <WalletButton fullWidth /> : running ? (
            <Button variant="secondary" onClick={() => onRunningChange(false)} data-testid="copy-bot-stop"><Power /> {t("stop")}</Button>
          ) : (
            <Button variant="metal" onClick={start} data-testid="copy-bot-start"><Power /> {t("start")}</Button>
          )}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {showSettings && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-b border-border">
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Field label={t("mode")} htmlFor="bot-mode" className="sm:col-span-2" hint={paper ? t("modePaperHint") : t("modeLiveHint")}>
                <Select id="bot-mode" value={cfg.mode} onChange={(e) => update({ mode: e.target.value as BotSettings["mode"] })} data-testid="copy-bot-mode"><option value="paper">{t("modePaper")}</option><option value="live">{t("modeLive")}</option></Select>
              </Field>
              <Field label={t("sides")} htmlFor="bot-sides">
                <Select id="bot-sides" value={cfg.sides} onChange={(e) => update({ sides: e.target.value as BotSettings["sides"] })}><option value="buy">{t("sidesBuy")}</option><option value="both">{t("sidesBoth")}</option></Select>
              </Field>
              <Field label={t("dailyCap")} htmlFor="bot-cap">
                <Input id="bot-cap" inputMode="decimal" defaultValue={capSol} key={capSol} onBlur={(e) => { const v = parseAmount(e.target.value.replace(/[^\d.]/g, ""), 9); if (v && v >= 1_000_000n && v <= 1_000_000_000_000n) update({ dailyCapLamports: v }); else e.target.value = capSol; }} />
              </Field>
              <Field label={t("maxAge")} htmlFor="bot-age">
                <Select id="bot-age" value={String(cfg.maxAgeSec)} onChange={(e) => update({ maxAgeSec: Number(e.target.value) })}>{[60, 180, 300, 600].map((s) => <option key={s} value={s}>{t("minutes", { n: s / 60 })}</option>)}</Select>
              </Field>
              <Field label={t("maxImpact")} htmlFor="bot-impact">
                <Select id="bot-impact" value={String(cfg.maxImpactPct)} onChange={(e) => update({ maxImpactPct: Number(e.target.value) })}>{[1, 3, 5, 10].map((p) => <option key={p} value={p}>{p}%</option>)}</Select>
              </Field>
              <label className="flex items-center justify-between gap-3 text-sm">{t("skipMint")}<Switch checked={cfg.skipMintAuthority} onCheckedChange={(v) => update({ skipMintAuthority: v })} /></label>
              <label className="flex items-center justify-between gap-3 text-sm">{t("skipFreeze")}<Switch checked={cfg.skipFreezeAuthority} onCheckedChange={(v) => update({ skipFreezeAuthority: v })} /></label>
              <label className="flex items-center justify-between gap-3 text-sm"><span className="flex items-center gap-1.5"><Bell className="size-4" />{t("notify")}</span><Switch checked={cfg.notify} onCheckedChange={(v) => update({ notify: v })} /></label>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="p-4">
        <p className="mb-3 flex items-start gap-2 text-xs leading-relaxed text-fg-muted"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-positive" />{t("why")}</p>
        {paper ? <Notice tone="signal" className="mb-3">{t("paperNote")}</Notice> : network === "mainnet" && <Notice tone="warning" className="mb-3">{t("risk")}</Notice>}
        {running && !items.length && <p className="flex items-center gap-2 py-4 text-sm text-fg-muted" data-testid="copy-bot-watching"><Loader2 className="size-4 animate-spin" />{t("watching")}</p>}
        {!!items.length && (
          <ul className="space-y-2" data-testid="copy-bot-queue">
            {items.map((it) => (
              <li key={it.s.signature} className={cn("flex flex-wrap items-center gap-3 rounded-xl border border-border p-3 text-sm", it.status === "ready" && "border-accent/60 bg-accent/5", it.status === "skipped" && "opacity-60")}>
                <Badge tone={it.s.side === "buy" ? "positive" : "negative"}>{it.s.side === "buy" ? t("buy") : t("sell")}</Badge>
                <div className="min-w-0 flex-1">
                  <p className="truncate"><span className="font-medium">{it.s.label}</span> · <span className="font-mono text-xs" dir="ltr">{shortAddress(it.s.mint, 4, 4)}</span></p>
                  <p className="text-xs text-fg-muted tabular">
                    {it.status === "checking" && t("checking")}
                    {it.status === "skipped" && it.reason && t(`skip.${it.reason}`)}
                    {(it.status === "ready" || it.status === "sending") && it.plan && it.preview && (it.plan.side === "buy"
                      ? t("orderBuy", { sol: sol(it.plan.amountIn), impact: (it.preview.priceImpactPct ?? 0).toFixed(2) })
                      : t("orderSell", { sol: sol(it.preview.out), impact: (it.preview.priceImpactPct ?? 0).toFixed(2) }))}
                    {it.status === "sent" && t("done")}
                    {it.status === "paper" && it.plan && it.preview && (it.plan.side === "buy" ? t("paperBought", { sol: sol(it.plan.amountIn) }) : t("paperSold", { sol: sol(it.preview.out) }))}
                    {it.status === "failed" && (it.error ?? t("failed"))}
                  </p>
                </div>
                {it.status === "checking" && <Loader2 className="size-4 animate-spin text-fg-subtle" />}
                {it.status === "skipped" && <X className="size-4 text-fg-subtle" />}
                {it.status === "paper" && <FlaskConical className="size-4 text-accent" />}
                {(it.status === "ready" || it.status === "sending") && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" disabled={it.status === "sending"} onClick={() => patchItem(it.s.signature, { status: "skipped", reason: "dismissed" })} aria-label={t("dismiss")}><X /></Button>
                    <Button size="sm" variant="metal" loading={it.status === "sending"} onClick={() => approve(it)} data-testid="copy-bot-approve"><Check /> {t("approve")}</Button>
                  </div>
                )}
                {it.status === "sent" && it.signature && <a href={explorerUrl("tx", it.signature, network)} target="_blank" rel="noopener noreferrer" className="hit text-accent" aria-label={t("view")}><ExternalLink className="size-4" /></a>}
              </li>
            ))}
          </ul>
        )}
        {paper && <PaperBookView book={book} network={network} onReset={() => commitBook(() => emptyBook())} />}
      </div>
    </Card>
  );
}
