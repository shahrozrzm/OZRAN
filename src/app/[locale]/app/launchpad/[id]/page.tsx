import { setRequestLocale } from "next-intl/server";
import { ProjectDetail } from "@/components/launchpad/project-detail";

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return <ProjectDetail id={id} />;
}
