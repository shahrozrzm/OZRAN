import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * BUG-142: next/font adds a "Fallback" face made of Arial behind each font. Arial has Arabic and Persian letters, so a
 * Persian font listed after Inter was never used on a phone or computer that has Arial.
 */
describe("the font of Persian and Arabic", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const layout = readFileSync("src/app/[locale]/layout.tsx", "utf8");
  const block = css.slice(css.indexOf("html:is(:lang(fa), :lang(ar)) {"));

  it.each(["sans", "display", "mono"])("comes before every other font (%s)", (kind) => {
    expect(block.slice(0, block.indexOf("}"))).toMatch(new RegExp(`--type-${kind}: var\\(--font-arabic\\),`));
    // The theme is inlined into the classes: it must name the list that a language can change, not the fonts.
    expect(css).toContain(`--font-${kind}: var(--type-${kind});`);
  });

  it("does not bring an Arial fallback of its own, which would take the Latin letters", () => {
    for (const name of ["IBM_Plex_Sans_Arabic(", "Estedad("]) {
      const call = layout.slice(layout.indexOf(name), layout.indexOf(")", layout.indexOf(name)));
      expect(call).toContain("adjustFontFallback: false");
    }
  });
});
