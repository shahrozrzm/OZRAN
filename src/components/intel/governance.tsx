"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import bs58 from "bs58";
import { useWallet } from "@solana/wallet-adapter-react";
import { CheckCircle2, Plus, Vote } from "lucide-react";
import { StillNeeded } from "@/components/ui/still-needed";
import { useTxText } from "@/components/shell/use-tx-text";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Textarea } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Progress, Skeleton } from "@/components/ui/misc";
import { WalletButton } from "@/components/shell/wallet-button";
import { useAuth } from "@/components/providers/auth-provider";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { formatNumber, shortAddress } from "@/lib/utils";
import { AnimatedNumber } from "@/components/ui/live";

type Poll = { id: string; title: string; description: string; options: string[]; startsAt: string; endsAt: string; phase: "upcoming" | "open" | "closed"; tally: number[]; myVote: { option: number; wallet: string } | null };

/** Wallet-based, non-binding community polls: each linked wallet signs one vote (no transaction, no token weighting). */
export function Governance() {
  const t = useTranslations("governance");
  const txText = useTxText();
  const locale = useLocale();
  const { user } = useAuth();
  const { publicKey, signMessage } = useWallet();
  const { data, error, refresh } = useApi<{ items: Poll[] }>("/api/governance");
  const [busy, setBusy] = useState<string | null>(null);
  const linked = publicKey && user?.wallets.some((w) => w.address === publicKey.toBase58()) ? publicKey.toBase58() : null;
  const canCreate = !!user?.permissions.includes("admin.settings.manage");

  async function vote(p: Poll, option: number) {
    if (!linked) return;
    if (!signMessage) { toast.error(txText("WALLET_CANNOT_SIGN")); return; } // some wallets only sign transactions
    setBusy(`${p.id}:${option}`);
    try {
      const { message } = await api<{ message: string }>(`/api/governance/${p.id}/vote?option=${option}&wallet=${linked}`);
      const sig = await signMessage(new TextEncoder().encode(message));
      await api(`/api/governance/${p.id}/vote`, { method: "POST", json: { option, wallet: linked, signature: bs58.encode(sig) } });
      toast.success(t("voted"));
      refresh();
    } catch (e) { toast.error(txText(e)); } finally { setBusy(null); }
  }

  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  return (
    <div className="grid gap-4" data-testid="governance">
      <Notice tone="neutral" icon={<Vote className="size-4" />} title={t("howTitle")}>{t("how")}</Notice>
      {canCreate && <NewPoll onDone={refresh} />}
      {!data ? <Skeleton className="h-48" /> : !data.items.length ? <EmptyState icon={<Vote className="size-5" />} title={t("none")} /> : data.items.map((p) => {
        const total = p.tally.reduce((a, b) => a + b, 0);
        return (
          <Card key={p.id} data-testid="poll">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
              <CardTitle>{p.title}</CardTitle>
              <Badge tone={p.phase === "open" ? "accent" : "neutral"}>{t(`phase.${p.phase}`)}</Badge>
            </CardHeader>
            <CardContent className="grid gap-3">
              <p className="whitespace-pre-wrap text-sm text-fg-muted">{p.description}</p>
              <p className="text-xs text-fg-subtle">{t("window", { start: new Date(p.startsAt).toLocaleString(locale), end: new Date(p.endsAt).toLocaleString(locale) })} · {t("votes", { n: total })}</p>
              <ul className="grid gap-2">
                {p.options.map((o, i) => {
                  const pct = total ? (p.tally[i] / total) * 100 : 0;
                  return (
                    <li key={i} className="grid gap-1.5 rounded-xl border border-border p-3">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="min-w-0 flex-1">{o}{p.myVote?.option === i && <CheckCircle2 className="ms-1.5 inline size-4 text-positive" aria-label={t("yourVote")} />}</span>
                        <span className="tabular text-fg-muted"><AnimatedNumber value={pct} from={0} format={(v) => `${formatNumber(v, locale, { maxFrac: 1 })}%`} /> · {p.tally[i]}</span>
                        {p.phase === "open" && !p.myVote && user && linked && <Button size="sm" variant="secondary" loading={busy === `${p.id}:${i}`} disabled={!!busy} onClick={() => vote(p, i)} data-testid={`vote-${i}`}>{t("vote")}</Button>}
                      </div>
                      <Progress value={pct} grow tone={p.myVote?.option === i ? "positive" : "metal"} />
                    </li>
                  );
                })}
              </ul>
              {p.myVote && <p className="text-xs text-positive">{t("youVoted", { wallet: shortAddress(p.myVote.wallet, 4, 4) })}</p>}
              {p.phase === "open" && !p.myVote && (!user ? <p className="text-xs text-fg-muted">{t("signIn")}</p> : !linked && <div className="flex flex-wrap items-center gap-3 text-xs text-fg-muted">{t("connectLinked")} <WalletButton /></div>)}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function NewPoll({ onDone }: { onDone: () => void }) {
  const t = useTranslations("governance");
  const txText = useTxText();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: "", description: "", options: "", days: "7" });
  const [busy, setBusy] = useState(false);
  const daysOk = Number(f.days) >= 1 && Number(f.days) <= 60;
  async function create() {
    setBusy(true);
    try {
      const start = new Date();
      await api("/api/admin/governance", { method: "POST", json: { title: f.title, description: f.description, options: f.options.split("\n").map((s) => s.trim()).filter(Boolean), startsAt: start.toISOString(), endsAt: new Date(start.getTime() + Number(f.days) * 86_400_000).toISOString() } });
      toast.success(t("created")); setOpen(false); setF({ title: "", description: "", options: "", days: "7" }); onDone();
    } catch (e) { toast.error(txText(e)); } finally { setBusy(false); }
  }
  if (!open) return <div><Button variant="secondary" onClick={() => setOpen(true)} data-testid="poll-new"><Plus /> {t("newPoll")}</Button></div>;
  return (
    <Card><CardContent className="grid gap-3 pt-5">
      <Field label={t("pollTitle")} htmlFor="gp-title"><Input id="gp-title" value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} data-testid="poll-title" /></Field>
      <Field label={t("pollDescription")} htmlFor="gp-desc"><Textarea id="gp-desc" rows={3} value={f.description} maxLength={3000} onChange={(e) => setF({ ...f, description: e.target.value })} data-testid="poll-desc" /></Field>
      <Field label={t("pollOptions")} htmlFor="gp-opts" hint={t("pollOptionsHint")}><Textarea id="gp-opts" rows={4} value={f.options} onChange={(e) => setF({ ...f, options: e.target.value })} data-testid="poll-options" /></Field>
      <Field label={t("pollDays")} htmlFor="gp-days"><Input id="gp-days" inputMode="numeric" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value.replace(/\D/g, "").slice(0, 2) })} /></Field>
      <StillNeeded items={[[!daysOk, `${t("pollDays")}: 1–60`]]} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>{t("cancel")}</Button>
        <Button variant="metal" loading={busy} disabled={!daysOk} onClick={create} data-testid="poll-create">{t("create")}</Button>
      </div>
    </CardContent></Card>
  );
}
