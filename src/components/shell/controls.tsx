"use client";
import { useMounted } from "@/lib/client/use-mounted";
import { useState } from "react";
import { useTheme } from "next-themes";
import { useLocale, useTranslations } from "next-intl";
import { Moon, Sun, Monitor, Languages, Globe2, ChevronDown } from "lucide-react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { locales } from "@/i18n/routing";
import { useNetwork } from "@/components/providers/network-provider";
import { Dropdown, DropdownContent, DropdownLabel, DropdownRadioGroup, DropdownRadioItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const LANGUAGE_NAMES: Record<string, string> = { en: "English", zh: "简体中文", es: "Español", ar: "العربية", fa: "فارسی", ru: "Русский", fr: "Français" };

export function ThemeSelector({ compact }: { compact?: boolean }) {
  const t = useTranslations("nav");
  const { theme, setTheme, resolvedTheme } = useTheme();
  const mounted = useMounted();
  const Icon = !mounted ? Moon : theme === "system" ? Monitor : resolvedTheme === "dark" ? Moon : Sun;
  const change = (v: string) => {
    document.documentElement.classList.add("theme-transition");
    setTheme(v);
    window.setTimeout(() => document.documentElement.classList.remove("theme-transition"), 350);
  };
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button variant="ghost" size={compact ? "icon" : "sm"} aria-label={t("theme")}>
          <Icon />
        </Button>
      </DropdownTrigger>
      <DropdownContent>
        <DropdownLabel>{t("theme")}</DropdownLabel>
        <DropdownRadioGroup value={mounted ? theme : "dark"} onValueChange={change}>
          <DropdownRadioItem value="dark"><span className="flex items-center gap-2"><Moon className="size-4" />{t("themeDark")}</span></DropdownRadioItem>
          <DropdownRadioItem value="light"><span className="flex items-center gap-2"><Sun className="size-4" />{t("themeLight")}</span></DropdownRadioItem>
          <DropdownRadioItem value="system"><span className="flex items-center gap-2"><Monitor className="size-4" />{t("themeSystem")}</span></DropdownRadioItem>
        </DropdownRadioGroup>
      </DropdownContent>
    </Dropdown>
  );
}

export function useChangeLocale() {
  const router = useRouter();
  const pathname = usePathname();
  return (next: string) => {
    document.cookie = `NEXT_LOCALE=${next}; path=/; max-age=31536000; samesite=lax`;
    const qs = typeof window !== "undefined" ? window.location.search : "";
    router.replace(`${pathname}${qs}`, { locale: next as (typeof locales)[number] });
  };
}

export function LanguageSelector({ compact }: { compact?: boolean }) {
  const t = useTranslations("nav");
  const locale = useLocale();
  const change = useChangeLocale();
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button variant="ghost" size={compact ? "icon" : "sm"} aria-label={compact ? t("language") : undefined}>
          <Languages aria-hidden />
          {!compact && <><span className="sr-only">{t("language")}: </span><span className="uppercase">{locale}</span></>}
        </Button>
      </DropdownTrigger>
      <DropdownContent>
        <DropdownLabel>{t("language")}</DropdownLabel>
        <DropdownRadioGroup value={locale} onValueChange={change}>
          {locales.map((l) => (
            <DropdownRadioItem key={l} value={l} lang={l}>{LANGUAGE_NAMES[l]}</DropdownRadioItem>
          ))}
        </DropdownRadioGroup>
      </DropdownContent>
    </Dropdown>
  );
}

export function NetworkSelector({ className }: { className?: string }) {
  const t = useTranslations("network");
  const tc = useTranslations("common");
  const { network, setNetwork, mainnetEnabled } = useNetwork();
  const [confirmOpen, setConfirmOpen] = useState(false);
  return (
    <>
      <Dropdown>
        <DropdownTrigger asChild>
          <button
            className={cn("inline-flex h-8 items-center gap-2 rounded-lg border px-2.5 text-xs font-medium transition-colors", network === "mainnet" ? "border-positive/30 bg-positive/10 text-positive" : "border-warning/30 bg-warning/10 text-warning", className)}
            data-testid="network-selector"
          >
            <span className="sr-only">{t("title")}: </span>
            <span className={cn("size-1.5 rounded-full", network === "mainnet" ? "bg-positive" : "bg-warning")} aria-hidden />
            {network === "mainnet" ? tc("mainnet") : tc("devnet")}
            <ChevronDown className="size-3 opacity-70" aria-hidden />
          </button>
        </DropdownTrigger>
        <DropdownContent className="w-72">
          <DropdownLabel>{t("title")}</DropdownLabel>
          <DropdownRadioGroup
            value={network}
            onValueChange={(v) => {
              if (v === "mainnet") setConfirmOpen(true);
              else setNetwork("devnet");
            }}
          >
            <DropdownRadioItem value="devnet">
              <span><span className="block text-fg">{tc("devnet")}</span><span className="text-xs text-fg-subtle">{t("devnetDesc")}</span></span>
            </DropdownRadioItem>
            <DropdownRadioItem value="mainnet" disabled={!mainnetEnabled}>
              <span><span className="block text-fg">{tc("mainnet")}</span><span className="text-xs text-fg-subtle">{mainnetEnabled ? t("mainnetDesc") : t("mainnetDisabled")}</span></span>
            </DropdownRadioItem>
          </DropdownRadioGroup>
        </DropdownContent>
      </Dropdown>
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent title={t("switchToMainnet")} description={t("switchToMainnetBody")}>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setConfirmOpen(false)}>{tc("cancel")}</Button>
            <Button variant="metal" onClick={() => { setNetwork("mainnet"); setConfirmOpen(false); }}>
              <Globe2 /> {t("confirmMainnet")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
