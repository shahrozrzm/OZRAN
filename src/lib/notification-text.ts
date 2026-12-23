import { shortAddress } from "@/lib/utils";

/** The part of a next-intl root translator these helpers need (client `useTranslations()` or server `getTranslations`). */
type T = { (key: never, values?: never): string; has: (key: never) => boolean };
const call = (t: T, key: string, values: Record<string, string> = {}) => t(key as never, values as never);
const has = (t: T, key: string) => t.has(key as never);

/**
 * Why the copy bot stopped, as the executors write it (English, also kept in the database), mapped to message keys. Done
 * when the text is shown rather than when it is written, so stored rows are translated too and the executors stay as they are.
 */
const BOT_REASONS: [RegExp, string, string?][] = [
  [/^the vault program is not available here$/, "vaultUnavailable"],
  [/^the vault changed \((.+)\)$/, "vaultChanged"],
  [/^the wallet's roles changed \(.*\)$/, "rolesChanged"],
  [/^the OZRAN fee is not set up on this network yet$/, "feeMissing"],
  [/^turn automation on again to accept the updated terms$/, "termsUpdated"],
  [/^the OZRAN fee \(([\d.]+)%\) is above what you accepted/, "feeAbove", "fee"],
  [/^(\d+) failed trades in a row$/, "failures", "n"],
  [/^daily loss limit reached \(([\d.]+)% in 24 h\)$/, "dailyLoss", "pct"],
];

/** The reason in the reader's language, or the stored text when it is not one of the known reasons. */
export function botReason(t: T, text: string) {
  for (const [re, key, arg] of BOT_REASONS) {
    const m = re.exec(text);
    if (m) return call(t, `copyTrade.stop.${key}`, arg ? { [arg]: m[1] } : {});
  }
  return text;
}

/** The bot's last error as stored ("Stopped: …", "Expired: …", or a network error, which stays as it is). */
export function botError(t: T, stored: string) {
  if (stored.startsWith("Expired:")) return call(t, "copyTrade.stop.expired");
  if (!stored.startsWith("Stopped: ")) return stored;
  return call(t, "copyTrade.stop.stopped", { reason: botReason(t, stored.slice("Stopped: ".length)) });
}

/** Values for a notification's texts: addresses shortened; transaction kinds, account states and bot reasons in words. */
export function notificationVars(t: T, data: Record<string, unknown> | null | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(data ?? {}).map(([k, v]) => {
    const s = String(v ?? "");
    if (k.toLowerCase().includes("address") && s.length > 32) return [k, shortAddress(s)];
    if (k === "kind" && has(t, `notifications.kinds.${s}`)) return [k, call(t, `notifications.kinds.${s}`)];
    if (k === "status" && has(t, `notifications.states.${s}`)) return [k, call(t, `notifications.states.${s}`)];
    if (k === "item" && has(t, `roadmap.items.${s}.title`)) return [k, call(t, `roadmap.items.${s}.title`)];
    if (k === "roadmapStatus" && has(t, `roadmap.status.${s}`)) return [k, call(t, `roadmap.status.${s}`)];
    if (k === "reason") return [k, botReason(t, s)];
    return [k, s];
  }));
}

/** A notification's title or body: a message key rendered in the reader's language, or free text shown as it is. */
export function notificationText(t: T, key: string, vars: Record<string, string>) {
  return key.startsWith("notifications.") && has(t, key) ? call(t, key, vars) : key;
}
