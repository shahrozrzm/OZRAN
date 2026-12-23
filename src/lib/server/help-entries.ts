import { getMessages } from "next-intl/server";
import { DOC_SLUGS } from "@/lib/docs";
import type { HelpEntry } from "@/lib/help-search";

type Doc = { title: string; summary: string; sections: Record<string, { h: string; body: string }> };
const plain = (s: string) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

/** Every guide section and FAQ answer in the reader's language, with the address that opens it. */
export async function helpEntries(): Promise<HelpEntry[]> {
  const m = (await getMessages()) as unknown as { site: { docs: { pages: Record<string, Doc> } }; faq: { items: Record<string, { q: string; a: string }> } };
  const docs = DOC_SLUGS.flatMap((s) => {
    const d = m.site.docs.pages[s];
    return [{ href: `/docs/${s}`, title: d.title, text: plain(d.summary) }, ...Object.entries(d.sections).map(([k, x]) => ({ href: `/docs/${s}#${k}`, title: `${d.title}: ${x.h}`, text: plain(x.body) }))];
  });
  return [...docs, ...Object.entries(m.faq.items).map(([k, x]) => ({ href: `/faq#${k}`, title: x.q, text: plain(x.a) }))];
}
