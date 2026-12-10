import { Children, type ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { Notice } from "@/components/ui/misc";

/**
 * Renders a message-defined document: { title, description, sections: { key: { h, body } } }.
 * Body paragraphs are separated by blank lines. `<code>…</code>` in a body renders as left-to-right
 * code, so paths and JSON stay readable inside right-to-left text.
 */
export async function ProseDoc({ ns, sections, legal, updated, descriptionKey = "description", compact, note }: { ns: string; sections: string[]; legal?: boolean; updated?: string; descriptionKey?: string; compact?: boolean; note?: ReactNode }) {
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
        <h1 className="font-display text-4xl font-semibold tracking-tight [overflow-wrap:anywhere] hyphens-auto">{t("title")}</h1>
        <p className="mt-3 text-lg text-fg-muted">{t(descriptionKey)}</p>
        {updated && <p className="mt-2 text-xs text-fg-subtle">{s("updated", { date: updated })}</p>}
        {legal && <Notice tone="warning" className="mt-6">{s("draftLegal")}</Notice>}
        {note && <p className="mt-3 rounded-xl border border-border bg-surface-2/60 px-4 py-3 text-sm text-fg-muted">{note}</p>}
        <div className="mt-10 grid gap-10">
          {sections.map((k) => (
            <section key={k} id={k} className="scroll-mt-24">
              <h2 className="font-display text-xl font-semibold">{t(`sections.${k}.h`)}</h2>
              {paragraphs(t.rich(`sections.${k}.body`, { code: (c) => <code dir="ltr" className="whitespace-nowrap rounded bg-surface-2 px-1 py-0.5 font-mono text-[0.9em] text-fg">{c}</code> })).map((para, i) => <p key={i} className="mt-3 leading-relaxed text-fg-muted">{para}</p>)}
            </section>
          ))}
        </div>
      </article>
    </div>
  );
}

/** Splits rich-text output into paragraphs at blank lines inside its string chunks. */
function paragraphs(node: ReactNode): ReactNode[][] {
  const out: ReactNode[][] = [[]];
  Children.toArray(node).forEach((part) => {
    if (typeof part !== "string") { out[out.length - 1].push(part); return; }
    part.split("\n\n").forEach((piece, i) => { if (i > 0) out.push([]); if (piece) out[out.length - 1].push(piece); });
  });
  return out.filter((p) => p.length > 0);
}

export function sectionKeys(messages: Record<string, unknown>, path: string[]) {
  let o: unknown = messages;
  for (const p of path) o = (o as Record<string, unknown>)?.[p];
  return Object.keys((o as Record<string, unknown>) ?? {});
}
