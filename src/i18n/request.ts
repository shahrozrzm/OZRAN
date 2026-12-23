import { getRequestConfig } from "next-intl/server";
import { hasLocale } from "next-intl";
import { routing } from "./routing";
import en from "../messages/en.json";
import zh from "../messages/zh.json";
import es from "../messages/es.json";
import ar from "../messages/ar.json";
import fa from "../messages/fa.json";
import ru from "../messages/ru.json";
import fr from "../messages/fr.json";

// Static imports (not a template `import()`): bundlers for Cloudflare Workers cannot load dynamically resolved chunks.
const MESSAGES = { en, zh, es, ar, fa, ru, fr } as const;

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return { locale, messages: MESSAGES[locale], timeZone: "UTC" };
});
