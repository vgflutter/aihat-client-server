const CATEGORY_CONSTRUCTION_META = Object.freeze({
  EQ_ALL_WORLD_CORE: {
    assetClass: 'equity',
    constructionRole: 'core',
    constructionClass: 'all_world_equity_core',
    behaviorRelevant: true,
    equityArchitectureRole: 'global_core',
    coverageGroup: 'global_all_world',
  },
  EQ_DEV_WORLD_CORE: {
    assetClass: 'equity',
    constructionRole: 'core',
    constructionClass: 'developed_equity_core',
    behaviorRelevant: true,
    equityArchitectureRole: 'developed_core',
    coverageGroup: 'developed_world',
  },
  EQ_EM_CORE: {
    assetClass: 'equity',
    constructionRole: 'core',
    constructionClass: 'emerging_markets_core',
    behaviorRelevant: true,
    equityArchitectureRole: 'emerging_core',
    coverageGroup: 'emerging_markets',
  },
  EQ_US_BROAD_OPT: {
    assetClass: 'equity',
    constructionRole: 'optional',
    constructionClass: 'regional_optional_tilt',
    behaviorRelevant: true,
    equityArchitectureRole: 'regional_tilt',
    coverageGroup: 'usa',
  },
  EQ_DEV_EXUS_OPT: {
    assetClass: 'equity',
    constructionRole: 'optional',
    constructionClass: 'regional_optional_tilt',
    behaviorRelevant: true,
    equityArchitectureRole: 'developed_ex_us_component',
    coverageGroup: 'developed_ex_us',
  },
  EQ_EUROPE_BROAD_OPT: {
    assetClass: 'equity',
    constructionRole: 'optional',
    constructionClass: 'regional_optional_tilt',
    behaviorRelevant: true,
    equityArchitectureRole: 'regional_tilt',
    coverageGroup: 'europe',
  },
  EQ_JAPAN_BROAD_OPT: {
    assetClass: 'equity',
    constructionRole: 'optional',
    constructionClass: 'regional_optional_tilt',
    behaviorRelevant: true,
    equityArchitectureRole: 'regional_tilt',
    coverageGroup: 'japan',
  },
  EQ_PACIFIC_EX_JAPAN_OPT: {
    assetClass: 'equity',
    constructionRole: 'optional',
    constructionClass: 'regional_optional_tilt',
    behaviorRelevant: true,
    equityArchitectureRole: 'regional_tilt',
    coverageGroup: 'pacific_ex_japan',
  },
  EQ_HOME_BIAS_OPT: {
    assetClass: 'equity',
    constructionRole: 'optional',
    constructionClass: 'regional_optional_tilt',
    behaviorRelevant: true,
    equityArchitectureRole: 'home_bias_tilt',
    coverageGroup: 'home_bias',
  },
  EQ_REIT_OPT: {
    assetClass: 'equity',
    constructionRole: 'optional',
    constructionClass: 'equity_reit',
    behaviorRelevant: true,
    equityArchitectureRole: 'reit_tilt',
    coverageGroup: 'global_reit',
  },
  EQ_FACTOR_DIVIDEND_INCOME_TILT_OPT: {
    assetClass: 'equity',
    constructionRole: 'tilt',
    constructionClass: 'equity_value_momentum',
    behaviorRelevant: true,
    equityArchitectureRole: 'factor_tilt',
    coverageGroup: 'factor_dividend',
  },
  EQ_FACTOR_MINVOL_TILT: {
    assetClass: 'equity',
    constructionRole: 'tilt',
    constructionClass: 'equity_minvol_tilt',
    behaviorRelevant: true,
    equityArchitectureRole: 'factor_tilt',
    coverageGroup: 'factor_minvol',
  },
  EQ_FACTOR_QUALITY_TILT: {
    assetClass: 'equity',
    constructionRole: 'tilt',
    constructionClass: 'equity_quality_tilt',
    behaviorRelevant: true,
    equityArchitectureRole: 'factor_tilt',
    coverageGroup: 'factor_quality',
  },
  EQ_FACTOR_VALUE_TILT_OPT: {
    assetClass: 'equity',
    constructionRole: 'tilt',
    constructionClass: 'equity_value_momentum',
    behaviorRelevant: true,
    equityArchitectureRole: 'factor_tilt',
    coverageGroup: 'factor_value',
  },
  EQ_FACTOR_MOMENTUM_TILT_OPT: {
    assetClass: 'equity',
    constructionRole: 'tilt',
    constructionClass: 'equity_value_momentum',
    behaviorRelevant: true,
    equityArchitectureRole: 'factor_tilt',
    coverageGroup: 'factor_momentum',
  },
  EQ_DEV_SMALL_CAP_TILT: {
    assetClass: 'equity',
    constructionRole: 'tilt',
    constructionClass: 'equity_small_cap',
    behaviorRelevant: true,
    equityArchitectureRole: 'factor_tilt',
    coverageGroup: 'small_cap',
  },
  EQ_SECTOR_SAT: {
    assetClass: 'equity',
    constructionRole: 'satellite',
    constructionClass: 'equity_thematic',
    behaviorRelevant: true,
    equityArchitectureRole: 'sector_tilt',
    coverageGroup: 'sector',
  },
  EQ_THEME_SAT: {
    assetClass: 'equity',
    constructionRole: 'satellite',
    constructionClass: 'equity_thematic',
    behaviorRelevant: true,
    equityArchitectureRole: 'thematic_tilt',
    coverageGroup: 'thematic',
  },
  STOCK_LARGE_OPT: {
    assetClass: 'equity',
    constructionRole: 'optional',
    constructionClass: 'single_stock',
    behaviorRelevant: true,
    equityArchitectureRole: 'single_stock',
    coverageGroup: 'single_stock',
  },
  EQ_DEV_CORE: {
    assetClass: 'equity',
    constructionClass: 'developed_equity_core',
  },
  EQ_MIN_VOL_GLOBAL_CORE: {
    assetClass: 'equity',
    constructionClass: 'equity_minvol_tilt',
  },
  EQ_STOCK_OPT: {
    assetClass: 'equity',
    constructionClass: 'single_stock',
  },
  PROVIDER_FALLBACK_SINGLE_STOCK: {
    assetClass: 'equity',
    constructionClass: 'single_stock',
  },
  CASH_MMF_CORE: {
    assetClass: 'cash',
    constructionClass: 'money_market_core',
  },
  CASH_MM_CORE: {
    assetClass: 'cash',
    constructionClass: 'money_market_core',
  },
  CASH_ULTRASHORT_OPT: {
    assetClass: 'bonds',
    constructionClass: 'ultrashort_ig',
  },
  BD_GOV_SHORT_CORE: {
    assetClass: 'bonds',
    constructionClass: 'short_government_core',
  },
  BD_GOV_SUPERSHORT_CORE: {
    assetClass: 'bonds',
    constructionClass: 'short_government_core',
  },
  BD_GOV_CORE: {
    assetClass: 'bonds',
    constructionClass: 'broad_bond_core',
  },
  BD_GOV_GLOBAL_CORE: {
    assetClass: 'bonds',
    constructionClass: 'broad_bond_core',
  },
  BD_GOV_INTERMEDIATE_OPT: {
    assetClass: 'bonds',
    constructionClass: 'broad_bond_core',
  },
  BD_GLOBAL_AGG_CORE: {
    assetClass: 'bonds',
    constructionClass: 'global_aggregate_bond_core',
  },
  BD_AGG_CORE: {
    assetClass: 'bonds',
    constructionClass: 'global_aggregate_bond_core',
  },
  BD_US_AGG_OPT: {
    assetClass: 'bonds',
    constructionClass: 'broad_bond_core',
  },
  BD_CORP_CORE: {
    assetClass: 'bonds',
    constructionClass: 'corporate_ig',
  },
  BD_CORP_IG_OPT: {
    assetClass: 'bonds',
    constructionClass: 'corporate_ig',
  },
  BD_HIGH_YIELD_SAT: {
    assetClass: 'bonds',
    constructionClass: 'high_yield',
  },
  BD_EM_DEBT_SAT: {
    assetClass: 'bonds',
    constructionClass: 'emerging_debt',
  },
  BD_GOV_LONG_TILT: {
    assetClass: 'bonds',
    constructionClass: 'long_government_bond_tilt',
  },
  BD_INFLATION_LINKED_TILT: {
    assetClass: 'bonds',
    constructionClass: 'inflation_linked_bond_tilt',
  },
  CM_GOLD_OPT: {
    assetClass: 'commodities',
    constructionClass: 'gold',
  },
  CM_BROAD_OPT: {
    assetClass: 'commodities',
    constructionClass: 'broad_commodities',
  },
  ALT_CRYPTO_ETP_SAT: {
    assetClass: 'alternatives',
    constructionRole: 'satellite',
    constructionClass: 'crypto_satellite',
    behaviorRelevant: true,
    equityArchitectureRole: null,
    coverageGroup: 'crypto',
  },
});

function getCategoryConstructionMeta(categoryId) {
  const normalizedCategoryId = typeof categoryId === 'string' ? categoryId.trim().toUpperCase() : '';
  return CATEGORY_CONSTRUCTION_META[normalizedCategoryId] || null;
}

module.exports = {
  CATEGORY_CONSTRUCTION_META,
  getCategoryConstructionMeta,
};
