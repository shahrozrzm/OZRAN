import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/misc";
import { getFee } from "@/lib/server/fees";
import { fromBaseUnits } from "@/lib/utils";
import { db } from "@/lib/server/db";
import { explorerUrl } from "@/lib/solana/constants";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.fees" });
  return pageMetadata({ locale, path: "/fees", title: t("title"), shareTitle: t("title"), description: t("description") });
}

const ROWS = ["token_creation", "trading_bps", "launchpad_listing", "launchpad_raise_bps", "treasury_service_bps"] as const;

/** Reads the same fee configuration the transaction builders use, so this page cannot drift from what is charged. */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("site.fees");
  const creation = { devnet: await getFee("token_creation", "devnet"), mainnet: await getFee("token_creation", "mainnet") };
  const trading = await getFee("trading_bps", "mainnet");
  const lastChange = await db.platformFee.findFirst({ where: { OR: [{ key: { startsWith: "token_creation" } }, { key: { startsWith: "trading_bps" } }] }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }).catch(() => null);
  const cell = (f: { lamports: bigint; configured: boolean }) => f.configured && f.lamports > 0n ? <span className="tabular">{fromBaseUnits(f.lamports, 9)} SOL</span> : <span className="text-fg-muted">{t("notCharged")}</span>;
  return (
    <div className="mx-auto max-w-4xl px-5 pb-16 pt-28">
      <h1 className="font-display text-4xl font-semibold tracking-tight [overflow-wrap:anywhere] hyphens-auto">{t("title")}</h1>
      <p className="mt-3 text-lg text-fg-muted">{t("description")}</p>
      <div className="mt-10 overflow-x-auto rounded-2xl border border-border">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-border text-xs text-fg-subtle"><th className="px-5 py-3 text-start font-medium">{t("fee")}</th><th className="px-5 py-3 text-start font-medium">{t("devnet")}</th><th className="px-5 py-3 text-start font-medium">{t("mainnet")}</th></tr></thead>
          <tbody>
            {ROWS.map((k) => (
              <tr key={k} className="border-b border-border/60 align-top last:border-0">
                <td className="px-5 py-4"><p className="font-medium">{t(`names.${k}`)}</p><p className="mt-1 max-w-md text-xs leading-relaxed text-fg-muted">{t(`notes.${k}`)}</p></td>
                {k === "token_creation" ? <><td className="px-5 py-4">{cell(creation.devnet)}</td><td className="px-5 py-4">{cell(creation.mainnet)}</td></>
                  : k === "trading_bps" ? <><td className="px-5 py-4"><span className="text-fg-muted">{t("notCharged")}</span></td><td className="px-5 py-4">{trading.configured && trading.bps > 0 ? <span className="tabular" data-testid="fee-trading">{trading.bps / 100}%</span> : <span className="text-fg-muted">{t("notCharged")}</span>}</td></>
                  : <td colSpan={2} className="px-5 py-4"><Badge>{t("notCharged")}</Badge></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lastChange && <p className="mt-3 text-xs text-fg-subtle">{t("lastChanged", { date: lastChange.updatedAt.toISOString().slice(0, 10) })}</p>}
      {(["mainnet", "devnet"] as const).map((n) => creation[n].configured && creation[n].treasury ? (
        <div key={n} className="mt-4 rounded-2xl border border-border p-5 text-sm">
          <p className="font-medium">{t("recipientTitle", { network: n === "mainnet" ? t("mainnet") : t("devnet") })}</p>
          <a href={explorerUrl("address", creation[n].treasury!, n)} target="_blank" rel="noopener noreferrer" className="mt-2 block break-all font-mono text-xs text-accent" dir="ltr" data-testid={`treasury-${n}`}>{creation[n].treasury}</a>
          <p className="mt-2 text-xs leading-relaxed text-fg-muted">{t("recipientNote")}</p>
        </div>
      ) : null)}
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
