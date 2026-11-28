import "./globals.css";
import type { Metadata } from "next";
import { UiLocaleProvider } from "@/components/i18n/UiLocaleProvider";
import { BRAND_THEME_CSS } from "@/lib/brand";
import { getInitialUiLocale } from "@/lib/i18n/server";
import { cookies } from "next/headers";
import ProjectBoundary from "@/components/ProjectBoundary";
export const metadata: Metadata = {
  title: "Unmatt · Il tuo laboratorio di portafoglio",
  description: "Portafogli, analisi e progetti sul tuo computer.",
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = await getInitialUiLocale();
  const project = (await cookies()).get("unmatt_project")?.value || "personal";
  return (
    <html lang={locale}>
      <body data-theme="unmatt">
        <style dangerouslySetInnerHTML={{ __html: BRAND_THEME_CSS }} />
        <UiLocaleProvider initialLocale={locale} syncRemoteLocale={false}>
          <ProjectBoundary projectId={project}>{children}</ProjectBoundary>
        </UiLocaleProvider>
      </body>
    </html>
  );
}
