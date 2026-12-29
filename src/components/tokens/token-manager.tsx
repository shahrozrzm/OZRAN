"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { toast } from "sonner";
import { ExternalLink, KeyRound, Layers, Lock, Plus, ScanSearch, ShieldCheck, Snowflake, FileLock2 } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { useTxText } from "@/components/shell/use-tx-text";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Address, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { TokenIcon } from "@/components/market/token-icon";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { useNetwork } from "@/components/providers/network-provider";
import { useApi } from "@/lib/client/use-fetch";
import { api, ClientApiError } from "@/lib/client/api";
import { noteTokenAction, type TokenAction } from "@/lib/client/token-actions";
import { TX_UNCONFIRMED } from "@/lib/client/tx-errors";
import { SigningNotes } from "@/components/shell/signing-notes";
import { sendWithWallet, waitForConfirmation } from "@/lib/client/send-tx";
import { buildMakeImmutableInstructions, buildMintMoreInstructions, buildRevokeAuthorityInstruction, parseAmount, U64_MAX } from "@/lib/solana/token-builder";
import { explorerUrl } from "@/lib/solana/constants";
import { fromBaseUnits, timeAgo } from "@/lib/utils";
import { withPriority } from "@/lib/solana/simulate";

type Meta = { description: string | null; image: string | null; website: string | null; twitter: string | null; telegram: string | null; discord: string | null; removedAt: string | null };
type TokenRes = {
  token: { id: string; mint: string; network: "devnet" | "mainnet"; program: "SPL_TOKEN" | "TOKEN_2022"; decimals: number; name: string; symbol: string; creatorWallet: string; createSignature: string; createdAt: string; metadata: Meta | null };
  history: { id: string; signature: string; kind: string; status: string; createdAt: string }[];
};
type State = { mintAuthority: string | null; freezeAuthority: string | null; supply: string; decimals: number; updateAuthority: string | null; isMutable: boolean; pointerAuthority?: string | null; hasUpdateAuthority?: boolean };
type Action = Exclude<TokenAction, "mint_more">;

export function TokenManager({ id }: { id: string }) {
  const t = useTranslations("tokens");
  const tc = useTranslations("common");
  const txText = useTxText();
  const locale = useLocale();
  const { network, setNetwork } = useNetwork();
  const { connection } = useConnection();
  const wallet = useWallet();
  const { address: me, canSign } = useMyWallet();
  const { data, error, refresh } = useApi<TokenRes>(`/api/tokens/${id}`);
  const st = useApi<{ state: State; readAt: string }>(`/api/tokens/${id}/state`);
  const [confirm, setConfirm] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  if (error) return <ErrorState error={error} message={error.message} onRetry={refresh} />;
  if (!data) return <div className="space-y-4"><Skeleton className="h-24" /><Skeleton className="h-72" /></div>;
  const { token, history } = data;
  const s = st.data?.state;
  const wrongNetwork = network !== token.network;

  async function run(action: Action) {
    if (!wallet.publicKey) return;
    setBusy(true);
    try {
      const mint = new PublicKey(token.mint);
      const ixs = action === "make_immutable"
        ? buildMakeImmutableInstructions(token.program, mint, wallet.publicKey, { update: token.program !== "TOKEN_2022" || !!s?.hasUpdateAuthority, pointer: s?.pointerAuthority === me })
        : [buildRevokeAuthorityInstruction(token.program, mint, wallet.publicKey, action === "revoke_mint" ? "mint" : "freeze")];
      if (!ixs.length) throw new Error(t("notHolder"));
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, withPriority(ixs, token.network));
      const seen = await waitForConfirmation(connection, signature, lastValidBlockHeight); // throws TX_FAILED / TX_EXPIRED; a timeout still lets the server verify
      const reason = await noteTokenAction(token.id, { action, signature });
      if (!reason) toast.success(t("actionDone")); else toast.warning(seen ? t("notRecorded", { reason }) : txText(TX_UNCONFIRMED), { duration: 12_000 });
      setConfirm(null);
      void st.refresh();
      void refresh();
    } catch (e) {
      const m = (e as Error).message;
      toast.error(m === "INSUFFICIENT_FUNDS" ? t("insufficient") : txText(m));
    } finally {
      setBusy(false);
    }
  }

  // Token-2022: locking needs every remaining authority (metadata update and metadata pointer) to be this wallet's,
  // and the pointer must already point at the mint. Otherwise the result would still be mutable and fail verification.
  const lockBlocked = token.program === "TOKEN_2022" && !!s && (
    (!!s.hasUpdateAuthority && s.updateAuthority !== me) ||
    (!!s.pointerAuthority && s.pointerAuthority !== me) ||
    (!s.hasUpdateAuthority && !s.pointerAuthority && s.isMutable)
  );
  const rows: { key: Action; icon: React.ReactNode; title: string; holder: string | null; revokedLabel: string }[] = [
    { key: "revoke_mint", icon: <KeyRound className="size-4" />, title: t("mintAuthority"), holder: s?.mintAuthority ?? null, revokedLabel: t("revokedFixed") },
    { key: "revoke_freeze", icon: <Snowflake className="size-4" />, title: t("freezeAuthority"), holder: s?.freezeAuthority ?? null, revokedLabel: t("revokedNoFreeze") },
    { key: "make_immutable", icon: <FileLock2 className="size-4" />, title: t("updateAuthority"), holder: s?.isMutable ? s.updateAuthority : null, revokedLabel: t("immutable") },
  ];

  return (
    <>
      <PageHeader
        eyebrow={t("manageEyebrow")}
        title={<span className="flex items-center gap-3"><TokenIcon src={token.metadata?.image} symbol={token.symbol} size={40} />{token.name} <span className="text-fg-muted">{token.symbol}</span></span>}
        actions={<div className="flex flex-wrap gap-2">
          <Button asChild variant="metal" size="sm"><Link href={`/app/trade?mint=${token.mint}&network=${token.network}`} data-testid="trade-token"><Layers /> {t("tradePool")}</Link></Button>
          <Button asChild variant="secondary" size="sm"><Link href={`/app/scanner/token?address=${token.mint}&network=${token.network}`}><ScanSearch /> {t("scan")}</Link></Button>
          <Button asChild variant="secondary" size="sm"><a href={explorerUrl("address", token.mint, token.network)} target="_blank" rel="noreferrer"><ExternalLink /> {tc("openExplorer")}</a></Button>
        </div>}
      />
      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm">
        <Badge tone={token.network === "mainnet" ? "warning" : "neutral"}>{token.network === "mainnet" ? tc("mainnet") : tc("devnet")}</Badge>
        <Badge>{token.program === "TOKEN_2022" ? "Token-2022" : "SPL Token"}</Badge>
        <Address value={token.mint} head={8} tail={8} />
      </div>

      {wrongNetwork && <Notice tone="warning" className="mb-6">{t("wrongNetwork", { network: token.network })} <Button size="sm" variant="secondary" className="ms-2" onClick={() => setNetwork(token.network)}>{t("switchTo", { network: token.network })}</Button></Notice>}

      {token.metadata?.removedAt && <Notice tone="warning" title={t("removedTitle")} className="mb-6"><span data-testid="token-removed-note">{t.rich("removedBody", { a: (c) => <Link href="/app/support" className="underline">{c}</Link> })}</span></Notice>}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader><CardTitle>{t("authorities")}</CardTitle>{st.data && <span className="text-xs text-fg-subtle">{t("readOnChain", { time: timeAgo(st.data.readAt, locale) })}</span>}</CardHeader>
          <CardContent className="space-y-3">
            {st.error ? <ErrorState message={st.error.message} onRetry={st.refresh} /> : !s ? <Skeleton className="h-48" /> : rows.map((r) => {
              const canAct = !!r.holder && r.holder === me && !wrongNetwork && !(r.key === "make_immutable" && lockBlocked);
              return (
                <div key={r.key} className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-4">
                  <span className="grid size-9 place-items-center rounded-lg bg-surface-2 text-fg-muted">{r.icon}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{r.title}</p>
                    {r.holder ? <p className="flex items-center gap-1 text-xs text-fg-muted">{t("heldBy")} <Address value={r.holder} className="text-xs" />{r.holder === me && <Badge tone="signal" className="ms-1">{t("you")}</Badge>}</p>
                      : <p className="flex items-center gap-1 text-xs text-positive"><ShieldCheck className="size-3.5" /> {r.revokedLabel}</p>}
                  </div>
                  {r.holder && (canSign ? <Button size="sm" variant="secondary" disabled={!canAct} title={!canAct ? t("notHolder") : undefined} onClick={() => setConfirm(r.key)}><Lock /> {r.key === "make_immutable" ? t("lock") : t("revoke")}</Button> : null)}
                </div>
              );
            })}
            {!canSign && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border p-4 text-sm"><span className="text-fg-muted">{t("connectToManage")}</span><WalletButton variant="secondary" /></div>}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>{t("supply")}</CardTitle></CardHeader>
            <CardContent>
              <p className="font-display text-2xl font-semibold tabular">{s ? formatBase(s.supply, s.decimals, locale) : "—"} <span className="text-base text-fg-muted">{token.symbol}</span></p>
              <p className="mt-1 text-xs text-fg-subtle">{t("decimals", { n: token.decimals })}</p>
              {s && (s.mintAuthority === null
                ? <p className="mt-3 flex items-center gap-1 text-xs text-positive"><ShieldCheck className="size-3.5" /> {t("mintMore.fixed")}</p>
                : s.mintAuthority === me && !wrongNetwork
                  ? <MintMore token={token} supply={BigInt(s.supply)} onDone={() => { void st.refresh(); void refresh(); }} />
                  : <p className="mt-3 text-xs text-fg-subtle">{t("mintMore.authorityOnly")}</p>)}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>{t("metadata")}</CardTitle>{!token.metadata?.removedAt && s?.isMutable && s.updateAuthority === me && (token.program !== "TOKEN_2022" || s.hasUpdateAuthority) && <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>{tc("edit")}</Button>}</CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p className="text-fg-muted">{token.metadata?.description || "—"}</p>
              {(["website", "twitter", "telegram", "discord"] as const).map((k) => token.metadata?.[k] && <a key={k} href={token.metadata[k]!} target="_blank" rel="noreferrer nofollow" className="block truncate text-accent hover:underline">{token.metadata[k]}</a>)}
              {s && !s.isMutable && <p className="text-xs text-fg-subtle">{t("metadataLocked")}</p>}
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle>{t("history")}</CardTitle></CardHeader>
        <div className="divide-y divide-border">
          {!history.length && <p className="px-5 pb-5 text-sm text-fg-muted">{t("noHistory")}</p>}
          {history.map((h) => (
            <div key={h.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <span className="flex-1">{t.has(`kinds.${h.kind}`) ? t(`kinds.${h.kind}`) : h.kind.replace(/_/g, " ")}</span>
              <Badge tone={h.status === "CONFIRMED" ? "positive" : h.status === "FAILED" ? "negative" : "neutral"}>{t(`txStatus.${h.status}`)}</Badge>
              <a href={explorerUrl("tx", h.signature, token.network)} target="_blank" rel="noreferrer" className="font-mono text-xs text-fg-muted hover:text-accent">{h.signature.slice(0, 10)}…</a>
              <span className="text-xs text-fg-subtle">{timeAgo(h.createdAt, locale)}</span>
            </div>
          ))}
        </div>
      </Card>

      <Dialog open={!!confirm} onOpenChange={(o) => !o && !busy && setConfirm(null)}>
        {confirm && (
          <DialogContent title={t(`confirm.${confirm}.title`)} description={t(`confirm.${confirm}.desc`)}>
            <Notice tone="warning">{t("permanent")}</Notice>
            <SigningNotes network={token.network} className="mt-3" />
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => setConfirm(null)}>{tc("cancel")}</Button>
              <Button variant="danger" loading={busy} onClick={() => run(confirm)}>{t(`confirm.${confirm}.cta`)}</Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
      {editing && token.metadata && <MetadataEditor id={token.id} initial={token.metadata} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void refresh(); }} />}
    </>
  );
}

/**
 * Mint additional supply into the creator's own account. Shown only while the connected wallet holds the mint
 * authority on-chain; the server records it only after reading the exact mint from the confirmed transaction.
 */
function MintMore({ token, supply, onDone }: { token: TokenRes["token"]; supply: bigint; onDone: () => void }) {
  const t = useTranslations("tokens");
  const tc = useTranslations("common");
  const txText = useTxText();
  const locale = useLocale();
  const { connection } = useConnection();
  const wallet = useWallet();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const base = amount ? parseAmount(amount, token.decimals) : null;
  const tooBig = base != null && supply + base > U64_MAX;
  const valid = base != null && base > 0n && !tooBig;

  async function mint() {
    if (!wallet.publicKey || !valid) return;
    setBusy(true);
    try {
      const ixs = buildMintMoreInstructions(token.program, new PublicKey(token.mint), wallet.publicKey, base!, token.decimals, supply);
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, withPriority(ixs, token.network));
      const seen = await waitForConfirmation(connection, signature, lastValidBlockHeight); // throws TX_FAILED / TX_EXPIRED; a timeout still lets the server verify
      const reason = await noteTokenAction(token.id, { action: "mint_more", signature, amount: base!.toString() });
      if (!reason) toast.success(t("mintMore.done")); else toast.warning(seen ? t("notRecorded", { reason }) : txText(TX_UNCONFIRMED), { duration: 12_000 });
      setOpen(false); setAmount(""); onDone();
    } catch (e) {
      const m = (e as Error).message;
      toast.error(m === "INSUFFICIENT_FUNDS" ? t("insufficient") : txText(m));
    } finally { setBusy(false); }
  }

  return (
    <>
      <Button className="mt-4" size="sm" variant="secondary" onClick={() => setOpen(true)} data-testid="mint-more"><Plus /> {t("mintMore.cta")}</Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent title={t("mintMore.title")} description={t("mintMore.desc", { symbol: token.symbol })}>
          <Field label={t("mintMore.amount")} error={tooBig ? t("mintMore.tooBig") : undefined}>
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" data-testid="mint-more-amount" />
          </Field>
          {valid && <p className="mt-3 text-sm text-fg-muted">{t("mintMore.newSupply", { supply: formatBase((supply + base!).toString(), token.decimals, locale), symbol: token.symbol })}</p>}
          <Notice tone="warning" className="mt-4">{t("mintMore.warning")}</Notice>
          <StillNeeded className="mt-3" items={[[!base, t("mintMore.amount")]]} />
          <SigningNotes network={token.network} className="mt-3" />
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button loading={busy} disabled={!valid} onClick={mint} data-testid="mint-more-confirm">{t("mintMore.confirm")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function MetadataEditor({ id, initial, onClose, onSaved }: { id: string; initial: Meta; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations("tokens");
  const tc = useTranslations("common");
  const tcr = useTranslations("creator");
  const [m, setM] = useState({ description: initial.description ?? "", image: initial.image ?? "", website: initial.website ?? "", twitter: initial.twitter ?? "", telegram: initial.telegram ?? "", discord: initial.discord ?? "" });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  async function save() {
    setBusy(true);
    setErrors({});
    try { await api(`/api/tokens/${id}/metadata`, { method: "PATCH", json: m }); toast.success(tc("saved")); onSaved(); } catch (e) {
      if (e instanceof ClientApiError && Array.isArray(e.details)) setErrors(Object.fromEntries((e.details as { path: string; message: string }[]).map((d) => [d.path.split(".")[0], d.message])));
      toast.error((e as Error).message);
    } finally { setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={t("editMetadata")} description={t("editMetadataDesc")}>
        <div className="grid gap-4">
          <Field label={tcr("descriptionLabel")} htmlFor="md-desc" error={errors.description}><Textarea id="md-desc" rows={3} maxLength={1000} value={m.description} onChange={(e) => setM({ ...m, description: e.target.value })} /></Field>
          {(["image", "website", "twitter", "telegram", "discord"] as const).map((k) => (
            <Field key={k} label={k === "image" ? tcr("imageUrl").replace(/^…/, "") : tcr(k)} htmlFor={`md-${k}`} error={errors[k]}><Input id={`md-${k}`} value={m[k]} onChange={(e) => setM({ ...m, [k]: e.target.value })} placeholder="https://…" /></Field>
          ))}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={onClose}>{tc("cancel")}</Button>
          <Button loading={busy} onClick={save}>{tc("save")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Exact, locale-grouped display of a base-unit amount (no float rounding). */
function formatBase(amount: string, decimals: number, locale: string) {
  const [int, frac] = fromBaseUnits(amount, decimals).split(".");
  const sep = new Intl.NumberFormat(locale).formatToParts(1.1).find((p) => p.type === "decimal")?.value ?? ".";
  return BigInt(int).toLocaleString(locale) + (frac ? sep + frac : "");
}
