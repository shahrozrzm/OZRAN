import { localeCookie, routing } from "./routing";

const { name, maxAge } = localeCookie;

/** Keeps the language of the page the visitor opened, so that an address without a language opens in it next time. */
export function rememberLocale(locale: string) {
  const saved = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
  if ((saved ?? routing.defaultLocale) !== locale) writeLocale(locale);
}

export function writeLocale(locale: string) {
  document.cookie = `${name}=${locale}; path=/; max-age=${maxAge}; samesite=lax`;
}
