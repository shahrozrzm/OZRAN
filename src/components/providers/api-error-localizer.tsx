"use client";
import { useLayoutEffect } from "react";
import { useTranslations } from "next-intl";
import { setApiErrorTranslator } from "@/lib/client/api";

/** The generic default message the server sends with a bare 403 (a custom message is kept as is). */
const DEFAULT_FORBIDDEN = "You do not have permission to perform this action";

const camel = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+(.)/g, (_, c: string) => c.toUpperCase());

/** Display names of the market data providers the server names in a 502 UPSTREAM_ERROR (`details.provider`). */
const PROVIDERS: Record<string, string> = {
  jupiter: "Jupiter",
  coingecko: "CoinGecko",
  dexscreener: "DexScreener",
  geckoterminal: "GeckoTerminal",
  birdeye: "Birdeye",
  helius: "Helius",
  "solana-rpc": "Solana RPC",
};

/**
 * Translates generic API errors into the reader's language, by error code, for every api() call (error cards and
 * toasts alike). Free-text messages written for a specific situation are left as the server sent them.
 * Registered in a layout effect so it is in place before any data-fetching (passive) effect runs.
 */
export function ApiErrorLocalizer() {
  const t = useTranslations("errors.api");
  useLayoutEffect(() => {
    setApiErrorTranslator((code, message, details, status) => {
      const d = (details && typeof details === "object" ? details : {}) as Record<string, unknown>;
      switch (code) {
        case "UNAUTHORIZED":
          return t("signIn");
        case "FORBIDDEN":
          return message === DEFAULT_FORBIDDEN ? t("forbidden") : undefined;
        case "SIGN_IN_AGAIN":
          return t("signInAgain");
        case "SECOND_FACTOR_REQUIRED":
          return t("secondFactor");
        case "WRONG_CODE":
          return t("wrongCode");
        case "NOT_FOUND": {
          const key = typeof d.resource === "string" ? `resources.${camel(d.resource)}` : "resources.resource";
          return t.has(key) ? t("notFound", { resource: t(key) }) : undefined;
        }
        case "RATE_LIMITED":
          return typeof d.retryAfter === "number" ? t("rateLimited", { seconds: d.retryAfter }) : undefined;
        case "VALIDATION_ERROR":
          return t("invalid");
        case "INTERNAL":
          return t("internal");
        case "DATABASE_UNAVAILABLE":
          return t("database");
        case "BAD_RESPONSE":
          return t("badResponse", { status });
        case "NETWORK":
          return t("network");
        case "SERVICE_CLOSED":
          return t("serviceClosed");
        case "UPSTREAM_ERROR": {
          // "<provider> is unavailable (rate limited)" when the provider answered 429 (BUG-019), else "(HTTP 5xx)" etc.
          const provider = typeof d.provider === "string" ? PROVIDERS[d.provider] : undefined;
          if (!provider) return undefined;
          return message.includes("(rate limited)") ? t("upstreamBusy", { provider }) : t("upstream", { provider });
        }
        case "BAD_REQUEST":
          return d.code === "SECRET_DETECTED" ? t("secretDetected") : undefined;
        case "FEATURE_UNAVAILABLE":
          return message.startsWith("Temporarily paused by OZRAN operators") ? t("paused") : undefined;
        default:
          return undefined;
      }
    });
    return () => setApiErrorTranslator(null);
  }, [t]);
  return null;
}
