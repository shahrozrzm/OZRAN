export type HelpEntry = { href: string; title: string; text: string };

const norm = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").replace(/\u200c/g, " ").replace(/ي/g, "ی").replace(/ك/g, "ک").toLowerCase();

/** Entries that contain every word of the query, title matches first. Accents, letter case and Arabic/Persian letter variants are ignored. */
export function searchHelp(entries: HelpEntry[], query: string, max = 8): HelpEntry[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (query.trim().length < 2) return [];
  return entries
    .map((e) => { const title = norm(e.title); const all = `${title} ${norm(e.text)}`; return { e, hit: words.every((w) => all.includes(w)), score: words.filter((w) => title.includes(w)).length }; })
    .filter((x) => x.hit)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.e);
}
