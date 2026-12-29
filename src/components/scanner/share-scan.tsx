"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Copy, Download, Share2 } from "lucide-react";
import { TelegramIcon, XIcon } from "@/components/brand/social-links";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { CARD, drawScanCard, scanCard, scanUrl, shareText, telegramShare, xShare } from "@/lib/client/scan-card";
import { saveFile } from "@/lib/client/save-file";
import type { TokenScan } from "@/lib/solana/scan-token";
import { copyText } from "@/lib/utils";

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
  const canvas = useRef<HTMLCanvasElement>(null);
  const [picture, setPicture] = useState<File | null>(null);
  const [copied, setCopied] = useState<"copied" | "copyFailed" | null>(null);

  const card = useMemo(() => scanCard(data, locale, { scanner: t, creator: tk, common: tc }), [data, locale, t, tk, tc]);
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
