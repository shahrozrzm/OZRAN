"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Copy, Download, Share2 } from "lucide-react";
import { TelegramIcon, XIcon } from "@/components/brand/social-links";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { CARD, drawScanCard, scanUrl, shareIndicators, shareText, shareToken, telegramShare, xShare, type ScanCard } from "@/lib/client/scan-card";
import { saveFile } from "@/lib/client/save-file";
import type { Indicator, TokenScan } from "@/lib/solana/scan-token";
import { copyText, formatNumber } from "@/lib/utils";

/** Passes a finished scan on: picture and text through the phone's share sheet, or Telegram, X, a copy, a saved picture. */
export function ShareScan({ data }: { data: TokenScan }) {
  const t = useTranslations("scanner.token");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)} data-testid="scan-share"><Share2 /> {t("shareButton")}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={t("shareTitle")} description={t("shareIntro")}><Body data={data} /></DialogContent>
      </Dialog>
    </>
  );
}

function Body({ data }: { data: TokenScan }) {
  const t = useTranslations("scanner.token");
  const tk = useTranslations("creator");
  const tc = useTranslations("common");
  const locale = useLocale();
  const rtl = locale === "fa" || locale === "ar";
  const canvas = useRef<HTMLCanvasElement>(null);
  const [picture, setPicture] = useState<File | null>(null);
  const [copied, setCopied] = useState<"copied" | "copyFailed" | null>(null);

  const card = useMemo<ScanCard>(() => {
    const token = shareToken(data);
    const value = (i: Indicator) => {
      if (i.key === "metadataMutable") return i.level === "ok" ? tk("immutable") : tk("mutable");
      if (i.key === "mintAuthority" || i.key === "freezeAuthority" || i.key.startsWith("ext_")) return i.level === "ok" ? tk("revoked") : t("shareActive");
      if (typeof i.value !== "number") return t(`levels.${i.level}`);
      if (i.key === "liquidity") return rtl ? `\u2066$${formatNumber(i.value, "en", { compact: true })}\u2069` : `$${formatNumber(i.value, locale, { compact: true })}`;
      return i.key === "concentration" || i.key === "singleHolder" ? `${formatNumber(i.value, locale)}%` : t(`levels.${i.level}`);
    };
    return {
      title: t("shareLead", { token }), token, mint: data.mint, note: t("shareNote"),
      // Isolated: without that, "Mainnet" and the day change places in Arabic.
      date: [data.network === "mainnet" ? tc("mainnet") : tc("devnet"), new Date(data.scannedAt).toLocaleDateString(locale, { dateStyle: "long" })].map((x) => `\u2068${x}\u2069`).join(" · "),
      dir: rtl ? "rtl" : "ltr",
      rows: shareIndicators(data.indicators).map((i) => ({ key: i.key, level: i.level, label: t.has(`ind.${i.key}.title`) ? t(`ind.${i.key}.title`) : i.key, value: value(i) })),
    };
  }, [data, locale, rtl, t, tk, tc]);
  const text = shareText(card);
  const url = scanUrl(locale, data.mint, data.network);

  // Drawn before the press: a browser opens its share sheet only straight after one.
  useEffect(() => {
    let live = true;
    if (canvas.current) drawScanCard(canvas.current, card).then((b) => { if (live && b) setPicture(new File([b], `ozran-scan-${card.mint.slice(0, 6)}.png`, { type: "image/png" })); }).catch(() => {});
    return () => { live = false; };
  }, [card]);

  const together = !!picture && typeof navigator.canShare === "function" && navigator.canShare({ files: [picture] });
  const send = () => { if (picture) navigator.share({ files: [picture], text: `${text}\n${url}` }).catch(() => {}); };
  const copy = async () => { setCopied((await copyText(`${text}\n${url}`)) ? "copied" : "copyFailed"); setTimeout(() => setCopied(null), 2500); };

  return (
    <div className="space-y-4" data-testid="scan-share-dialog">
      <canvas ref={canvas} width={CARD.w} height={CARD.h} role="img" aria-label={text} className="block h-auto w-full rounded-xl border border-border" />
      {together && <Button variant="metal" className="w-full" onClick={send} data-testid="scan-share-sheet"><Share2 /> {t("shareNow")}</Button>}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" asChild><a href={telegramShare(text, url)} target="_blank" rel="noopener noreferrer" data-testid="scan-share-telegram"><TelegramIcon className="size-4" /> Telegram</a></Button>
        <Button variant="secondary" asChild><a href={xShare(text, url)} target="_blank" rel="noopener noreferrer" data-testid="scan-share-x"><XIcon className="size-4" /> X</a></Button>
        <Button variant="secondary" onClick={() => void copy()} data-testid="scan-share-copy">{copied === "copied" ? <Check /> : <Copy />} <span aria-live="polite">{copied === "copied" ? tc("copied") : t("shareCopy")}</span></Button>
        <Button variant="secondary" disabled={!picture} onClick={() => { if (picture) void saveFile(picture.name, picture, picture.type); }} data-testid="scan-share-save"><Download /> {t("shareSave")}</Button>
      </div>
      {copied === "copyFailed" && <p role="alert" className="text-xs text-warning">{tc("copyFailed")}</p>}
    </div>
  );
}
