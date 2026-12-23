import { readFileSync } from "node:fs";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { locales } from "@/i18n/routing";
import { botError, botReason, notificationText, notificationVars } from "@/lib/notification-text";
import { FAILURE_REASONS } from "./fixtures/bot-reasons";

const tr = (locale: string) => createTranslator({ locale, messages: JSON.parse(readFileSync(`src/messages/${locale}.json`, "utf8")) });

describe("notification texts", () => {
  it("shows no raw code or English fallback word in any language", () => {
    for (const l of locales) {
      const t = tr(l);
      for (const kind of ["swap", "token_create"]) {
        const text = notificationText(t, "notifications.txFailed.body", notificationVars(t, { kind }));
        expect(text, l).not.toMatch(/token_create|\{|notifications\./);
        if (l !== "en") expect(text, l).not.toMatch(/token creation/);
      }
      for (const status of ["active", "restricted"]) {
        const text = notificationText(t, "notifications.accountStatus.body", notificationVars(t, { status }));
        if (l !== "en") expect(text, l).not.toMatch(/\b(active|restricted)\b(?!a)/);
      }
    }
  });
  it("translates every reason the copy bot can stop for", () => {
    for (const reason of FAILURE_REASONS) {
      expect(botReason(tr("en"), reason), reason).not.toMatch(/\{|copyTrade\./);
      for (const l of locales.filter((x) => x !== "en")) expect(botReason(tr(l), reason), `${l}: ${reason}`).not.toBe(reason);
    }
    expect(botError(tr("fa"), "Stopped: 3 failed trades in a row")).toContain("3 معامله ناموفق");
    expect(botError(tr("fr"), "Expired: turn it on again to continue")).toMatch(/^Expiré/);
  });
  it("keeps unknown reasons, network errors and free text as they are, and shortens addresses", () => {
    const t = tr("fa");
    expect(botError(t, "Stopped: something new")).toContain("something new");
    expect(botError(t, "fetch failed")).toBe("fetch failed");
    expect(notificationText(t, "Plain title", {})).toBe("Plain title");
    expect(notificationVars(t, { tokenAddress: "So11111111111111111111111111111111111111112", name: "A" })).toMatchObject({ name: "A" });
    expect(notificationVars(t, { tokenAddress: "So11111111111111111111111111111111111111112" }).tokenAddress.length).toBeLessThan(15);
  });
});
