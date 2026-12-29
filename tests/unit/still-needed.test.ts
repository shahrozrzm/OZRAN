import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { StillNeeded, type Need } from "@/components/ui/still-needed";
import { bodySchema, replySchema } from "@/lib/support/tickets";
import en from "@/messages/en.json";
import fa from "@/messages/fa.json";

vi.mock("@/lib/server/db", () => ({ db: {} }));

const text = (items: Need[], locale = "en", messages: object = en) =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages, timeZone: "UTC" } as never, createElement(StillNeeded, { items }))).replace(/<[^>]+>/g, "");

describe("why a button is off", () => {
  it("names only what is missing, with the least length", () => {
    expect(text([[true, "Subject", 3], [false, "Category"], [true, "Message", 5]])).toBe("Still needed: Subject (at least 3 characters) and Message (at least 5 characters)");
  });
  it("shows nothing when nothing is missing", () => {
    expect(text([[false, "Subject", 3]])).toBe("");
  });
  it("speaks the reader's language with its digits", () => {
    expect(text([[true, "موضوع", 3]], "fa", fa)).toBe("برای ادامه لازم است: موضوع (حداقل ۳ نویسه)");
  });
  it("a ticket takes a one-word answer, but not an empty one", () => {
    expect(replySchema.safeParse("ok").success).toBe(true);
    expect(replySchema.safeParse("  ").success).toBe(false);
    expect(bodySchema.safeParse("ok").success).toBe(false);
  });
});
