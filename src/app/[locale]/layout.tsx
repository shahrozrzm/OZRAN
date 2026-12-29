import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { Inter, Space_Grotesk, JetBrains_Mono, IBM_Plex_Sans_Arabic, Estedad } from "next/font/google";
import { routing, isRtl } from "@/i18n/routing";
import { Providers } from "@/components/providers";
import { publicEnv } from "@/lib/env";
import { SOCIAL } from "@/lib/roadmap";
import "../globals.css";
import { PREFS_BOOT_SCRIPT } from "@/lib/prefs-boot";
// Each route-group layout adds the messages its client components need (see src/i18n/client-messages.ts).
import { pickMessages, SHELL_NAMESPACES } from "@/i18n/client-messages";

// `subsets` only says which files every page preloads. The other alphabets stay in the CSS and are fetched when a page uses them.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const grotesk = Space_Grotesk({ subsets: ["latin"], variable: "--font-grotesk", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono-jb", display: "swap" });
// Persian and Arabic. These come first in the font lists of globals.css, so they must not bring next/font's "Fallback" face
// (Arial) with them: it has Latin and Arabic letters and would take the place of the fonts behind it (BUG-142).
const arabic = IBM_Plex_Sans_Arabic({ subsets: ["arabic"], weight: ["400", "500", "600", "700"], variable: "--font-arabic", display: "swap", preload: false, adjustFontFallback: false });
// Persian: one variable file with Persian letter and digit shapes, instead of one file per weight.
const persian = Estedad({ subsets: ["arabic"], variable: "--font-arabic", display: "swap", preload: false, adjustFontFallback: false });

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  // Language alternates and canonical addresses belong to single pages: see pageMetadata().
  return {
    metadataBase: new URL(publicEnv.appUrl),
    title: { default: t("title"), template: "%s · OZRAN" },
    description: t("description"),
    applicationName: "OZRAN",
    openGraph: { title: t("title"), description: t("description"), siteName: "OZRAN", type: "website", images: [{ url: "/og/ozran.png", width: 1200, height: 630, alt: "OZRAN" }] },
    twitter: { card: "summary_large_image", site: "@THEOZRAN", creator: "@THEOZRAN" },
    icons: {
      icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }],
      apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
    },
    manifest: "/manifest.webmanifest",
    // iOS home-screen app: full-screen, status bar drawn over our dark header (safe-area padding keeps content clear of it).
    appleWebApp: { capable: true, title: "OZRAN", statusBarStyle: "black-translucent" },
    formatDetection: { telephone: false, address: false, email: false },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#07080a" },
    { media: "(prefers-color-scheme: light)", color: "#f6f6f3" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function LocaleLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const dir = isRtl(locale) ? "rtl" : "ltr";

  return (
    <html lang={locale} dir={dir} suppressHydrationWarning className={`${inter.variable} ${grotesk.variable} ${mono.variable} ${locale === "fa" ? persian.variable : arabic.variable}`}>
      <head>
        {/* Applies the saved visual style before paint (static script, reads only this site's localStorage). */}
        <script dangerouslySetInnerHTML={{ __html: PREFS_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-dvh">
        {publicEnv.staging && <p dir="ltr" className="pointer-events-none fixed bottom-2 left-2 z-[100] rounded-md bg-warning px-2 py-1 text-xs font-semibold text-black">STAGING</p>}
        {/* Links the site to its official accounts for search engines. Static data only: no user input. */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name: "OZRAN", url: publicEnv.appUrl, logo: `${publicEnv.appUrl}/icon.svg`, sameAs: [SOCIAL.x, SOCIAL.telegram] }) }} />
        <NextIntlClientProvider messages={pickMessages(await getMessages(), SHELL_NAMESPACES)}>
          <Providers dir={dir}>{children}</Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
