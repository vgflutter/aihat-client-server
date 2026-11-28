const {
  PORTFOLIO_PREFERENCE_THEME_IDS,
  getPortfolioPreferenceThemeIdsForAsset,
  getPortfolioPreferenceThemeLabel,
  normalizePortfolioPreferenceThemeIds,
} = require('./portfolioPreferenceThemes');

describe('portfolioPreferenceThemes', () => {
  test('accepts only canonical theme ids and keeps at most three unique values', () => {
    expect(
      normalizePortfolioPreferenceThemeIds([
        ' clean_energy ',
        'energia pulita',
        'clean_energy',
        'gold',
        'healthcare',
        'technology',
      ])
    ).toEqual(['clean_energy', 'gold', 'healthcare']);
  });

  test('keeps labels localized while preserving one language-independent id', () => {
    expect(getPortfolioPreferenceThemeLabel('clean_energy', 'it')).toBe('Energia pulita');
    expect(getPortfolioPreferenceThemeLabel('clean_energy', 'en')).toBe('Clean energy');
  });

  test('combines catalog metadata and category-wide exposures without product-specific code', () => {
    expect(
      getPortfolioPreferenceThemeIdsForAsset(
        { preferenceThemeIds: ['clean_energy', 'clean_energy', 'unknown_theme'] },
        'EQ_THEME_SAT'
      )
    ).toEqual(['clean_energy']);
    expect(getPortfolioPreferenceThemeIdsForAsset({}, 'EQ_REIT_OPT')).toEqual(['real_estate']);
    expect(PORTFOLIO_PREFERENCE_THEME_IDS).toContain('defense_aerospace');
  });
});
