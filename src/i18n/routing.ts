import { defineRouting } from "next-intl/routing";

export const locales = ["en", "zh", "es", "ar", "fa", "ru", "fr"] as const;
export type Locale = (typeof locales)[number];
export const rtlLocales: readonly Locale[] = ["ar", "fa"];

export const routing = defineRouting({
  locales,
  defaultLocale: "en",
  localePrefix: "as-needed",
  localeCookie: { name: "NEXT_LOCALE", maxAge: 60 * 60 * 24 * 365 },
});

export function isRtl(locale: string) {
  return (rtlLocales as readonly string[]).includes(locale);
}
