"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Menu, X, ArrowUpRight } from "lucide-react";
import { AnimatePresence, motion, useScroll, useSpring } from "motion/react";
import { Link, usePathname } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { LanguageSelector, ThemeSelector } from "@/components/shell/controls";
import { InstallAppButton } from "@/components/pwa/pwa";
import { SocialLinks } from "@/components/brand/social-links";
import { cn } from "@/lib/utils";

/** `wide`: only on wide screens. All of them are in the menu button's list and in the footer. */
const LINKS: { key: string; href: string; wide?: boolean }[] = [
  { key: "about", href: "/about" },
  { key: "ozrn", href: "/ozran" },
  { key: "documentation", href: "/docs" },
  { key: "roadmap", href: "/roadmap" },
  { key: "community", href: "/community" },
  { key: "transparency", href: "/transparency", wide: true },
  { key: "faq", href: "/faq", wide: true },
];

/**
 * How early the links replace the menu button, by the length of the words: the bar must have room for the button that
 * opens the app at every width (tests/e2e/city.spec.ts measures it in all languages). `wide` links do not fit at all in
 * the longest two.
 */
const ROOM = {
  short: { nav: "lg:flex", menu: "lg:hidden", wide: "hidden xl:block" },
  long: { nav: "xl:flex", menu: "xl:hidden", wide: "hidden xl:block" },
  longest: { nav: "xl:flex", menu: "xl:hidden", wide: "hidden" },
};
const LENGTH: Record<string, keyof typeof ROOM> = { fr: "long", es: "longest", ru: "longest" };

export function SiteHeader() {
  const t = useTranslations("nav");
  const room = ROOM[LENGTH[useLocale()] ?? "short"];
  const home = usePathname() === "/";
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 160, damping: 30, restDelta: 0.001 });
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <header className={cn("fixed inset-x-0 top-0 z-40 pt-[env(safe-area-inset-top)] transition-[background-color,border-color,backdrop-filter] duration-300", home && "site-header-home", scrolled || home ? "glass border-b border-border" : "border-b border-transparent")}>
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 ps-[max(1.25rem,env(safe-area-inset-left))] pe-[max(1.25rem,env(safe-area-inset-right))] sm:px-8">
        <Link href="/" aria-label="OZRAN"><Logo /></Link>
        <nav className={cn("hidden items-center gap-1", room.nav)} aria-label={t("siteMenu")}>
          {LINKS.map((l) => (
            <Link key={l.key} href={l.href} className={cn("whitespace-nowrap rounded-lg px-3 py-2 text-sm text-fg-muted transition-colors hover:text-fg", l.wide && room.wide)}>{t(l.key)}</Link>
          ))}
        </nav>
        <div className="ms-auto flex items-center gap-1">
          <InstallAppButton compact className="hidden md:inline-flex" />
          <SocialLinks size="sm" className="me-1 hidden lg:flex" />
          <div className="hidden sm:flex"><LanguageSelector /><ThemeSelector compact /></div>
          <Button variant="primary" size="sm" asChild className="ms-2 hidden sm:inline-flex">
            <Link href="/app">{t("launchApp")} <ArrowUpRight className="rtl:-scale-x-100" /></Link>
          </Button>
          <button className={cn("rounded-lg p-2 text-fg-muted", room.menu)} onClick={() => setOpen((o) => !o)} aria-label={t("menu")} aria-expanded={open}>
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>
      {/* Reading progress along the bottom edge of the header. */}
      <motion.div aria-hidden style={{ scaleX: progress }} className={cn("absolute inset-x-0 bottom-0 h-px origin-left bg-metal transition-opacity rtl:origin-right", scrolled ? "opacity-80" : "opacity-0")} />
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className={cn("glass overflow-hidden border-b border-border", room.menu)}>
            <nav className="flex flex-col gap-1 px-5 py-4">
              {LINKS.map((l) => (
                <Link key={l.key} href={l.href} onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-fg-muted hover:bg-surface-2 hover:text-fg">{t(l.key)}</Link>
              ))}
              <InstallAppButton className="mt-1 justify-center" />
              <div className="mt-2 flex items-center justify-between border-t border-border pt-3">
                <div className="flex items-center gap-2"><LanguageSelector /><ThemeSelector compact /><SocialLinks size="sm" /></div>
                <Button size="sm" asChild><Link href="/app">{t("launchApp")}</Link></Button>
              </div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
