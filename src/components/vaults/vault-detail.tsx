"use client";
import { useState } from "react";
import { useTxText } from "@/components/shell/use-tx-text";
import { useUsd } from "@/lib/client/use-usd";
import { useLocale, useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { toast } from "sonner";
import { Check, Eye, Play, Plus, QrCode, ShieldCheck, X } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { Address, EmptyState, ErrorState, Notice, Skeleton, Stat } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { TokenIcon } from "@/components/market/token-icon";
import { ReceiveDialog } from "@/components/shell/receive-dialog";
import { WalletButton } from "@/components/shell/wallet-button";
import { useNetwork } from "@/components/providers/network-provider";
import { useApi } from "@/lib/client/use-fetch";
import { api, ClientApiError } from "@/lib/client/api";
import { TX_UNCONFIRMED } from "@/lib/client/tx-errors";
import { PublicKey } from "@solana/web3.js";
import { sendSerializedWithWallet, confirmOrThrow } from "@/lib/client/send-tx";
import { verifyShownAction, verifyVaultExecute, verifyVaultProposal, verifyVaultVote } from "@/lib/client/verify-vault-tx";
import { useLinkedWallet } from "@/components/shell/use-linked-wallet";
import { useAuth } from "@/components/providers/auth-provider";
import type { ProposalAction } from "@/lib/solana/squads";
import { parseAmount } from "@/lib/solana/token-builder";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { explorerUrl, NATIVE_MINT } from "@/lib/solana/constants";
import { formatNumber, fromBaseUnits, shortAddress, timeAgo } from "@/lib/utils";

type Holding = { mint: string; symbol: string | null; icon: string | null; uiAmount: number; decimals: number; valueUsd: number | null; likelyNft: boolean };
type Proposal = { index: string; status: string; approved: string[]; rejected: string[]; stale: boolean; note: { recipient: string; mint: string | null; amount: string; memo: string | null; category: string | null } | null; noteWrong?: boolean; action: ProposalAction | null };
type Res = {
  vault: { id: string; name: string; kind: string; custody: "SQUADS_V4" | "WATCH_ONLY"; network: "devnet" | "mainnet"; address: string; multisig: string | null; verifiedAt: string | null };
  myWallets: string[];
  onchain: { threshold: number; timeLock: number; transactionIndex: string; members: { key: string; mask: number }[] } | null;
  holdings: { sol: number; solValueUsd: number | null; totalValueUsd: number | null; holdings: Holding[]; pricing: string } | null;
  proposals: Proposal[];
  readAt: string;
};

export function VaultDetail({ id }: { id: string }) {
  const t = useTranslations("vaults");
  const txText = useTxText();
  const tc = useTranslations("common");
  const tw = useTranslations("wallet.receive");
  const locale = useLocale();
  const usd = useUsd();
  const { network, setNetwork } = useNetwork();
  const { connection } = useConnection();
  const wallet = useWallet();
  const { ensureLinked } = useLinkedWallet();
  const { user } = useAuth();
  const { data, error, refresh } = useApi<Res>(`/api/vaults/${id}`, { refreshMs: 30_000 });
  const [proposing, setProposing] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  if (error) return <ErrorState error={error} message={error.message} onRetry={refresh} />;
  if (!data) return <div className="space-y-4"><Skeleton className="h-24" /><Skeleton className="h-80" /></div>;
  const { vault, onchain, holdings, proposals } = data;
  const signer = wallet.publicKey?.toBase58();
  // Without a wallet connected here, the account's own wallet that is a member still marks "you" and your votes.
  const me = signer ?? user?.wallets.find((w) => onchain?.members.some((m) => m.key === w.address))?.address;
  const meMember = onchain?.members.find((m) => m.key === signer);
  const wrongNet = network !== vault.network;
  const pending = proposals.filter((p) => ["Active", "Approved"].includes(p.status) && !p.stale).length;

  async function act(action: "approve" | "reject" | "execute", { index, action: shown }: Proposal) {
    if (!signer || !vault.multisig) return;
    setBusy(`${action}:${index}`);
    try {
      await ensureLinked();
      const r = await api<{ transaction: string; lastValidBlockHeight: number }>("/api/vaults/build", { method: "POST", json: { action, network: vault.network, multisig: vault.multisig, member: signer, index } });
      // Checked in this browser: exactly this vote (or execution) on this proposal, nothing else.
      const target = { multisig: new PublicKey(vault.multisig), member: new PublicKey(signer), transactionIndex: BigInt(index) };
      if (action !== "reject") await verifyShownAction(connection, { ...target, shown });
      if (action === "execute") verifyVaultExecute(r.transaction, target);
      else verifyVaultVote(r.transaction, { ...target, decision: action });
      const sig = await sendSerializedWithWallet(connection, wallet, r.transaction);
      await confirmOrThrow(connection, sig, r.lastValidBlockHeight);
      toast.success(t(`done.${action}`));
    } catch (e) { const m = (e as Error).message; toast.error(m.startsWith("TX_REJECTED: ") ? t("txRejected", { reason: m.slice(13) }) : m === "INSUFFICIENT_FUNDS" ? t("insufficient") : txText(m)); } finally {
      setBusy(null);
      void refresh(); // also after an error: the vote may have arrived, or somebody else decided meanwhile
    }
  }

  return (
    <>
      <PageHeader eyebrow={t("title")} title={vault.name} actions={vault.custody === "SQUADS_V4" && onchain ? <Button variant="metal" disabled={!meMember || wrongNet} onClick={() => setProposing(true)}><Plus /> {t("newProposal")}</Button> : undefined} />
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Badge tone={vault.network === "mainnet" ? "warning" : "neutral"}>{vault.network === "mainnet" ? tc("mainnet") : tc("devnet")}</Badge>
        {vault.custody === "SQUADS_V4" ? <Badge tone="positive"><ShieldCheck className="size-3" /> {t("squadsVerified")}</Badge> : <Badge><Eye className="size-3" /> {t("watchOnly")}</Badge>}
        <Badge>{t(`kinds.${vault.kind}`)}</Badge>
        <span className="text-xs text-fg-muted">{t("vaultAddress")}</span><Address value={vault.address} href={explorerUrl("address", vault.address, vault.network)} />
        {/* Not for a watched address: nobody here can say who holds its key. Not for a vault that is not on the network. */}
        {vault.custody === "SQUADS_V4" && onchain && <Button size="sm" variant="secondary" onClick={() => setReceiving(true)} data-testid="vault-receive"><QrCode /> {tw("title")}</Button>}
      </div>
      <ReceiveDialog vault address={vault.address} network={vault.network} open={receiving} onOpenChange={setReceiving} />

      {vault.custody === "WATCH_ONLY" && <Notice tone="warning" className="mb-6">{t("watchNote")}</Notice>}
      {vault.custody === "SQUADS_V4" && !onchain && <Notice tone="negative" className="mb-6">{t("notFoundOnchain")}</Notice>}
      {wrongNet && <Notice tone="warning" className="mb-6">{t("wrongNetwork", { network: vault.network })} <Button size="sm" variant="secondary" className="ms-2" onClick={() => setNetwork(vault.network)}>{t("switch")}</Button></Notice>}
      {vault.custody === "SQUADS_V4" && onchain && !signer && <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border p-4 text-sm"><span className="text-fg-muted">{t("connectMember")}</span><WalletButton variant="secondary" /></div>}
      {signer && onchain && !meMember && <Notice tone="neutral" className="mb-6">{t("notMember")}</Notice>}

      <Card className="mb-6 grid gap-6 p-5 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("balance")} value={holdings?.totalValueUsd != null ? usd(holdings.totalValueUsd) : holdings ? `${formatNumber(holdings.sol, locale, { maxFrac: 4 })} SOL` : "—"} sub={holdings?.totalValueUsd != null ? `${formatNumber(holdings.sol, locale, { maxFrac: 4 })} SOL` : undefined} />
        <Stat label={t("threshold")} value={onchain ? t("thresholdOf", { m: onchain.threshold, n: onchain.members.length }) : "—"} />
        <Stat label={t("pending")} value={vault.custody === "SQUADS_V4" ? pending : "—"} />
        <Stat label={t("readFromChain")} value={timeAgo(data.readAt, locale)} />
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        {vault.custody === "SQUADS_V4" ? (
          <Card>
            <CardHeader><CardTitle>{t("proposals")}</CardTitle></CardHeader>
            {!proposals.length ? <CardContent><EmptyState title={t("noProposals")} description={t("noProposalsDesc")} /></CardContent> : (
              <div className="divide-y divide-border">
                {proposals.map((p) => {
                  const voted = !!me && (p.approved.includes(me) || p.rejected.includes(me));
                  const canVote = !!meMember && (meMember.mask & 2) && p.status === "Active" && !p.stale && !voted && !wrongNet;
                  // What is not readable must not be approved or carried out from here; a rule change is carried out in Squads itself.
                  const canYes = canVote && !!p.action;
                  const canExec = !!meMember && (meMember.mask & 4) && p.status === "Approved" && !wrongNet && !!p.action && p.action.kind !== "config";
                  // The transfer comes from the chain. Only a finished proposal whose account was closed falls back on its note.
                  const done = ["Executed", "Rejected", "Cancelled"].includes(p.status);
                  const x: ProposalAction | null = p.action ?? (done && p.note ? (p.note.mint ? { kind: "spl", to: p.note.recipient, toTokenAccount: false, mint: p.note.mint, amount: p.note.amount, decimals: -1 } : { kind: "sol", to: p.note.recipient, amount: p.note.amount }) : null);
                  const held = x?.kind === "spl" ? holdings?.holdings.find((h) => h.mint === x.mint) : undefined;
                  const dec = x?.kind === "spl" ? (x.decimals >= 0 ? x.decimals : held?.decimals) : 9;
                  const amount = x && "amount" in x ? (x.kind === "sol" ? `${fromBaseUnits(x.amount, 9)} SOL` : dec == null ? `${x.amount} ${t("baseUnits")}` : `${fromBaseUnits(x.amount, dec)} ${held?.symbol ?? shortAddress(x.mint, 4, 4)}`) : null;
                  return (
                    <div key={p.index} className="flex flex-wrap items-center gap-3 px-5 py-4 text-sm">
                      <span className="font-mono text-xs text-fg-subtle">#{p.index}</span>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{amount && x && "to" in x ? t("transferTo", { amount, to: shortAddress(x.to, 4, 4) }) : p.action?.kind === "config" ? t("configProposal") : p.action?.kind === "other" ? t("otherProposal") : t("unreadableProposal")}</p>
                        {x && "to" in x && <Address value={x.to} head={8} tail={8} href={explorerUrl("address", x.to, vault.network)} />}
                        {p.noteWrong && <p className="text-xs text-negative" data-testid="note-wrong">{t("noteWrong")}</p>}
                        {p.action?.kind === "other" && !done && <p className="text-xs text-warning">{t("otherWarn")}</p>}
                        <p className="text-xs text-fg-muted">{[p.note?.category, p.note?.memo].filter(Boolean).join(" · ")}{(p.note?.category || p.note?.memo) && " · "}{t("votes", { yes: p.approved.length, no: p.rejected.length, m: onchain!.threshold })}</p>
                      </div>
                      <Badge tone={p.status === "Executed" ? "positive" : p.status === "Approved" ? "signal" : p.status === "Rejected" || p.status === "Cancelled" ? "negative" : "neutral"}>{p.stale && p.status !== "Executed" ? t("status.Stale") : t(`status.${p.status}`)}</Badge>
                      {canVote && <><Button size="sm" variant="secondary" loading={busy === `approve:${p.index}`} disabled={!!busy || !canYes} onClick={() => act("approve", p)}><Check /> {t("approve")}</Button><Button size="sm" variant="ghost" loading={busy === `reject:${p.index}`} disabled={!!busy} onClick={() => act("reject", p)}><X /> {t("reject")}</Button></>}
                      {canExec && <Button size="sm" variant="metal" loading={busy === `execute:${p.index}`} disabled={!!busy} onClick={() => act("execute", p)}><Play /> {t("execute")}</Button>}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        ) : <Card><CardContent className="py-10"><EmptyState title={t("watchNoProposals")} /></CardContent></Card>}

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>{t("assets")}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {!holdings ? <p className="text-sm text-fg-muted">{tc("unavailable")}</p> : (
                <>
                  <div className="flex items-center gap-3 text-sm"><TokenIcon symbol="SOL" size={26} /><span className="flex-1">SOL</span><span className="tabular">{formatNumber(holdings.sol, locale, { maxFrac: 6 })}</span></div>
                  {holdings.holdings.slice(0, 12).map((h) => <div key={h.mint} className="flex items-center gap-3 text-sm"><TokenIcon src={h.icon} symbol={h.symbol ?? "?"} size={26} /><span className="flex-1 truncate">{h.symbol ?? shortAddress(h.mint, 4, 4)}</span><span className="tabular">{formatNumber(h.uiAmount, locale, { compact: true })}</span></div>)}
                </>
              )}
            </CardContent>
          </Card>
          {onchain && (
            <Card>
              <CardHeader><CardTitle>{t("members")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {onchain.members.map((m) => (
                  <div key={m.key} className="flex flex-wrap items-center gap-2 text-sm">
                    <Address value={m.key} head={6} tail={6} />
                    {m.key === me && <Badge tone="signal">{t("you")}</Badge>}
                    <span className="ms-auto flex gap-1 text-[11px] text-fg-subtle">{m.mask & 1 ? t("perm.propose") : ""} {m.mask & 2 ? t("perm.vote") : ""} {m.mask & 4 ? t("perm.execute") : ""}</span>
                  </div>
                ))}
                {onchain.timeLock > 0 && <p className="pt-2 text-xs text-fg-subtle">{t("timeLock", { s: onchain.timeLock })}</p>}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
      {proposing && onchain && vault.multisig && <ProposeDialog vault={vault as Res["vault"] & { multisig: string }} holdings={holdings} onClose={() => setProposing(false)} onDone={() => { setProposing(false); void refresh(); }} />}
    </>
  );
}

function ProposeDialog({ vault, holdings, onClose, onDone }: { vault: Res["vault"] & { multisig: string }; holdings: Res["holdings"]; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("vaults");
  const txText = useTxText();
  const tc = useTranslations("common");
  const { connection } = useConnection();
  const wallet = useWallet();
  const { ensureLinked } = useLinkedWallet();
  const [asset, setAsset] = useState(NATIVE_MINT);
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [memo, setMemo] = useState("");
  const [approve, setApprove] = useState(true);
  const [busy, setBusy] = useState(false);
  const tok = holdings?.holdings.find((h) => h.mint === asset);
  const decimals = asset === NATIVE_MINT ? 9 : tok?.decimals ?? 0;
  const base = parseAmount(amount || "0", decimals);
  const available = asset === NATIVE_MINT ? holdings?.sol ?? 0 : tok?.uiAmount ?? 0;
  const to = recipient.trim();
  // Known without asking the network; the server checks every other address (BUG-058).
  const notWallet = to === asset || to === vault.address || to === vault.multisig || !!holdings?.holdings.some((h) => h.mint === to);
  const valid = isValidSolanaAddress(to) && !notWallet && !!base && base > 0n && Number(amount) <= available;

  async function submit() {
    const me = wallet.publicKey?.toBase58();
    if (!me || !base) return;
    setBusy(true);
    try {
      const mint = asset === NATIVE_MINT ? undefined : asset;
      await ensureLinked();
      const r = await api<{ transaction: string; lastValidBlockHeight: number; transactionIndex: string }>("/api/vaults/build", { method: "POST", json: { action: "propose", network: vault.network, multisig: vault.multisig, member: me, recipient: recipient.trim(), amount: base.toString(), mint, approve, memo: memo || undefined } });
      // Rebuilt in this browser from the recipient, amount and token entered: the server's transaction must match exactly.
      await verifyVaultProposal(connection, r.transaction, { multisig: new PublicKey(vault.multisig!), member: new PublicKey(me), transactionIndex: BigInt(r.transactionIndex), recipient: new PublicKey(recipient.trim()), amount: base, mint, memo: memo || undefined });
      const sig = await sendSerializedWithWallet(connection, wallet, r.transaction);
      await confirmOrThrow(connection, sig, r.lastValidBlockHeight);
      // Without this note the proposal is listed as made elsewhere, so a lost request is tried again.
      const note = () => api(`/api/vaults/${vault.id}/proposals`, { method: "POST", json: { signature: sig, transactionIndex: r.transactionIndex, recipient: recipient.trim(), mint, amount: base.toString(), category: category || undefined, memo: memo || undefined } });
      for (let i = 0; i < 3; i++) { try { await note(); break; } catch { await new Promise((res) => setTimeout(res, 1500)); } }
      toast.success(t("proposalCreated"));
      onDone();
    } catch (e) {
      const m = (e as Error).message;
      if (m === TX_UNCONFIRMED) { toast.warning(txText(m), { duration: 12_000 }); onDone(); return; } // it may still arrive: a second try would be a second proposal
      const wrongTo = e instanceof ClientApiError && (e.details as { reason?: string } | undefined)?.reason === "recipient";
      toast.error(wrongTo ? t("recipientNotWallet") : m.startsWith("TX_REJECTED: ") ? t("txRejected", { reason: m.slice(13) }) : m === "INSUFFICIENT_FUNDS" ? t("insufficient") : txText(m));
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={t("newProposal")} description={t("proposalDesc")}>
        <div className="grid gap-4">
          <Field label={t("asset")} htmlFor="p-asset">
            <Select id="p-asset" value={asset} onChange={(e) => setAsset(e.target.value)}>
              <option value={NATIVE_MINT}>SOL ({formatNumber(holdings?.sol ?? 0, "en", { maxFrac: 6 })})</option>
              {holdings?.holdings.filter((h) => !h.likelyNft).map((h) => <option key={h.mint} value={h.mint}>{h.symbol ?? shortAddress(h.mint, 4, 4)} ({formatNumber(h.uiAmount, "en", { maxFrac: 6 })})</option>)}
            </Select>
          </Field>
          <Field label={t("recipient")} htmlFor="p-to" error={recipient && !isValidSolanaAddress(recipient.trim()) ? tc("invalidAddress") : notWallet ? t("recipientNotWallet") : undefined}><Input id="p-to" value={recipient} onChange={(e) => setRecipient(e.target.value)} className="font-mono text-xs" /></Field>
          <Field label={tc("amount")} htmlFor="p-amt" error={Number(amount) > available ? t("exceeds") : undefined}><Input id="p-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} className="tabular" /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`${t("category")} (${tc("optional")})`} htmlFor="p-cat"><Input id="p-cat" value={category} maxLength={32} onChange={(e) => setCategory(e.target.value)} placeholder={t("categoryPh")} /></Field>
            <Field label={`${t("memo")} (${tc("optional")})`} htmlFor="p-memo"><Input id="p-memo" value={memo} maxLength={100} onChange={(e) => setMemo(e.target.value)} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} /> {t("castApproval")}</label>
          <StillNeeded items={[[!isValidSolanaAddress(to) || notWallet, t("recipient")], [!base || base <= 0n, tc("amount")]]} />
          <p className="text-xs text-fg-subtle">{t("proposalNote")}</p>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={onClose}>{tc("cancel")}</Button>
          <Button variant="metal" loading={busy} disabled={!valid} onClick={submit}>{t("submitProposal")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
