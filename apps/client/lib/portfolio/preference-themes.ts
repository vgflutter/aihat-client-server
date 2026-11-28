import type { UiLocale } from "@/lib/i18n/ui-copy";

export const PORTFOLIO_PREFERENCE_THEMES = [
  {
    id: "artificial_intelligence",
    labels: { it: "Intelligenza artificiale", en: "Artificial intelligence" },
  },
  {
    id: "automation_robotics",
    labels: { it: "Automazione e robotica", en: "Automation and robotics" },
  },
  { id: "clean_energy", labels: { it: "Energia pulita", en: "Clean energy" } },
  { id: "crypto_assets", labels: { it: "Criptoasset", en: "Crypto assets" } },
  { id: "cybersecurity", labels: { it: "Cybersecurity", en: "Cybersecurity" } },
  {
    id: "defense_aerospace",
    labels: { it: "Difesa e aerospazio", en: "Defence and aerospace" },
  },
  { id: "dividend_income", labels: { it: "Dividendi", en: "Dividend income" } },
  { id: "energy", labels: { it: "Energia", en: "Energy" } },
  { id: "financials", labels: { it: "Finanza", en: "Financials" } },
  { id: "gaming", labels: { it: "Gaming", en: "Gaming" } },
  { id: "gold", labels: { it: "Oro", en: "Gold" } },
  { id: "healthcare", labels: { it: "Healthcare", en: "Healthcare" } },
  { id: "infrastructure", labels: { it: "Infrastrutture", en: "Infrastructure" } },
  { id: "luxury", labels: { it: "Lusso", en: "Luxury" } },
  {
    id: "nuclear_uranium",
    labels: { it: "Nucleare e uranio", en: "Nuclear and uranium" },
  },
  { id: "private_equity", labels: { it: "Private equity", en: "Private equity" } },
  { id: "real_estate", labels: { it: "Immobiliare", en: "Real estate" } },
  { id: "semiconductors", labels: { it: "Semiconduttori", en: "Semiconductors" } },
  { id: "space_economy", labels: { it: "Economia spaziale", en: "Space economy" } },
  { id: "technology", labels: { it: "Tecnologia", en: "Technology" } },
  { id: "water", labels: { it: "Acqua", en: "Water" } },
] as const;

export type PortfolioPreferenceThemeId =
  (typeof PORTFOLIO_PREFERENCE_THEMES)[number]["id"];

const PORTFOLIO_PREFERENCE_THEME_ID_SET = new Set<string>(
  PORTFOLIO_PREFERENCE_THEMES.map((theme) => theme.id),
);

export function normalizePortfolioPreferenceThemeIds(
  value: unknown,
): PortfolioPreferenceThemeId[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<PortfolioPreferenceThemeId>();
  return value
    .flatMap((item) => {
      if (typeof item !== "string") return [];
      const themeId = item.trim().toLowerCase();
      return PORTFOLIO_PREFERENCE_THEME_ID_SET.has(themeId)
        ? [themeId as PortfolioPreferenceThemeId]
        : [];
    })
    .filter((themeId) => {
      if (seen.has(themeId)) return false;
      seen.add(themeId);
      return true;
    })
    .slice(0, 3);
}

export function getPortfolioPreferenceThemeOptions(locale: UiLocale) {
  return PORTFOLIO_PREFERENCE_THEMES.map((theme) => ({
    value: theme.id,
    label: theme.labels[locale],
  })).sort((left, right) => left.label.localeCompare(right.label, locale));
}

export function getPortfolioPreferenceThemeLabel(
  themeId: string,
  locale: UiLocale,
) {
  const theme = PORTFOLIO_PREFERENCE_THEMES.find((item) => item.id === themeId);
  return theme?.labels[locale] ?? themeId;
}
