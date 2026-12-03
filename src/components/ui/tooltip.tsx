"use client";
import { Tooltip as T } from "radix-ui";
import { Info } from "lucide-react";

export function TooltipProvider({ children }: { children: React.ReactNode }) {
  return <T.Provider delayDuration={200}>{children}</T.Provider>;
}

export function Tooltip({ content, children, side = "top" }: { content: React.ReactNode; children: React.ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content side={side} sideOffset={6} className="z-[60] max-w-xs rounded-lg border border-border bg-bg-elevated px-3 py-2 text-xs leading-relaxed text-fg shadow-xl">
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}

export function InfoTip({ content, label = "More info" }: { content: React.ReactNode; label?: string }) {
  return (
    <Tooltip content={content}>
      <button type="button" aria-label={label} className="inline-flex text-fg-subtle hover:text-fg-muted">
        <Info className="size-3.5" />
      </button>
    </Tooltip>
  );
}
