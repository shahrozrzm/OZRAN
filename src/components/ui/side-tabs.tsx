"use client";
import type { LucideIcon } from "lucide-react";
import { Select } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/misc";

export type SideTabGroup = { label?: string; items: { key: string; label: string; icon: LucideIcon }[] };

/**
 * Sections of a long settings-like page. Wide screens get a grouped list beside the content; phones get one labelled
 * menu above it, because a row of eight or more tabs hides most of its choices there.
 */
export function SideTabs({ value, onChange, groups, label, children }: { value: string; onChange: (v: string) => void; groups: SideTabGroup[]; label: string; children: React.ReactNode }) {
  const shown = groups.filter((g) => g.items.length);
  return (
    <Tabs value={value} onValueChange={onChange} orientation="vertical" className="grid grid-cols-1 gap-5 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start lg:gap-8">
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="lg:hidden" data-testid="side-tabs-select">
        {shown.map((g, i) => g.label
          ? <optgroup key={g.label} label={g.label}>{g.items.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</optgroup>
          : g.items.map((x) => <option key={`${i}${x.key}`} value={x.key}>{x.label}</option>))}
      </Select>
      <TabsList aria-label={label} className="hidden flex-col gap-0.5 overflow-visible border-0 bg-transparent p-0 lg:sticky lg:top-24 lg:flex" data-testid="side-tabs">
        {shown.map((g, i) => (
          <div key={g.label ?? i} role="presentation" className="contents">
            {g.label && <p role="presentation" className="px-3 pb-1 pt-4 text-[11px] font-medium uppercase tracking-wider text-fg-subtle">{g.label}</p>}
            {g.items.map((x) => (
              <TabsTrigger key={x.key} value={x.key} className="h-9 w-full justify-start gap-3 px-3 hover:bg-surface-2/60 data-[state=active]:bg-surface-2"><x.icon className="size-4 shrink-0" aria-hidden /><span className="truncate">{x.label}</span></TabsTrigger>
            ))}
          </div>
        ))}
      </TabsList>
      <div className="min-w-0">{children}</div>
    </Tabs>
  );
}
