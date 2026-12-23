import type { Metadata } from "next";
import { locales, routing } from "@/i18n/routing";

const localUrl = (locale: string, path: string) => `${locale === routing.defaultLocale ? "" : `/${locale}`}${path}` || "/";

/**
 * Metadata of a public page: its own canonical address, the same page in every other language, and the title, text and
 * picture shown when it is shared. `path` is the address without a language, "" for the home page.
 */
export function pageMetadata(p: { locale: string; path: string; title?: string; description?: string; shareTitle: string; image?: string }): Metadata {
  const images = [{ url: p.image ?? "/og/ozran.png", width: 1200, height: 630, alt: "OZRAN" }];
  const share = { title: p.shareTitle, ...(p.description ? { description: p.description } : {}) };
  return {
    ...(p.title ? { title: p.title } : {}),
    ...(p.description ? { description: p.description } : {}),
    alternates: {
      canonical: localUrl(p.locale, p.path),
      languages: { ...Object.fromEntries(locales.map((l) => [l, localUrl(l, p.path)])), "x-default": localUrl(routing.defaultLocale, p.path) },
    },
    openGraph: { ...share, url: localUrl(p.locale, p.path), siteName: "OZRAN", type: "website", locale: p.locale, images },
    twitter: { ...share, card: "summary_large_image", site: "@THEOZRAN", creator: "@THEOZRAN", images: images.map((i) => i.url) },
  };
}
