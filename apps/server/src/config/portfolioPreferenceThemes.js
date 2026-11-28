const PORTFOLIO_PREFERENCE_THEME_IDS = Object.freeze([
  'artificial_intelligence',
  'automation_robotics',
  'clean_energy',
  'crypto_assets',
  'cybersecurity',
  'defense_aerospace',
  'dividend_income',
  'energy',
  'financials',
  'gaming',
  'gold',
  'healthcare',
  'infrastructure',
  'luxury',
  'nuclear_uranium',
  'private_equity',
  'real_estate',
  'semiconductors',
  'space_economy',
  'technology',
  'water',
]);

const PORTFOLIO_PREFERENCE_THEME_ID_SET = new Set(PORTFOLIO_PREFERENCE_THEME_IDS);

const PORTFOLIO_PREFERENCE_THEME_LABELS = Object.freeze({
  artificial_intelligence: { it: 'Intelligenza artificiale', en: 'Artificial intelligence' },
  automation_robotics: { it: 'Automazione e robotica', en: 'Automation and robotics' },
  clean_energy: { it: 'Energia pulita', en: 'Clean energy' },
  crypto_assets: { it: 'Criptoasset', en: 'Crypto assets' },
  cybersecurity: { it: 'Cybersecurity', en: 'Cybersecurity' },
  defense_aerospace: { it: 'Difesa e aerospazio', en: 'Defence and aerospace' },
  dividend_income: { it: 'Dividendi', en: 'Dividend income' },
  energy: { it: 'Energia', en: 'Energy' },
  financials: { it: 'Finanza', en: 'Financials' },
  gaming: { it: 'Gaming', en: 'Gaming' },
  gold: { it: 'Oro', en: 'Gold' },
  healthcare: { it: 'Healthcare', en: 'Healthcare' },
  infrastructure: { it: 'Infrastrutture', en: 'Infrastructure' },
  luxury: { it: 'Lusso', en: 'Luxury' },
  nuclear_uranium: { it: 'Nucleare e uranio', en: 'Nuclear and uranium' },
  private_equity: { it: 'Private equity', en: 'Private equity' },
  real_estate: { it: 'Immobiliare', en: 'Real estate' },
  semiconductors: { it: 'Semiconduttori', en: 'Semiconductors' },
  space_economy: { it: 'Economia spaziale', en: 'Space economy' },
  technology: { it: 'Tecnologia', en: 'Technology' },
  water: { it: 'Acqua', en: 'Water' },
});

const CATEGORY_PREFERENCE_THEME_IDS = Object.freeze({
  CM_GOLD_OPT: ['gold'],
  EQ_FACTOR_DIVIDEND_INCOME_TILT_OPT: ['dividend_income'],
  EQ_REIT_OPT: ['real_estate'],
});

function normalizePortfolioPreferenceThemeId(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return PORTFOLIO_PREFERENCE_THEME_ID_SET.has(normalized) ? normalized : null;
}

function normalizePortfolioPreferenceThemeIds(value, { limit = 3 } = {}) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value
    .map(normalizePortfolioPreferenceThemeId)
    .filter((themeId) => {
      if (!themeId || seen.has(themeId)) return false;
      seen.add(themeId);
      return true;
    })
    .slice(0, limit);
}

function getPortfolioPreferenceThemeLabel(themeId, locale = 'it') {
  const normalized = normalizePortfolioPreferenceThemeId(themeId);
  if (!normalized) return null;
  return PORTFOLIO_PREFERENCE_THEME_LABELS[normalized]?.[locale === 'en' ? 'en' : 'it'] || normalized;
}

function getPortfolioPreferenceThemeIdsForAsset(asset, categoryId) {
  const category = typeof categoryId === 'string' ? categoryId.trim().toUpperCase() : '';
  return normalizePortfolioPreferenceThemeIds(
    [
      ...(CATEGORY_PREFERENCE_THEME_IDS[category] || []),
      ...(Array.isArray(asset?.preferenceThemeIds) ? asset.preferenceThemeIds : []),
    ],
    { limit: Number.MAX_SAFE_INTEGER }
  );
}

module.exports = {
  CATEGORY_PREFERENCE_THEME_IDS,
  PORTFOLIO_PREFERENCE_THEME_IDS,
  PORTFOLIO_PREFERENCE_THEME_LABELS,
  getPortfolioPreferenceThemeIdsForAsset,
  getPortfolioPreferenceThemeLabel,
  normalizePortfolioPreferenceThemeId,
  normalizePortfolioPreferenceThemeIds,
};
