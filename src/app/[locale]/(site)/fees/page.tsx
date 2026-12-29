import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/misc";
import { feeFromRows, type FeeKey } from "@/lib/server/fees";
import { fromBaseUnits } from "@/lib/utils";
import { db } from "@/lib/server/db";
import { explorerUrl, rentExempt } from "@/lib/solana/constants";
import { creationCost, STANDARD_TOKEN_SIZES } from "@/lib/solana/creation-cost";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.fees" });
  return pageMetadata({ locale, path: "/fees", title: t("title"), shareTitle: t("title"), description: t("description") });
}

/** The fees an administrator can set; the other rows are services that are free. */
const LIVE = ["token_creation", "trading_bps", "curve_trade_bps"] as const satisfies readonly FeeKey[];
const FREE = ["launchpad_listing", "launchpad_raise_bps", "treasury_service_bps"] as const satisfies readonly FeeKey[];
const NETWORKS = ["devnet", "mainnet"] as const;
const COST = ["ozran", "metaplex", "rent", "network", "shown"] as const;

/** Reads the same fee configuration the transaction builders use, so this page cannot drift from what is charged. */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site.fees");
  const rows = await db.platformFee.findMany();
  const fee = (key: FeeKey, network: (typeof NETWORKS)[number]) => feeFromRows(rows, key, network);
  const charged = (key: FeeKey, network: (typeof NETWORKS)[number]) => {
    const f = fee(key, network);
    return !f.configured ? null : key === "token_creation" ? (f.lamports > 0n ? `${fromBaseUnits(f.lamports, 9)} SOL` : null) : f.bps > 0 ? `${f.bps / 100}%` : null;
  };
  const lastChange = rows.filter((r) => LIVE.some((k) => r.key === k || r.key.startsWith(`${k}:`))).reduce<Date | null>((d, r) => (!d || r.updatedAt > d ? r.updatedAt : d), null);
  // Every address a fee of today goes to, so anyone can check what OZRAN has received.
  const recipients = (["mainnet", "devnet"] as const).map((n) => ({ network: n, addresses: [...new Set(LIVE.filter((k) => charged(k, n)).map((k) => fee(k, n).treasury!))] })).filter((r) => r.addresses.length);
  // The most common case, a standard token, at the network's present rates.
  const cost = creationCost("SPL_TOKEN", STANDARD_TOKEN_SIZES.reduce((sum, size) => sum + rentExempt(size), 0n), 0n, "mainnet");
  const amounts: Partial<Record<(typeof COST)[number], string>> = { metaplex: fromBaseUnits(cost.metaplex, 9), rent: (Number(cost.rent) / 1e9).toFixed(4), network: fromBaseUnits(cost.network, 9) };
  return (
    <div className="mx-auto max-w-4xl px-5 pb-16 pt-28">
      <h1 className="font-display text-4xl font-semibold tracking-tight [overflow-wrap:anywhere] hyphens-auto">{t("title")}</h1>
      <p className="mt-3 text-lg text-fg-muted">{t("description")}</p>
      <div className="mt-10 overflow-x-auto rounded-2xl border border-border">
        <table className="w-full text-sm max-sm:block">
          <thead className="max-sm:hidden"><tr className="border-b border-border text-xs text-fg-subtle"><th className="px-5 py-3 text-start font-medium">{t("fee")}</th><th className="px-5 py-3 text-start font-medium">{t("devnet")}</th><th className="px-5 py-3 text-start font-medium">{t("mainnet")}</th></tr></thead>
          <tbody className="max-sm:block">
            {[...LIVE, ...FREE].map((k) => (
              <tr key={k} className="border-b border-border/60 align-top last:border-0 max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-4 max-sm:gap-y-3 max-sm:p-4">
                <td className="px-5 py-4 max-sm:col-span-2 max-sm:p-0"><p className="font-medium">{t(`names.${k}`)}</p><p className="mt-1 max-w-md text-xs leading-relaxed text-fg-muted">{t(`notes.${k}`)}</p></td>
                {(LIVE as readonly string[]).includes(k)
                  ? NETWORKS.map((n) => <td key={n} className="px-5 py-4 max-sm:p-0"><span className="mb-0.5 block text-xs text-fg-subtle sm:hidden">{t(n)}</span><span data-testid={`fee-${k}-${n}`}>{charged(k, n) ? <span className="tabular" dir="ltr">{charged(k, n)}</span> : <span className="text-fg-muted">{t("notCharged")}</span>}</span></td>)
                  : <td colSpan={2} className="px-5 py-4 max-sm:col-span-2 max-sm:p-0"><Badge>{t("notCharged")}</Badge></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lastChange && <p className="mt-3 text-xs text-fg-subtle">{t("lastChanged", { date: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(lastChange) })}</p>}
      {recipients.map(({ network, addresses }) => (
        <div key={network} className="mt-4 rounded-2xl border border-border p-5 text-sm">
          <p className="font-medium">{t("recipientTitle", { network: t(network) })}</p>
          {addresses.map((a) => <a key={a} href={explorerUrl("address", a, network)} target="_blank" rel="noopener noreferrer" className="mt-2 block break-all font-mono text-xs text-accent" dir="ltr" data-testid={`treasury-${network}`}>{a}</a>)}
          <p className="mt-2 text-xs leading-relaxed text-fg-muted">{t("recipientNote")}</p>
        </div>
      ))}
      <section className="mt-8" data-testid="token-cost">
        <h2 className="font-display text-xl font-semibold">{t("tokenCost.title")}</h2>
        <ul className="mt-3 grid list-disc gap-2 ps-5 text-sm leading-relaxed text-fg-muted">
          {COST.map((k) => <li key={k}>{t(`tokenCost.${k}`, { amount: amounts[k] ?? "" })}</li>)}
        </ul>
      </section>
      <section className="mt-8">
        <h2 className="font-display text-xl font-semibold">{t("howTitle")}</h2>
        <ul className="mt-3 grid list-disc gap-2 ps-5 text-sm leading-relaxed text-fg-muted">
          {(["shown", "consent", "atomic", "verified", "receipt", "noRetro"] as const).map((k) => <li key={k}>{t(`how.${k}`)}</li>)}
        </ul>
      </section>
      <Notice className="mt-6">{t("networkFees")}</Notice>
      <p className="mt-4 text-xs text-fg-subtle">{t("rentNote")}</p>
    </div>
  );
}
