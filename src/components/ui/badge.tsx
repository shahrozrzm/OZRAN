import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badge = cva("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap [&_svg]:size-3", {
  variants: {
    tone: {
      neutral: "border-border bg-surface-2 text-fg-muted",
      accent: "border-accent/30 bg-accent/10 text-accent",
      positive: "border-positive/30 bg-positive/10 text-positive",
      negative: "border-negative/30 bg-negative/10 text-negative",
      warning: "border-warning/30 bg-warning/10 text-warning",
      signal: "border-signal/30 bg-signal/10 text-signal",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ className, tone, ...p }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badge>) {
  return <span className={cn(badge({ tone }), className)} {...p} />;
}
