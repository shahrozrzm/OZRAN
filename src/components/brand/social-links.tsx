import { useTranslations } from "next-intl";
import { SOCIAL } from "@/lib/roadmap";
import { cn } from "@/lib/utils";

export function XIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("fill-current", className)} aria-hidden>
      <path d="M18.9 2H22l-7.6 8.7L23.3 22h-7l-5.5-7.2L4.5 22H1.4l8.1-9.3L1 2h7.2l5 6.6L18.9 2Zm-1.2 18h1.7L7.4 3.9H5.6L17.7 20Z" />
    </svg>
  );
}

export function TelegramIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("fill-current", className)} aria-hidden>
      <path d="M21.5 3.6 2.7 10.85c-1 .4-.98 1.18.02 1.5l4.68 1.46 1.79 5.56c.21.62.9.82 1.4.4l2.62-2.2 4.8 3.53c.62.45 1.47.1 1.62-.65l3.3-15.47c.2-.93-.7-1.68-1.43-1.38ZM9.62 14.66l-.4 3.86-1.42-4.62 10.42-6.66-8.6 7.42Z" />
    </svg>
  );
}

/** Official OZRAN channels. These are the only official accounts; links open in a new tab. */
export function SocialLinks({ className, size = "md", vertical }: { className?: string; size?: "sm" | "md"; vertical?: boolean }) {
  const t = useTranslations("landing");
  const btn = cn(
    "inline-flex items-center justify-center rounded-lg border border-border text-fg-muted transition-colors hover:border-border-strong hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    size === "sm" ? "size-8" : "size-9",
  );
  const icon = size === "sm" ? "size-3.5" : "size-4";
  return (
    <div className={cn("flex gap-2", vertical && "flex-col", className)}>
      <a href={SOCIAL.x} target="_blank" rel="noopener noreferrer" className={btn} aria-label={`${t("followX")} (@THEOZRAN)`} title="X — @THEOZRAN" data-testid="social-x">
        <XIcon className={icon} />
      </a>
      <a href={SOCIAL.telegram} target="_blank" rel="noopener noreferrer" className={btn} aria-label={`${t("joinTelegram")} (OZRANOfficial)`} title="Telegram — OZRANOfficial" data-testid="social-telegram">
        <TelegramIcon className={icon} />
      </a>
    </div>
  );
}
