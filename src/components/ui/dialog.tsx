"use client";
import { Dialog as D } from "radix-ui";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dialog = D.Root;

export function DialogContent({ className, children, title, description, hideClose, ...p }: React.ComponentProps<typeof D.Content> & { title: React.ReactNode; description?: React.ReactNode; hideClose?: boolean }) {
  const tc = useTranslations("ui");
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm data-[state=open]:animate-[fadeIn_.2s_ease] data-[state=closed]:animate-[fadeOut_.15s_ease_forwards]" />
      <D.Content
        className={cn(
          "dialog-content fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl border border-border bg-bg-elevated p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:pb-6 outline-none sm:inset-auto sm:start-1/2 sm:top-1/2 sm:w-full sm:max-w-lg sm:-translate-y-1/2 sm:rounded-3xl ltr:sm:-translate-x-1/2 rtl:sm:translate-x-1/2",
          className,
        )}
        {...p}
      >
        <div className="mb-5 pe-8">
          <D.Title className="font-display text-lg font-semibold tracking-tight">{title}</D.Title>
          {description ? <D.Description className="mt-1 text-sm text-fg-muted">{description}</D.Description> : <D.Description className="sr-only">{String(title)}</D.Description>}
        </div>
        {children}
        {!hideClose && (
          <D.Close className="absolute end-4 top-4 rounded-lg p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg" aria-label={tc("close")}>
            <X className="size-4" />
          </D.Close>
        )}
      </D.Content>
    </D.Portal>
  );
}
