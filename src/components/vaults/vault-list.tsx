"use client";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Keypair, PublicKey } from "@solana/web3.js";
import { toast } from "sonner";
import { Eye, Landmark, Plus, ShieldCheck, Trash2, Users } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { useTxText } from "@/components/shell/use-tx-text";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { WalletButton } from "@/components/shell/wallet-button";
import { useLinkedWallet } from "@/components/shell/use-linked-wallet";
import { useNetwork } from "@/components/providers/network-provider";
import { MainnetClosed } from "@/components/shell/mainnet-closed";
import { isServiceOpen } from "@/lib/mainnet-services";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { deviceStore } from "@/lib/client/device-store";
import { addPendingVault, removePendingVault, resumePendingVaults, type PendingVault } from "@/lib/client/pending-vaults";
import { sendSerializedWithWallet, waitForConfirmation } from "@/lib/client/send-tx";
import { verifyVaultCreate } from "@/lib/client/verify-vault-tx";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { shortAddress, timeAgo } from "@/lib/utils";
import { GlowCard } from "@/components/ui/live";
import { StillNeeded } from "@/components/ui/still-needed";

const registerVault = (p: Omit<PendingVault, "at">) => api<{ vault: { id: string } }>("/api/vaults", { method: "POST", json: { network: p.network, name: p.name, kind: p.kind, custody: "SQUADS_V4", multisig: p.multisig } });

type Vault = { id: string; name: string; kind: string; custody: "SQUADS_V4" | "WATCH_ONLY"; network: "devnet" | "mainnet"; address: string; multisig: string | null; threshold: number | null; members: { address: string }[]; verifiedAt: string | null; createdAt: string };
const KINDS = ["PERSONAL", "PROJECT", "COMMUNITY"] as const;

export function VaultList() {
  const t = useTranslations("vaults");
  const locale = useLocale();
  const { data, error, loading, refresh } = useApi<{ vaults: Vault[] }>("/api/vaults");
  const [open, setOpen] = useState(useSearchParams().get("new") === "1"); // "New vault" on the overview
  // Vaults made here whose page was closed before they reached the list. Looked at once per visit.
  const resumed = useRef(false);
  useEffect(() => {
    if (!data || resumed.current) return;
    resumed.current = true;
    void resumePendingVaults(deviceStore, data.vaults.map((v) => v.multisig), registerVault).then((n) => { if (n) { toast.success(t("created")); void refresh(); } });
  }, [data, refresh, t]);
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  return (
    <>
      {!!data?.vaults.length && <div className="mb-4 flex sm:justify-end"><Button variant="metal" onClick={() => setOpen(true)}><Plus /> {t("add")}</Button></div>}
      {loading && !data ? <Skeleton className="h-48" /> : !data?.vaults.length ? (
        <EmptyState icon={<Landmark className="size-5" />} title={t("empty")} description={t("emptyDesc")} action={<Button variant="metal" onClick={() => setOpen(true)}><Plus /> {t("add")}</Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.vaults.map((v) => (
            <Link key={v.id} href={`/app/vaults/${v.id}`} className="group">
              <GlowCard>
              <Card className="h-full p-5 transition-colors group-hover:border-border-strong">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="min-w-0"><p className="truncate font-display text-lg font-semibold">{v.name}</p><p className="font-mono text-xs text-fg-muted">{shortAddress(v.address, 6, 6)}</p></div>
                  <Badge tone={v.network === "mainnet" ? "warning" : "neutral"}>{v.network === "mainnet" ? "Mainnet" : "Devnet"}</Badge>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  {v.custody === "SQUADS_V4" ? <Badge tone="positive"><ShieldCheck className="size-3" /> {t("squads")}</Badge> : <Badge><Eye className="size-3" /> {t("watchOnly")}</Badge>}
                  <Badge>{t(`kinds.${v.kind}`)}</Badge>
                  {v.threshold != null && <Badge><Users className="size-3" /> {t("thresholdOf", { m: v.threshold, n: v.members.length })}</Badge>}
                </div>
                <p className="mt-4 text-xs text-fg-subtle">{t("added", { time: timeAgo(v.createdAt, locale) })}</p>
              </Card>
              </GlowCard>
            </Link>
          ))}
        </div>
      )}
      <AddVaultDialog open={open} onOpenChange={setOpen} onDone={refresh} />
    </>
  );
}

function AddVaultDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const t = useTranslations("vaults");
  const tc = useTranslations("common");
  const txText = useTxText();
  const router = useRouter();
  const { network } = useNetwork();
  const { connection } = useConnection();
  const wallet = useWallet();
  const [tab, setTab] = useState("create");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<(typeof KINDS)[number]>("PERSONAL");
  const [members, setMembers] = useState<string[]>([""]);
  const [chosenThreshold, setThreshold] = useState(1);
  const [addr, setAddr] = useState("");
  const [busy, setBusy] = useState(false);
  const { linked, ensureLinked } = useLinkedWallet();
  const me = wallet.publicKey?.toBase58();
  const allMembers = [...new Set([me, ...members.map((m) => m.trim())].filter((m): m is string => !!m))];
  // Never more than there are members: with one left the list has one entry, which cannot be "changed" to (BUG-116).
  const threshold = Math.min(chosenThreshold, Math.max(1, allMembers.length));
  const invalid = members.some((m) => m.trim() && !isValidSolanaAddress(m.trim()));

  const badAddr = addr.trim() && !isValidSolanaAddress(addr.trim()) ? tc("invalidAddress") : undefined;

  const finish = (id: string) => { onOpenChange(false); onDone(); router.push(`/app/vaults/${id}`); };
  const err = (e: unknown) => { const m = (e as Error).message; toast.error(m.startsWith("TX_REJECTED: ") ? t("txRejected", { reason: m.slice(13) }) : m === "INSUFFICIENT_FUNDS" ? t("insufficient") : /linked to your account/i.test(m) ? t("linkFirst") : txText(m)); };

  async function create() {
    if (!me) return;
    setBusy(true);
    try {
      await ensureLinked();
      const createKey = Keypair.generate();
      const r = await api<{ transaction: string; lastValidBlockHeight: number; multisig: string; creationFeeLamports: string }>("/api/vaults/build", { method: "POST", json: { action: "create", network, creator: me, createKey: createKey.publicKey.toBase58(), members: allMembers, threshold } });
      // Rebuilt in this browser from the members and threshold entered: the server's transaction must match exactly.
      await verifyVaultCreate(connection, r.transaction, { creator: new PublicKey(me), createKey: createKey.publicKey, members: allMembers.map((m) => new PublicKey(m)), threshold, network });
      const sig = await sendSerializedWithWallet(connection, wallet, r.transaction, [createKey]);
      // Timeout = still confirming (keep registering); on-chain failure or expiry = no multisig exists, so stop with the reason.
      const made = { multisig: r.multisig, network, name: name.trim(), kind };
      addPendingVault(deviceStore, made);
      const confirmed = await waitForConfirmation(connection, sig, r.lastValidBlockHeight, 120_000).catch((e) => { removePendingVault(deviceStore, r.multisig); throw e; });
      if (!confirmed) toast.info(t("stillConfirming"));
      // The multisig now exists on-chain: keep trying to register it so it is never lost from the list.
      let v: { vault: { id: string } } | null = null;
      for (let i = 0; i < 6 && !v; i++) {
        try { v = await registerVault(made); }
        catch (e) {
          // Already in the list: an earlier answer was lost on the way.
          if ((e as { status?: number }).status === 409) { removePendingVault(deviceStore, r.multisig); toast.success(t("created")); onOpenChange(false); onDone(); return; }
          // It exists: the form that would make (and pay for) another one gives way to the one that adds it (BUG-105).
          if (i === 5) { setAddr(r.multisig); setTab("import"); throw new Error(t("registerLater", { address: r.multisig })); }
          await new Promise((res) => setTimeout(res, 5000));
        }
      }
      if (!v) return;
      removePendingVault(deviceStore, r.multisig);
      toast.success(t("created"));
      finish(v.vault.id);
    } catch (e) { err(e); } finally { setBusy(false); }
  }
  async function register(custody: "SQUADS_V4" | "WATCH_ONLY") {
    setBusy(true);
    try {
      const v = await api<{ vault: { id: string } }>("/api/vaults", { method: "POST", json: { network, name, kind, custody, ...(custody === "SQUADS_V4" ? { multisig: addr.trim() } : { address: addr.trim() }) } });
      finish(v.vault.id);
    } catch (e) { err(e); } finally { setBusy(false); }
  }

  const common = (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t("name")} htmlFor="v-name"><Input id="v-name" value={name} maxLength={64} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label={t("kind")} htmlFor="v-kind"><Select id="v-kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>{KINDS.map((k) => <option key={k} value={k}>{t(`kinds.${k}`)}</option>)}</Select></Field>
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent title={t("add")} description={t("addDesc", { network })} className="max-w-xl">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="mb-5"><TabsTrigger value="create">{t("tabCreate")}</TabsTrigger><TabsTrigger value="import">{t("tabImport")}</TabsTrigger><TabsTrigger value="watch">{t("tabWatch")}</TabsTrigger></TabsList>
          {!isServiceOpen("vaults", network) ? <TabsContent value="create"><MainnetClosed /></TabsContent> : <TabsContent value="create" className="grid gap-4">
            {common}
            <div>
              <p className="mb-2 text-sm font-medium">{t("members")}</p>
              <div className="space-y-2">
                {me ? <div className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 font-mono text-xs">{shortAddress(me, 8, 8)} <Badge tone="signal" className="ms-auto">{t("you")}</Badge></div> : <WalletButton fullWidth variant="secondary" />}
                {members.map((m, i) => (
                  <div key={i} className="flex gap-2">
                    <Input value={m} onChange={(e) => setMembers(members.map((x, j) => (j === i ? e.target.value : x)))} placeholder={t("memberPh")} className="font-mono text-xs" aria-label={t("memberPh")} aria-invalid={!!m.trim() && !isValidSolanaAddress(m.trim())} />
                    <Button variant="ghost" size="icon" aria-label={tc("remove")} onClick={() => setMembers(members.filter((_, j) => j !== i))}><Trash2 /></Button>
                  </div>
                ))}
                {members.length < 9 && <Button variant="ghost" size="sm" onClick={() => setMembers([...members, ""])}><Plus /> {t("addMember")}</Button>}
              </div>
            </div>
            <Field label={t("threshold")} htmlFor="v-th" hint={t("thresholdHint", { m: threshold, n: allMembers.length })}>
              <Select id="v-th" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))}>{allMembers.map((_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</Select>
            </Field>
            {threshold === 1 && allMembers.length > 1 && <Notice tone="warning">{t("thresholdOneWarn")}</Notice>}
            <Notice tone="neutral">{t("createNote")}</Notice>
            {me && !linked && <Notice tone="signal">{t("linkNote")}</Notice>}
            <StillNeeded items={[[!name.trim(), t("name")], [invalid, t("memberPh")]]} />
            <Button variant="metal" loading={busy} disabled={!me || !name.trim() || invalid} onClick={create}>{t("createVault")}</Button>
          </TabsContent>}
          <TabsContent value="import" className="grid gap-4">
            {common}
            <Field label={t("multisigAddress")} htmlFor="v-ms" hint={t("importHint")} error={badAddr}><Input id="v-ms" dir="ltr" value={addr} onChange={(e) => setAddr(e.target.value)} className="font-mono text-xs" /></Field>
            <StillNeeded items={[[!name.trim(), t("name")], [!isValidSolanaAddress(addr.trim()), t("multisigAddress")]]} />
            <Button loading={busy} disabled={!name.trim() || !isValidSolanaAddress(addr.trim())} onClick={() => register("SQUADS_V4")}>{t("verifyImport")}</Button>
          </TabsContent>
          <TabsContent value="watch" className="grid gap-4">
            {common}
            <Field label={tc("address")} htmlFor="v-addr" error={badAddr}><Input id="v-addr" value={addr} onChange={(e) => setAddr(e.target.value)} className="font-mono text-xs" /></Field>
            <Notice tone="warning">{t("watchNote")}</Notice>
            <StillNeeded items={[[!name.trim(), t("name")], [!isValidSolanaAddress(addr.trim()), tc("address")]]} />
            <Button variant="secondary" loading={busy} disabled={!name.trim() || !isValidSolanaAddress(addr.trim())} onClick={() => register("WATCH_ONLY")}>{t("addWatch")}</Button>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
