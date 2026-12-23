import { cn } from "@/lib/utils";

/** A titled block of the Token Hub; the id is the target of the section navigation. */
export function HubSection({ id, title, intro, aside, children, className }: { id: string; title: string; intro?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn("scroll-mt-36", className)}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <h2 id={`${id}-title`} className="font-display text-2xl font-semibold tracking-tight sm:text-[1.7rem]">{title}</h2>
          {intro && <p className="mt-2 text-sm leading-relaxed text-fg-muted sm:text-base">{intro}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}
