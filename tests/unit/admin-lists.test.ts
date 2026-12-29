import { createElement, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k, useLocale: () => "en" }));
import { usePageInRange } from "@/components/admin/shared";
import { codeText } from "@/lib/number-input";

/** The page a list ends up on when it was on `start` and the server now counts `total` entries. */
function pageAfter(start: number, data: { total: number; pageSize?: number } | null) {
  function List() {
    const [page, setPage] = useState(start);
    usePageInRange(page, data, setPage);
    return createElement("i", null, page);
  }
  return Number(renderToStaticMarkup(createElement(List)).replace(/\D/g, ""));
}

describe("the last entry of the last page was dealt with (BUG-115)", () => {
  it("goes to the page before it, not to an empty one", () => {
    expect(pageAfter(2, { total: 25, pageSize: 25 })).toBe(1);
    expect(pageAfter(4, { total: 41, pageSize: 20 })).toBe(3);
    expect(pageAfter(2, { total: 25 })).toBe(1);
  });
  it("leaves every other page alone", () => {
    expect(pageAfter(2, { total: 26, pageSize: 25 })).toBe(2);
    expect(pageAfter(1, { total: 0, pageSize: 25 })).toBe(1);
    expect(pageAfter(3, null)).toBe(3); // not answered yet
  });
});

describe("codes typed on any keyboard (BUG-113)", () => {
  it.each([["۱۲۳۴۵۶", "123456"], ["١٢٣٤٥٦", "123456"], ["123 456", "123456"], [" 123456\u200f", "123456"], ["ab1Cd-۲EFgh", "ab1Cd-2EFgh"]])("%s", (typed, code) => expect(codeText(typed)).toBe(code));
});
