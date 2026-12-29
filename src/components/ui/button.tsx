import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

// btn-* names let a visual style restyle each variant in globals.css (quantum does).
const buttonVariants = cva(
  "relative inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-[background,color,border,box-shadow,transform] duration-200 select-none disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "btn-primary btn-sheen bg-fg text-bg hover:bg-fg/90 shadow-[0_1px_0_rgb(255_255_255/0.15)_inset]",
        metal: "btn-metal btn-sheen bg-metal text-[var(--metal-fg)] hover:brightness-110 shadow-[0_1px_0_rgb(255_255_255/0.4)_inset,0_6px_20px_-8px_var(--metal-glow)]",
        secondary: "btn-secondary bg-surface-2 text-fg border border-border hover:bg-surface-3 hover:border-border-strong",
        outline: "btn-outline border border-border-strong text-fg hover:bg-surface-2",
        ghost: "btn-ghost text-fg-muted hover:text-fg hover:bg-surface-2",
        danger: "btn-danger bg-negative text-white hover:bg-negative/90",
        link: "text-accent underline-offset-4 hover:underline px-0 h-auto",
      },
      size: {
        sm: "h-8 rounded-lg px-3 text-xs",
        md: "h-10 rounded-xl px-4 text-sm",
        lg: "h-12 rounded-xl px-6 text-[15px]",
        icon: "h-9 w-9 rounded-lg",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export function Button({ className, variant, size, asChild, loading, children, disabled, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {asChild ? children : (
        <>
          {loading && <Loader2 className="animate-spin" aria-hidden />}
          {children}
        </>
      )}
    </Comp>
  );
}

export { buttonVariants };
