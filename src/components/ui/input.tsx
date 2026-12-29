import { cn } from "@/lib/utils";
import { latinDigits, plainDecimal } from "@/lib/number-input";

const base = "w-full rounded-xl border border-border bg-surface-2/60 px-3.5 text-sm text-fg placeholder:text-fg-subtle transition-colors focus:border-accent/60 focus:bg-surface focus:outline-none focus:ring-4 focus:ring-ring/20 disabled:opacity-60 aria-[invalid=true]:border-negative/70";

/** An amount field hands its owner plain digits with a dot, whatever keyboard they were typed on (BUG-067). */
function plainNumber(el: HTMLInputElement, decimal: boolean) {
  const v = decimal ? plainDecimal(el.value) : latinDigits(el.value);
  if (v === el.value) return;
  const fromEnd = el.value.length - (el.selectionStart ?? el.value.length);
  el.value = v;
  const at = Math.max(0, v.length - fromEnd);
  if (el.ownerDocument.activeElement === el) el.setSelectionRange(at, at);
}
export function Input({ className, onChange, onBlur, ...p }: React.ComponentProps<"input">) {
  const number = (p.inputMode === "decimal" || p.inputMode === "numeric") && (!p.type || p.type === "text");
  const plain = <E extends React.SyntheticEvent<HTMLInputElement>>(f?: (e: E) => void) =>
    number && f ? (e: E) => { plainNumber(e.currentTarget, p.inputMode === "decimal"); f(e); } : f;
  return <input className={cn(base, "h-10", className)} {...p} onChange={plain(onChange)} onBlur={plain(onBlur)} />;
}
export function Textarea({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(base, "min-h-24 py-2.5", className)} {...p} />;
}
export function Select({ className, children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(base, "h-10 appearance-none bg-[length:16px] bg-[right_0.75rem_center] bg-no-repeat pe-9 rtl:bg-[left_0.75rem_center]", className)}
      style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23888' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}
      {...p}>
      {children}
    </select>
  );
}
export function Label({ className, ...p }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-1.5 block text-xs font-medium text-fg-muted", className)} {...p} />;
}
export function Field({ label, hint, error, htmlFor, children, className }: { label: string; hint?: React.ReactNode; error?: string; htmlFor?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? <p className="mt-1.5 text-xs text-negative" role="alert">{error}</p> : hint ? <p className="mt-1.5 text-xs text-fg-subtle">{hint}</p> : null}
    </div>
  );
}
