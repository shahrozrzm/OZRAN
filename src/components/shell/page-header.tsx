import { BookOpen } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/**
 * Page title block used by every app page. Pure CSS motion (server component): the eyebrow, title, description and
 * accent line rise in one after another, and a soft aurora sits behind. All of it follows the Animations setting.
 */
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
    <div className={cn("page-header relative mb-6 flex flex-col gap-4 sm:mb-8 md:flex-row md:items-end md:justify-between", className)}>
      <div className="min-w-0">
        {eyebrow && (
          <p className="ph-in mb-2.5 inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.16em] text-accent">
            <span className="ph-dot size-1.5 rounded-full bg-accent" aria-hidden />{eyebrow}
          </p>
        )}
        <h1 className="ph-in ph-title font-display text-2xl font-semibold tracking-tight sm:text-[30px]" style={{ animationDelay: "60ms" }}>{title}</h1>
        <span className="ph-line mt-2 block h-0.5 w-16 rounded-full bg-gradient-to-r from-accent to-transparent rtl:bg-gradient-to-l" aria-hidden />
        {description && <p className="ph-in mt-2 max-w-2xl text-sm leading-relaxed text-fg-muted" style={{ animationDelay: "120ms" }}>{description}</p>}
        {docsHref && (
          <Link href={docsHref} className="ph-in mt-2 inline-flex items-center gap-1.5 text-xs text-fg-subtle hover:text-accent" style={{ animationDelay: "160ms" }}>
            <BookOpen className="size-3.5" /> {docsLabel}
          </Link>
        )}
      </div>
      {actions && <div className="ph-in flex flex-wrap items-center gap-2" style={{ animationDelay: "120ms" }}>{actions}</div>}
    </div>
  );
}
