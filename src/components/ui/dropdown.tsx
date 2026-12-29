"use client";
import { DropdownMenu as M } from "radix-ui";
import { cn } from "@/lib/utils";

export const Dropdown = M.Root;
export const DropdownTrigger = M.Trigger;
export function DropdownContent({ className, align = "end", ...p }: React.ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content align={align} sideOffset={8} className={cn("z-50 min-w-48 rounded-xl border border-border bg-bg-elevated p-1.5 shadow-2xl", className)} {...p} />
    </M.Portal>
  );
}
export function DropdownItem({ className, ...p }: React.ComponentProps<typeof M.Item>) {
  return <M.Item className={cn("flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-fg-muted outline-none data-[highlighted]:bg-surface-2 data-[highlighted]:text-fg [&_svg]:size-4", className)} {...p} />;
}
export function DropdownLabel({ className, ...p }: React.ComponentProps<typeof M.Label>) {
  return <M.Label className={cn("px-2.5 py-1.5 text-[11px] font-medium uppercase tracking-wider text-fg-subtle", className)} {...p} />;
}
export const DropdownSeparator = (p: React.ComponentProps<typeof M.Separator>) => <M.Separator className="my-1 h-px bg-border" {...p} />;
export const DropdownRadioGroup = M.RadioGroup;
export function DropdownRadioItem({ className, children, ...p }: React.ComponentProps<typeof M.RadioItem>) {
  return (
    <M.RadioItem className={cn("flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm text-fg-muted outline-none data-[highlighted]:bg-surface-2 data-[highlighted]:text-fg data-[state=checked]:text-fg", className)} {...p}>
      {children}
      <M.ItemIndicator><span className="size-1.5 rounded-full bg-accent block" /></M.ItemIndicator>
    </M.RadioItem>
  );
}
