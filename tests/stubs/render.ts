import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import fa from "@/messages/fa.json";

/** What a component shows at its first render, with the site's real texts. For parts no browser test can reach, such as Mainnet forms. */
export function render(children: ReactElement, locale: "en" | "fa" = "en") {
  const props = { locale, messages: (locale === "en" ? en : fa) as never, timeZone: "UTC" } as unknown as Parameters<typeof NextIntlClientProvider>[0];
  const html = renderToStaticMarkup(createElement(NextIntlClientProvider, props, children));
  /** The text inside the element with this test id, or undefined when it is not there. */
  const cell = (id: string) => {
    const at = html.indexOf(`data-testid="${id}"`);
    if (at < 0) return undefined;
    const start = html.indexOf(">", at) + 1;
    // Up to the end of that element: count nested tags.
    let depth = 1, i = start;
    for (const tag of html.slice(start).matchAll(/<(\/?)(\w+)[^>]*?(\/?)>/g)) {
      if (tag[1]) depth--; else if (!tag[3] && !["img", "input", "br", "hr"].includes(tag[2])) depth++;
      if (depth === 0) { i = start + tag.index!; break; }
    }
    return html.slice(start, i).replace(/<[^>]*>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<");
  };
  return { html, cell };
}
