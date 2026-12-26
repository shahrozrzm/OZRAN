"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { PageTransition } from "@/components/motion/page-transition";
import { ChevronDown, PanelLeftClose, PanelLeftOpen, Menu, X, User, Settings, LogOut, Search, ScrollText, ShieldCheck, PieChart, SlidersHorizontal } from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import { Logo, LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { useAuth } from "@/components/providers/auth-provider";
import { useNetwork } from "@/components/providers/network-provider";
import { Breadcrumbs } from "./breadcrumbs";
import { NAV, NAV_GROUPS, isActive, type NavItem } from "./nav-config";
import { LanguageSelector, NetworkSelector, ThemeSelector } from "./controls";
import { WalletButton } from "./wallet-button";
import { NotificationBell } from "./notification-bell";
import { SearchPalette } from "./search-palette";
import { SocialLinks } from "@/components/brand/social-links";
import { NetworkPulse } from "./network-pulse";
import { InstallAppButton } from "@/components/pwa/pwa";
import { cn, shortAddress } from "@/lib/utils";

function useVisibleNav() {
  const { user } = useAuth();
  return NAV.filter((n) => !n.permission || user?.permissions.includes(n.permission));
}

function SidebarItem({ item, collapsed, onNavigate }: { item: NavItem; collapsed: boolean; onNavigate?: () => void }) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const active = isActive(pathname, item.href) || !!item.children?.some((c) => isActive(pathname, c.href));
  const [open, setOpen] = useState(active);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- group auto-expands when navigation makes one of its items active
  useEffect(() => { if (active) setOpen(true); }, [active]);
  const Icon = item.icon;

  const base = "group relative flex h-9 w-full items-center gap-3 rounded-xl px-3 text-sm transition-colors";
  const indicator = active && (
    <motion.span layoutId="nav-indicator" className="absolute inset-y-2 start-0 w-[3px] rounded-full bg-metal" transition={{ type: "spring", stiffness: 500, damping: 40 }} />
  );

  if (!item.children || collapsed) {
    return (
      <Link href={item.href} onClick={onNavigate} title={collapsed ? t(item.key) : undefined}
        className={cn(base, active ? "bg-surface-2 text-fg" : "text-fg-muted hover:bg-surface-2/60 hover:text-fg", collapsed && "justify-center px-0")}
        aria-current={active ? "page" : undefined}>
        {indicator}
        <Icon className="size-[18px] shrink-0" />
        {!collapsed && <span className="truncate">{t(item.key)}</span>}
      </Link>
    );
  }

  return (
    <div>
      <button onClick={() => setOpen((o) => !o)} className={cn(base, active ? "text-fg" : "text-fg-muted hover:bg-surface-2/60 hover:text-fg")} aria-expanded={open}>
        {indicator}
        <Icon className="size-[18px] shrink-0" />
        <span className="flex-1 truncate text-start">{t(item.key)}</span>
        <ChevronDown className={cn("size-4 opacity-60 transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }} className="overflow-hidden">
            <div className="ms-[22px] mt-1 space-y-0.5 border-s border-border ps-3 pb-1">
              {item.children.map((c) => {
                const on = pathname === c.href || (c.href !== item.href && pathname.startsWith(c.href + "/"));
                return (
                  <Link key={c.key} href={c.href} onClick={onNavigate} aria-current={on ? "page" : undefined}
                    className={cn("flex h-8 items-center rounded-lg px-2.5 text-[13px] transition-colors", on ? "bg-surface-2 text-fg" : "text-fg-muted hover:text-fg")}>
                    {t(c.key)}
                  </Link>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const t = useTranslations("nav");
  const items = useVisibleNav();
  return (
    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2 scrollbar-thin" aria-label={t("mainMenu")}>
      {NAV_GROUPS.map((g) => {
        const list = items.filter((i) => i.group === g);
        if (!list.length) return null;
        return (
          <div key={g} role="group" aria-label={g === "main" ? undefined : t(`groups.${g}`)} className={cn("space-y-0.5", g !== "main" && (collapsed ? "border-t border-border pt-2" : "pt-3"))}>
            {g !== "main" && !collapsed && <p aria-hidden className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-fg-subtle">{t(`groups.${g}`)}</p>}
            {list.map((item) => <SidebarItem key={item.key} item={item} collapsed={collapsed} onNavigate={onNavigate} />)}
          </div>
        );
      })}
    </nav>
  );
}

function UserMenu() {
  const t = useTranslations("nav");
  const tc = useTranslations("common");
  const { user, logout } = useAuth();
  if (!user) {
    return (
      <Button variant="ghost" size="sm" asChild>
        <Link href="/auth">{tc("signIn")}</Link>
      </Button>
    );
  }
  const name = user.displayName ?? user.username ?? (user.wallets[0] ? shortAddress(user.wallets[0].address) : user.email ?? "OZRAN");
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <button className="flex size-9 items-center justify-center overflow-hidden rounded-full border border-border bg-surface-2" aria-label={user.avatarUrl ? t("profile") : `${name.slice(0, 2).toUpperCase()} · ${t("profile")}`} data-testid="user-menu">
          {user.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={user.avatarUrl} alt="" className="size-full object-cover" />
          ) : (
            <span className="font-display text-xs font-semibold text-fg-muted">{name.slice(0, 2).toUpperCase()}</span>
          )}
        </button>
      </DropdownTrigger>
      <DropdownContent className="w-60">
        <DropdownLabel className="normal-case tracking-normal">
          <span className="block text-sm text-fg">{name}</span>
          {user.email && <span className="block truncate text-xs text-fg-subtle">{user.email}</span>}
        </DropdownLabel>
        <DropdownSeparator />
        <DropdownItem asChild><Link href="/app/profile"><User /> {t("profile")}</Link></DropdownItem>
        <DropdownItem asChild><Link href="/app/portfolio"><PieChart /> {t("portfolio")}</Link></DropdownItem>
        <DropdownItem asChild><Link href="/app/transactions"><ScrollText /> {t("transactions")}</Link></DropdownItem>
        <DropdownSeparator />
        <DropdownItem asChild><Link href="/app/settings"><Settings /> {t("settings")}</Link></DropdownItem>
        <DropdownItem asChild><Link href="/app/settings?tab=trading"><SlidersHorizontal /> {t("tradingPrefs")}</Link></DropdownItem>
        <DropdownItem asChild><Link href="/app/settings?tab=security"><ShieldCheck /> {t("security")}</Link></DropdownItem>
        <DropdownSeparator />
        <DropdownItem onSelect={() => void logout()}><LogOut /> {t("signOut")}</DropdownItem>
      </DropdownContent>
    </Dropdown>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const t = useTranslations("nav");
  const tn = useTranslations("network");
  const tc = useTranslations("common");
  const tl = useTranslations("landing");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { network } = useNetwork();
  const pathname = usePathname();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate sidebar state from localStorage after mount to avoid an SSR mismatch
    setCollapsed(localStorage.getItem("ozran.sidebar") === "collapsed");
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- mobile drawer closes on navigation
  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem("ozran.sidebar", c ? "expanded" : "collapsed");
      return !c;
    });
  };

  return (
    <div className="flex min-h-dvh overflow-x-clip">
      <a href="#main" className="sr-only start-0 top-0 focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">{tc("skipToContent")}</a>

      {/* Desktop sidebar */}
      <aside className={cn("sticky top-0 hidden h-dvh print:!hidden shrink-0 flex-col border-e border-border bg-bg-elevated transition-[width] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] lg:flex", collapsed ? "w-[76px]" : "w-[264px]")}>
        <div className={cn("flex h-16 items-center border-b border-border", collapsed ? "justify-center" : "justify-between px-5")}>
          <Link href="/" aria-label="OZRAN">{collapsed ? <LogoMark /> : <Logo />}</Link>
          {!collapsed && (
            <button onClick={toggle} className="rounded-lg p-1.5 text-fg-subtle hover:bg-surface-2 hover:text-fg" aria-label={t("collapse")}>
              <PanelLeftClose className="size-4 rtl:rotate-180" />
            </button>
          )}
        </div>
        <SidebarNav collapsed={collapsed} />
        <div className="border-t border-border p-3">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              <InstallAppButton compact />
              <SocialLinks size="sm" vertical />
              <button onClick={toggle} className="flex h-10 w-full items-center justify-center rounded-xl text-fg-subtle hover:bg-surface-2 hover:text-fg" aria-label={t("expand")}>
                <PanelLeftOpen className="size-4 rtl:rotate-180" />
              </button>
            </div>
          ) : (
            <div className="space-y-2">
            <NetworkPulse />
            <InstallAppButton className="w-full justify-center" />
            <div className="rounded-xl border border-border bg-surface-2/50 p-3 text-xs text-fg-muted">
              <Link href="/ozran" className="font-display font-semibold tracking-wide text-fg hover:text-accent"><bdi dir="ltr">$OZRN</bdi> <span aria-hidden className="inline-block rtl:-scale-x-100">→</span></Link>
              <p className="mt-1 leading-relaxed">{tl("philosophy")}</p>
              <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
                <span className="text-[11px] font-medium uppercase tracking-wider text-fg-subtle">{tl("footerCommunity")}</span>
                <SocialLinks size="sm" />
              </div>
            </div>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.aside
              className="fixed inset-y-0 start-0 z-50 flex w-[86vw] max-w-[320px] flex-col border-e border-border bg-bg-elevated pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] ps-[env(safe-area-inset-left)] lg:hidden"
              initial={{ x: "var(--drawer-from)" }} animate={{ x: 0 }} exit={{ x: "var(--drawer-from)" }}
              style={{ ["--drawer-from" as string]: typeof document !== "undefined" && document.dir === "rtl" ? "100%" : "-100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 38 }}
              aria-label={t("menu")}
            >
              <div className="flex h-16 items-center justify-between border-b border-border px-5">
                <Logo />
                <button onClick={() => setMobileOpen(false)} className="rounded-lg p-1.5 text-fg-muted hover:bg-surface-2" aria-label={tc("close")}><X className="size-5" /></button>
              </div>
              <SidebarNav collapsed={false} onNavigate={() => setMobileOpen(false)} />
              <div className="space-y-3 border-t border-border p-4">
                <WalletButton fullWidth account />
                <div className="flex items-center justify-between">
                  <NetworkSelector />
                  <div className="flex gap-1"><LanguageSelector compact /><ThemeSelector compact /></div>
                </div>
                <NetworkPulse />
                <InstallAppButton className="w-full justify-center" />
                <div className="flex items-center justify-between border-t border-border pt-3">
                  <span className="text-xs font-medium uppercase tracking-wider text-fg-subtle">{tl("footerCommunity")}</span>
                  <SocialLinks size="sm" />
                </div>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-0 z-30 print:hidden flex h-[calc(4rem+env(safe-area-inset-top))] items-center gap-2 border-b border-border pt-[env(safe-area-inset-top)] ps-[max(1rem,env(safe-area-inset-left))] pe-[max(1rem,env(safe-area-inset-right))] sm:ps-[max(1.5rem,env(safe-area-inset-left))] sm:pe-[max(1.5rem,env(safe-area-inset-right))]">
          <button className="rounded-lg p-2 text-fg-muted hover:bg-surface-2 lg:hidden" onClick={() => setMobileOpen(true)} aria-label={t("menu")} data-testid="mobile-menu">
            <Menu className="size-5" />
          </button>
          <Link href="/app" className="lg:hidden" aria-label="OZRAN"><LogoMark className="size-7" /></Link>
          <button onClick={() => setSearchOpen(true)} className="ms-1 hidden h-9 min-w-0 flex-1 items-center gap-2 rounded-xl border border-border bg-surface-2/60 px-3 text-sm text-fg-subtle transition-colors hover:border-border-strong sm:flex md:max-w-md" data-testid="open-search">
            <Search className="size-4" />
            <span className="truncate">{tc("searchPlaceholder")}</span>
            <kbd className="ms-auto hidden rounded border border-border px-1.5 font-mono text-[10px] md:inline">⌘K</kbd>
          </button>
          <div className="ms-auto flex items-center gap-1 sm:gap-1.5">
            <button onClick={() => setSearchOpen(true)} className="rounded-lg p-2 text-fg-muted hover:bg-surface-2 sm:hidden" aria-label={tc("search")}><Search className="size-5" /></button>
            <NetworkSelector className="hidden sm:inline-flex" />
            <div className="hidden items-center md:flex"><LanguageSelector /><ThemeSelector compact /></div>
            <NotificationBell />
            <div className="hidden sm:block"><WalletButton account /></div>
            <UserMenu />
          </div>
        </header>
        {network === "devnet" && (
          <div data-network-banner className="border-b border-warning/20 bg-warning/5 px-4 py-1.5 text-center text-xs text-warning sm:px-6">{tn("devnetBanner")}</div>
        )}
        <main id="main" className="mx-auto w-full max-w-[1480px] flex-1 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-6 sm:px-6 lg:px-8 lg:pb-12">
          <Breadcrumbs />
          <PageTransition>{children}</PageTransition>
        </main>
        <MobileTabBar />
      </div>
      <SearchPalette open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}

const TABS = ["overview", "marketScanner", "trading", "launchpad", "transactions"].map((k) => NAV.find((n) => n.key === k)!);

/** Mobile-first bottom tab bar (independent of the desktop sidebar). */
function MobileTabBar() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const tabs = TABS;
  return (
    <nav className="glass fixed inset-x-0 bottom-0 z-30 border-t border-border pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label={t("quickMenu")}>
      <div className="grid grid-cols-5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const on = isActive(pathname, tab.href) || !!tab.children?.some((c) => isActive(pathname, c.href));
          return (
            <Link key={tab.key} href={tab.href} aria-current={on ? "page" : undefined} className={cn("relative flex flex-col items-center gap-1 py-2.5 text-[10px] transition-colors active:scale-95", on ? "text-accent" : "text-fg-muted")}>
              {on && <motion.span layoutId="tab-indicator" className="absolute inset-x-5 top-0 h-[2px] rounded-full bg-metal" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
              <motion.span animate={on ? { y: -1, scale: 1.08 } : { y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 420, damping: 24 }}><Icon className="size-5" /></motion.span>
              <span className="max-w-full truncate px-1">{t(tab.key === "marketScanner" ? "market" : tab.key)}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
