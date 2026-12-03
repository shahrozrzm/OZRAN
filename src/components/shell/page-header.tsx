import { BookOpen } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export function PageHeader({ title, description, eyebrow, actions, docsHref, docsLabel, className }: {
  title: React.ReactNode;
  description?: React.ReactNode;
  eyebrow?: React.ReactNode;
  actions?: React.ReactNode;
  docsHref?: string;
  docsLabel?: string;
  className?: string;
}) {
  return (
    <div className={cn("mb-6 flex flex-col gap-4 sm:mb-8 md:flex-row md:items-end md:justify-between", className)}>
      <div className="min-w-0">
        {eyebrow && <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.18em] text-accent">{eyebrow}</p>}
        <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-fg-muted">{description}</p>}
        {docsHref && (
          <Link href={docsHref} className="mt-2 inline-flex items-center gap-1.5 text-xs text-fg-subtle hover:text-accent">
            <BookOpen className="size-3.5" /> {docsLabel}
          </Link>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
