import { cookies } from "next/headers";
import { UI_LOCALE_COOKIE, normalizeUiLocale, type UiLocale } from "./ui-copy";

export async function getInitialUiLocale(): Promise<UiLocale> {
  const cookieStore = await cookies();
  const cookieLocale = cookieStore.get(UI_LOCALE_COOKIE)?.value;
  if (cookieLocale) return normalizeUiLocale(cookieLocale);

  return "it";
}
