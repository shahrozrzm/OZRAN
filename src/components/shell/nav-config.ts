import {
  LayoutGrid, LineChart, ScanSearch, Wallet as WalletIcon, Star, Coins, Rocket, ArrowLeftRight, Landmark, PieChart,
  BarChart3, BookOpen, Settings, Shield, PlusCircle, ListChecks, Droplets, History, Clock, Repeat, FolderKanban, Copy, ReceiptText,
  Gauge, FlaskConical, LifeBuoy, CalendarClock, Vote, ShieldCheck, TrendingUp, LockKeyhole, Sparkles, ScrollText, Code2, Users, Hexagon, MessagesSquare, Map as MapIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type NavItem = { key: string; href: string; icon: LucideIcon; children?: { key: string; href: string; icon: LucideIcon }[]; permission?: string };

export const NAV: NavItem[] = [
  { key: "overview", href: "/app", icon: LayoutGrid },
  {
    key: "marketScanner", href: "/app/market", icon: LineChart,
    children: [
      { key: "markets", href: "/app/market", icon: LineChart },
      { key: "tokenScanner", href: "/app/scanner/token", icon: ScanSearch },
      { key: "trustScore", href: "/app/trust", icon: Gauge },
      { key: "walletScanner", href: "/app/scanner/wallet", icon: WalletIcon },
      { key: "watchlists", href: "/app/watchlists", icon: Star },
    ],
  },
  {
    key: "tokenCreator", href: "/app/create", icon: Coins,
    children: [
      { key: "launchSimulator", href: "/app/simulator", icon: FlaskConical },
      { key: "createToken", href: "/app/create", icon: PlusCircle },
      { key: "myTokens", href: "/app/tokens", icon: ListChecks },
      { key: "receipts", href: "/app/receipts", icon: ReceiptText },
    ],
  },
  {
    key: "launchpad", href: "/app/launchpad", icon: Rocket,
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
    key: "trading", href: "/app/trade", icon: ArrowLeftRight,
    children: [
      { key: "swap", href: "/app/trade", icon: ArrowLeftRight },
      { key: "limitOrders", href: "/app/trade/limit", icon: Clock },
      { key: "dca", href: "/app/trade/dca", icon: Repeat },
      { key: "copyTrading", href: "/app/trade/copy", icon: Copy },
      { key: "tradeHistory", href: "/app/trade/history", icon: History },
    ],
  },
  { key: "ozrn", href: "/ozran", icon: Hexagon },
  { key: "transactions", href: "/app/transactions", icon: ScrollText },
  { key: "vaults", href: "/app/vaults", icon: Landmark },
  { key: "portfolio", href: "/app/portfolio", icon: PieChart },
  { key: "analytics", href: "/app/analytics", icon: BarChart3 },
  { key: "community", href: "/community", icon: MessagesSquare,
    children: [
      { key: "community", href: "/community", icon: MessagesSquare },
      { key: "governance", href: "/app/governance", icon: Vote },
    ],
  },
  { key: "roadmap", href: "/roadmap", icon: MapIcon },
  { key: "documentation", href: "/docs", icon: BookOpen },
  { key: "support", href: "/app/support", icon: LifeBuoy },
  { key: "settings", href: "/app/settings", icon: Settings },
  { key: "developer", href: "/app/developer", icon: Code2 },
  { key: "referrals", href: "/app/referrals", icon: Users },
  { key: "admin", href: "/app/admin", icon: Shield, permission: "admin.access" },
];

export function isActive(pathname: string, href: string) {
  if (href === "/app") return pathname === "/app";
  return pathname === href || pathname.startsWith(href + "/");
}
