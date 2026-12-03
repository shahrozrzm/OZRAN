import { getTranslations, setRequestLocale } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/misc";
import { getFee } from "@/lib/server/fees";
import { fromBaseUnits } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "site.fees" });
  return { title: t("title"), description: t("description") };
}

const ROWS = ["token_creation", "trading_bps", "launchpad_listing", "launchpad_raise_bps", "treasury_service_bps"] as const;

/** Reads the same fee configuration the transaction builders use, so this page cannot drift from what is charged. */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("site.fees");
  const creation = { devnet: await getFee("token_creation", "devnet"), mainnet: await getFee("token_creation", "mainnet") };
  const cell = (f: { lamports: bigint; configured: boolean }) => f.configured && f.lamports > 0n ? <span className="tabular">{fromBaseUnits(f.lamports, 9)} SOL</span> : <span className="text-fg-muted">{t("notCharged")}</span>;
  return (
    <div className="mx-auto max-w-4xl px-5 pb-16 pt-28">
      <h1 className="font-display text-4xl font-semibold tracking-tight">{t("title")}</h1>
      <p className="mt-3 text-lg text-fg-muted">{t("description")}</p>
      <div className="mt-10 overflow-x-auto rounded-2xl border border-border">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-border text-xs text-fg-subtle"><th className="px-5 py-3 text-start font-medium">{t("fee")}</th><th className="px-5 py-3 text-start font-medium">{t("devnet")}</th><th className="px-5 py-3 text-start font-medium">{t("mainnet")}</th></tr></thead>
          <tbody>
            {ROWS.map((k) => (
              <tr key={k} className="border-b border-border/60 align-top last:border-0">
                <td className="px-5 py-4"><p className="font-medium">{t(`names.${k}`)}</p><p className="mt-1 max-w-md text-xs leading-relaxed text-fg-muted">{t(`notes.${k}`)}</p></td>
                {k === "token_creation" ? <><td className="px-5 py-4">{cell(creation.devnet)}</td><td className="px-5 py-4">{cell(creation.mainnet)}</td></> : <td colSpan={2} className="px-5 py-4"><Badge>{t("notCharged")}</Badge></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Notice className="mt-6">{t("networkFees")}</Notice>
      <p className="mt-4 text-xs text-fg-subtle">{t("rentNote")}</p>
    </div>
  );
}
