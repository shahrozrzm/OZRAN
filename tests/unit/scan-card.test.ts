import { describe, expect, it } from "vitest";
import { scanUrl, shareIndicators, shareText, shareToken, telegramShare, xLength, xShare } from "@/lib/client/scan-card";
import type { Indicator } from "@/lib/solana/scan-token";
import ar from "@/messages/ar.json";
import en from "@/messages/en.json";
import es from "@/messages/es.json";
import fa from "@/messages/fa.json";
import fr from "@/messages/fr.json";
import ru from "@/messages/ru.json";
import zh from "@/messages/zh.json";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const token = (symbol: string) => shareToken({ mint: MINT, metadata: { source: "metaplex", symbol }, market: null });

describe("sharing a token scan", () => {
  it("a symbol written by a stranger carries no link, sentence or direction mark, and the address is always there", () => {
    expect(token("Bonk")).toBe("Bonk (DezX…B263)");
    expect(token("free.sol/claim now\u202e")).toBe("freesolclaim (DezX…B263)");
    expect(token("")).toBe("DezX…B263");
  });

  it("minting and freezing come first, then the most serious; unknown and context are left out", () => {
    const all: Indicator[] = [
      { key: "organic", level: "info", value: 9 }, { key: "liquidity", level: "ok", value: 5 }, { key: "concentration", level: "unknown" },
      { key: "metadataMutable", level: "caution" }, { key: "ext_permanentDelegate", level: "warning" },
      { key: "freezeAuthority", level: "ok" }, { key: "mintAuthority", level: "warning" },
    ];
    expect(shareIndicators(all).map((i) => i.key)).toEqual(["mintAuthority", "freezeAuthority", "ext_permanentDelegate", "metadataMutable", "liquidity"]);
    expect(shareIndicators(all, 3)).toHaveLength(3);
  });

  it("links to the same scan at the main address, with everything encoded", () => {
    const url = scanUrl("fa", MINT, "mainnet");
    expect(url).toBe(`https://ozran.ir/fa/app/scanner/token?address=${MINT}&network=mainnet`);
    for (const link of [telegramShare("a & b\n#c", url), xShare("a & b\n#c", url)]) {
      const p = new URL(link).searchParams;
      expect(p.get("url")).toBe(url);
      expect(p.get("text")).toBe("a & b\n#c");
    }
  });

  // X counts a link as 23 and a Chinese character as 2; more than 280 cannot be posted.
  it.each(Object.entries({ ar, en, es, fa, fr, ru, zh }))("the text fits in one post on X: %s", (_l, m) => {
    const s = m.scanner.token, title = (k: string) => (s.ind as Record<string, { title: string }>)[k].title;
    const row = (key: string, value: string) => ({ key, level: "warning" as const, label: title(key), value });
    const text = shareText({ title: s.shareLead.replace("{token}", "ABCDEFGHIJKL (DezX…B263)"), note: s.shareNote,
      rows: [row("mintAuthority", s.shareActive), row("freezeAuthority", s.shareActive), row("singleHolder", "100.00%"), row("concentration", "100.00%"), row("metadataMutable", m.creator.mutable)] });
    expect(xLength(text) + 24).toBeLessThanOrEqual(280);
    // Minting and freezing are never the ones left out.
    expect(text).toContain(title("mintAuthority"));
    expect(text).toContain(title("freezeAuthority"));
    expect(text).toContain(s.shareNote);
  });
});
