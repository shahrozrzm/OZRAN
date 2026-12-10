import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { Inter, Space_Grotesk, JetBrains_Mono, IBM_Plex_Sans_Arabic } from "next/font/google";
import { routing, isRtl } from "@/i18n/routing";
import { Providers } from "@/components/providers";
import { publicEnv } from "@/lib/env";
import { SOCIAL } from "@/lib/roadmap";
import "../globals.css";
import { PREFS_BOOT_SCRIPT, TRUSTED_TYPES_BOOT_SCRIPT } from "@/lib/prefs-boot";
// Each route-group layout adds the messages its client components need (see src/i18n/client-messages.ts).
import { pickMessages, SHELL_NAMESPACES } from "@/i18n/client-messages";

const inter = Inter({ subsets: ["latin", "cyrillic"], variable: "--font-inter", display: "swap" });
const grotesk = Space_Grotesk({ subsets: ["latin"], variable: "--font-grotesk", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin", "cyrillic"], variable: "--font-mono-jb", display: "swap" });
const arabic = IBM_Plex_Sans_Arabic({ subsets: ["arabic"], weight: ["400", "500", "600", "700"], variable: "--font-arabic", display: "swap" });

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    metadataBase: new URL(publicEnv.appUrl),
    title: { default: t("title"), template: "%s · OZRAN" },
    description: t("description"),
    applicationName: "OZRAN",
    openGraph: { title: t("title"), description: t("description"), siteName: "OZRAN", type: "website" },
    twitter: { card: "summary_large_image", site: "@THEOZRAN", creator: "@THEOZRAN" },
    icons: {
      icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }],
      apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
    },
    manifest: "/manifest.webmanifest",
    // iOS home-screen app: full-screen, status bar drawn over our dark header (safe-area padding keeps content clear of it).
    appleWebApp: { capable: true, title: "OZRAN", statusBarStyle: "black-translucent" },
    formatDetection: { telephone: false, address: false, email: false },
    alternates: { languages: Object.fromEntries(routing.locales.map((l) => [l, l === "en" ? "/" : `/${l}`])) },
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
    <html lang={locale} dir={dir} suppressHydrationWarning className={`${inter.variable} ${grotesk.variable} ${mono.variable} ${arabic.variable}`}>
      <head>
        {/* Trusted Types default policy: only same-origin script URLs (static script, must come first). */}
        <script dangerouslySetInnerHTML={{ __html: TRUSTED_TYPES_BOOT_SCRIPT }} />
        {/* Applies the saved visual style before paint (static script, reads only this site's localStorage). */}
        <script dangerouslySetInnerHTML={{ __html: PREFS_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-dvh">
        {/* Links the site to its official accounts for search engines. Static data only: no user input. */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name: "OZRAN", url: publicEnv.appUrl, logo: `${publicEnv.appUrl}/icon.svg`, sameAs: [SOCIAL.x, SOCIAL.telegram] }) }} />
        <NextIntlClientProvider messages={pickMessages(await getMessages(), SHELL_NAMESPACES)}>
          <Providers dir={dir}>{children}</Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
