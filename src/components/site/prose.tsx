import { getTranslations } from "next-intl/server";
import { Notice } from "@/components/ui/misc";

/** Renders a message-defined document: { title, description, sections: { key: { h, body } } }. Body paragraphs are separated by blank lines. */
export async function ProseDoc({ ns, sections, legal, updated, descriptionKey = "description", compact }: { ns: string; sections: string[]; legal?: boolean; updated?: string; descriptionKey?: string; compact?: boolean }) {
  const t = await getTranslations(ns);
  const s = await getTranslations("site");
  return (
    <div className={`mx-auto grid max-w-6xl gap-10 px-5 pb-16 lg:grid-cols-[220px_1fr] ${compact ? "pt-8" : "pt-28"}`}>
      <aside className="hidden lg:block">
        <nav aria-label={s("onThisPage")} className="sticky top-24 grid gap-2 text-sm">
          <p className="mb-1 text-xs font-medium uppercase tracking-wider text-fg-subtle">{s("onThisPage")}</p>
          {sections.map((k) => <a key={k} href={`#${k}`} className="text-fg-muted hover:text-fg">{t(`sections.${k}.h`)}</a>)}
        </nav>
      </aside>
      <article className="min-w-0">
        <h1 className="font-display text-4xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="mt-3 text-lg text-fg-muted">{t(descriptionKey)}</p>
        {updated && <p className="mt-2 text-xs text-fg-subtle">{s("updated", { date: updated })}</p>}
        {legal && <Notice tone="warning" className="mt-6">{s("draftLegal")}</Notice>}
        <div className="mt-10 grid gap-10">
          {sections.map((k) => (
            <section key={k} id={k} className="scroll-mt-24">
              <h2 className="font-display text-xl font-semibold">{t(`sections.${k}.h`)}</h2>
              {t(`sections.${k}.body`).split("\n\n").map((para, i) => <p key={i} className="mt-3 leading-relaxed text-fg-muted">{para}</p>)}
            </section>
          ))}
        </div>
      </article>
    </div>
  );
}

export function sectionKeys(messages: Record<string, unknown>, path: string[]) {
  let o: unknown = messages;
  for (const p of path) o = (o as Record<string, unknown>)?.[p];
  return Object.keys((o as Record<string, unknown>) ?? {});
}
