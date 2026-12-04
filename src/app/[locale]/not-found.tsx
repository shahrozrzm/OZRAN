import { getTranslations } from "next-intl/server";
import { Compass, Home, LineChart } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";

export default async function NotFound() {
  const t = await getTranslations("errors");
  return (
    <main className="grid min-h-[70dvh] place-items-center px-6 py-16 text-center">
      <div className="max-w-md">
        <p className="font-display text-6xl font-semibold text-metal">404</p>
        <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight">{t("notFoundTitle")}</h1>
        <p className="mt-2 text-sm text-fg-muted">{t("notFoundBody")}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button asChild><Link href="/"><Home /> {t("home")}</Link></Button>
          <Button variant="secondary" asChild><Link href="/app/market"><LineChart /> {t("markets")}</Link></Button>
          <Button variant="ghost" asChild><Link href="/docs"><Compass /> {t("docs")}</Link></Button>
        </div>
      </div>
    </main>
  );
}
