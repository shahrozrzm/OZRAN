import {
  LayoutGrid, LineChart, ScanSearch, Wallet as WalletIcon, Star, Coins, Rocket, ArrowLeftRight, Landmark, PieChart,
  BarChart3, BookOpen, Settings, Shield, PlusCircle, ListChecks, Droplets, History, Clock, Repeat, FolderKanban, Copy, ReceiptText,
  Gauge, FlaskConical, LifeBuoy, CalendarClock, Vote, ShieldCheck, TrendingUp, LockKeyhole, Sparkles, ScrollText, Code2, Users, Hexagon, MessagesSquare, Map as MapIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const NAV_GROUPS = ["main", "discover", "build", "trade", "ozran", "help", "account"] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];
export type NavItem = { group: NavGroup; key: string; href: string; icon: LucideIcon; children?: { key: string; href: string; icon: LucideIcon }[]; permission?: string };

export const NAV: NavItem[] = [
  { group: "main", key: "overview", href: "/app", icon: LayoutGrid },
  {
    group: "discover", key: "marketScanner", href: "/app/market", icon: LineChart,
    children: [
      { key: "markets", href: "/app/market", icon: LineChart },
      { key: "tokenScanner", href: "/app/scanner/token", icon: ScanSearch },
      { key: "trustScore", href: "/app/trust", icon: Gauge },
      { key: "walletScanner", href: "/app/scanner/wallet", icon: WalletIcon },
      { key: "watchlists", href: "/app/watchlists", icon: Star },
    ],
  },
  { group: "discover", key: "analytics", href: "/app/analytics", icon: BarChart3 },
  {
    group: "build", key: "tokenCreator", href: "/app/create", icon: Coins,
    children: [
      { key: "launchSimulator", href: "/app/simulator", icon: FlaskConical },
      { key: "createToken", href: "/app/create", icon: PlusCircle },
      { key: "myTokens", href: "/app/tokens", icon: ListChecks },
      { key: "receipts", href: "/app/receipts", icon: ReceiptText },
    ],
  },
  {
    group: "build", key: "launchpad", href: "/app/launchpad", icon: Rocket,
    children: [
      { key: "browseProjects", href: "/app/launchpad", icon: Rocket },
      { key: "creatorStudio", href: "/app/creator", icon: Sparkles },
      { key: "bondingCurves", href: "/app/launchpad/curves", icon: TrendingUp },
      { key: "verifySale", href: "/app/launchpad/verify", icon: ShieldCheck },
      { key: "submitProject", href: "/app/launchpad/new", icon: PlusCircle },
      { key: "myProjects", href: "/app/launchpad/mine", icon: FolderKanban },
      { key: "liquidity", href: "/app/launchpad/liquidity", icon: Droplets },
      { key: "unlocks", href: "/app/launchpad/unlocks", icon: CalendarClock },
      { key: "tokenLocks", href: "/app/launchpad/locks", icon: LockKeyhole },
    ],
  },
  {
    group: "trade", key: "trading", href: "/app/trade", icon: ArrowLeftRight,
    children: [
      { key: "swap", href: "/app/trade", icon: ArrowLeftRight },
      { key: "limitOrders", href: "/app/trade/limit", icon: Clock },
      { key: "dca", href: "/app/trade/dca", icon: Repeat },
      { key: "copyTrading", href: "/app/trade/copy", icon: Copy },
      { key: "tradeHistory", href: "/app/trade/history", icon: History },
    ],
  },
  { group: "trade", key: "portfolio", href: "/app/portfolio", icon: PieChart },
  { group: "trade", key: "transactions", href: "/app/transactions", icon: ScrollText },
  { group: "trade", key: "vaults", href: "/app/vaults", icon: Landmark },
  { group: "ozran", key: "ozrn", href: "/ozran", icon: Hexagon },
  { group: "ozran", key: "community", href: "/community", icon: MessagesSquare,
    children: [
      { key: "community", href: "/community", icon: MessagesSquare },
      { key: "governance", href: "/app/governance", icon: Vote },
    ],
  },
  { group: "ozran", key: "roadmap", href: "/roadmap", icon: MapIcon },
  { group: "help", key: "documentation", href: "/docs", icon: BookOpen },
  { group: "help", key: "support", href: "/app/support", icon: LifeBuoy },
  { group: "help", key: "developer", href: "/app/developer", icon: Code2 },
  { group: "account", key: "settings", href: "/app/settings", icon: Settings },
  { group: "account", key: "referrals", href: "/app/referrals", icon: Users },
  { group: "account", key: "admin", href: "/app/admin", icon: Shield, permission: "admin.access" },
];

export function isActive(pathname: string, href: string) {
  if (href === "/app") return pathname === "/app";
  return pathname === href || pathname.startsWith(href + "/");
}

/** The menu entries above a page that is not in the menu itself: the section, then the nearest entry. Empty for menu pages. */
export function trailFor(pathname: string): { key: string; href: string }[] {
  const under = (href: string) => href !== "/app" && pathname.startsWith(href + "/");
  if (NAV.some((i) => i.href === pathname || i.children?.some((c) => c.href === pathname))) return [];
  let best: { parent: NavItem; leaf: { key: string; href: string } } | null = null;
  for (const parent of NAV) for (const leaf of parent.children ?? [parent]) if (under(leaf.href) && leaf.href.length > (best?.leaf.href.length ?? 0)) best = { parent, leaf };
  if (!best) return [];
  const { parent, leaf } = best;
  return parent.key === leaf.key ? [leaf] : [{ key: parent.key, href: parent.href }, leaf];
}
