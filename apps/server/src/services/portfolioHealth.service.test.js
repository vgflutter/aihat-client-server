const { getPortfolioHealthCheck } = require('./portfolioHealth.service');

const HEALTH_COLLECTION = 'portfolio_health_checks';
const HEALTH_VERSION = 'health_check_v4';
const FIXED_DATE = new Date('2026-01-15T12:00:00.000Z');

function buildHoldings({ currencies = ['EUR', 'EUR', 'EUR', 'EUR', 'EUR'] } = {}) {
  return [
    {
      isin: 'IE00B3YLTY66',
      symbol: 'AAA',
      weight: 20,
      m: {
        ccy: currencies[0],
      },
    },
    {
      isin: 'IE00B4L5Y983',
      symbol: 'BBB',
      weight: 20,
      m: {
        ccy: currencies[1],
      },
    },
    {
      isin: 'IE00BKM4GZ66',
      symbol: 'CCC',
      weight: 20,
      m: {
        ccy: currencies[2],
      },
    },
    {
      isin: 'IE00BDBRDM35',
      symbol: 'DDD',
      weight: 20,
      m: {
        ccy: currencies[3],
      },
    },
    {
      isin: 'LU0290358497',
      symbol: 'EEE',
      weight: 20,
      m: {
        ccy: currencies[4],
      },
    },
  ];
}

function buildCategorizedHolding({ isin, symbol, name, weight, categoryId, assetClass, kind, currency = 'EUR' }) {
  return {
    isin,
    symbol,
    name,
    weight,
    categoryId,
    assetClass,
    kind,
    m: {
      ccy: currency,
    },
  };
}

function buildPortfolio({
  id = 'portfolio-health-test',
  riskUsage,
  allocation = {
    equities: 45,
    bonds: 45,
    commodities: 0,
    cash: 10,
  },
  holdings = buildHoldings(),
  portfolioInput = {},
} = {}) {
  return {
    _id: id,
    userEmail: 'client@example.com',
    updatedAt: FIXED_DATE,
    portfolioInput: {
      baseCurrency: 'EUR',
      ...(riskUsage !== undefined
        ? {
            riskUsage,
          }
        : {}),
      ...portfolioInput,
    },
    result: {
      asset_allocation: allocation,
      holdings,
    },
  };
}

function createDb({ riskProfile = 'aggressive', cachedHealth = null } = {}) {
  const healthCollection = {
    createIndex: jest.fn().mockResolvedValue('index'),
    findOne: jest.fn(async (filter) => {
      if (!cachedHealth) return null;
      return cachedHealth.userEmail === filter.userEmail &&
        cachedHealth.portfolioId === filter.portfolioId &&
        cachedHealth.version === filter.version
        ? cachedHealth
        : null;
    }),
    replaceOne: jest.fn().mockResolvedValue({
      acknowledged: true,
    }),
  };
  const riskCollection = {
    findOne: jest.fn().mockResolvedValue({
      email: 'client@example.com',
      updatedAt: FIXED_DATE,
      result: {
        profile: {
          code: riskProfile,
          label: riskProfile,
        },
      },
    }),
  };
  const db = {
    collection: jest.fn((name) => {
      if (name === HEALTH_COLLECTION) return healthCollection;
      if (name === 'risk_profiles') return riskCollection;
      throw new Error(`Unexpected collection: ${name}`);
    }),
  };
  return {
    db,
    healthCollection,
    riskCollection,
  };
}

async function calculateHealth({ doc = buildPortfolio(), riskProfile = 'aggressive', cachedHealth = null } = {}) {
  const { db, healthCollection, riskCollection } = createDb({
    riskProfile,
    cachedHealth,
  });
  const result = await getPortfolioHealthCheck({
    db,
    emailNorm: 'client@example.com',
    doc,
    portfolioFingerprint: `fingerprint-${doc._id}`,
  });
  return {
    result,
    healthCollection,
    riskCollection,
  };
}

function hasDriver(result, code) {
  return result.drivers.some((driver) => driver.code === code);
}

function expectedHealthStatus(score) {
  if (score >= 80) return 'healthy';
  if (score >= 65) return 'watch';
  if (score >= 50) return 'attention';
  return 'critical';
}

describe('portfolio health directional riskUsage handling', () => {
  test('aggressive + auto does not penalize a portfolio below the typical risk range', async () => {
    const { result } = await calculateHealth({
      doc: buildPortfolio({
        riskUsage: 'auto',
      }),
    });
    expect(result.sourceMetrics.investorRisk).toBe('aggressive');
    expect(result.sourceMetrics.portfolioRisk).toBe('conservative');
    expect(result.subScores.suitability).toBe(100);
    expect(result.subScores.marketRisk).toBe(100);
    expect(hasDriver(result, 'risk_profile_mismatch')).toBe(false);
  });
  test.each(['more_defensive', 'capital_protection'])('%s does not penalize a downward risk mismatch', async (riskUsage) => {
    const { result } = await calculateHealth({
      doc: buildPortfolio({
        riskUsage,
      }),
    });
    expect(result.subScores.suitability).toBe(100);
    expect(result.subScores.marketRisk).toBe(100);
    expect(hasDriver(result, 'risk_profile_mismatch')).toBe(false);
  });
  test('profile_consistent preserves the symmetric downward mismatch penalty', async () => {
    const { result } = await calculateHealth({
      doc: buildPortfolio({
        riskUsage: 'profile_consistent',
      }),
    });
    expect(result.subScores.suitability).toBe(52);
    expect(result.subScores.marketRisk).toBe(93);
    expect(hasDriver(result, 'risk_profile_mismatch')).toBe(true);
  });
  test.each([
    ['missing', undefined],
    ['unknown', 'custom_legacy_mode'],
  ])('%s riskUsage preserves legacy symmetric behavior', async (_label, riskUsage) => {
    const { result } = await calculateHealth({
      doc: buildPortfolio({
        riskUsage,
      }),
    });
    expect(result.subScores.suitability).toBe(52);
    expect(result.subScores.marketRisk).toBe(93);
    expect(hasDriver(result, 'risk_profile_mismatch')).toBe(true);
  });
  test('conservative + auto still penalizes an aggressive portfolio in all three mechanisms', async () => {
    const doc = buildPortfolio({
      riskUsage: 'auto',
      allocation: {
        equities: 80,
        bonds: 10,
        commodities: 0,
        cash: 10,
      },
    });
    const { result } = await calculateHealth({
      doc,
      riskProfile: 'conservative',
    });
    expect(result.sourceMetrics.portfolioRisk).toBe('aggressive');
    expect(result.subScores.suitability).toBeLessThan(100);
    expect(result.subScores.marketRisk).toBeLessThan(100);
    expect(hasDriver(result, 'risk_profile_mismatch')).toBe(true);
  });
  test('aggressive + auto still penalizes equity above the existing maximum range', async () => {
    const doc = buildPortfolio({
      riskUsage: 'auto',
      allocation: {
        equities: 96,
        bonds: 2,
        commodities: 0,
        cash: 2,
      },
    });
    const { result } = await calculateHealth({
      doc,
      riskProfile: 'aggressive',
    });
    expect(result.subScores.suitability).toBe(100);
    expect(result.subScores.marketRisk).toBeLessThan(100);
    expect(hasDriver(result, 'high_market_risk')).toBe(true);
  });
  test('aggressive + all_equity treats 100% equity as the explicit expected maximum', async () => {
    const doc = buildPortfolio({
      riskUsage: 'all_equity',
      allocation: {
        equities: 100,
        bonds: 0,
        commodities: 0,
        cash: 0,
      },
    });
    const { result } = await calculateHealth({
      doc,
      riskProfile: 'aggressive',
    });
    expect(result.subScores.suitability).toBe(100);
    expect(result.subScores.marketRisk).toBe(100);
    expect(hasDriver(result, 'risk_profile_mismatch')).toBe(false);
    expect(hasDriver(result, 'high_market_risk')).toBe(false);
  });
  test('all_equity does not exempt an incompatible conservative profile', async () => {
    const doc = buildPortfolio({
      riskUsage: 'all_equity',
      allocation: {
        equities: 100,
        bonds: 0,
        commodities: 0,
        cash: 0,
      },
    });
    const { result } = await calculateHealth({
      doc,
      riskProfile: 'conservative',
    });
    expect(result.subScores.suitability).toBeLessThan(100);
    expect(result.subScores.marketRisk).toBeLessThan(100);
    expect(hasDriver(result, 'risk_profile_mismatch')).toBe(true);
    expect(hasDriver(result, 'high_market_risk')).toBe(true);
  });
  test('labels a trusted all-equity mismatch as the recorded user decision', async () => {
    const doc = buildPortfolio({
      riskUsage: 'all_equity',
      portfolioInput: {
        constructionOverride: {
          version: 1,
          type: 'user_directed_all_equity',
          source: 'import',
          acknowledgedAt: '2026-08-25T12:00:00.000Z',
        },
      },
      allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
    });
    const { result } = await calculateHealth({ doc, riskProfile: 'conservative' });

    expect(result.sourceMetrics.userDirectedAllEquity).toBe(true);
    expect(hasDriver(result, 'user_directed_risk_override')).toBe(true);
    expect(hasDriver(result, 'risk_profile_mismatch')).toBe(false);
  });
  test('non-risk indicators remain unchanged when only riskUsage changes', async () => {
    const holdings = buildHoldings({
      currencies: ['USD', 'USD', 'EUR', 'EUR', 'EUR'],
    });
    const auto = await calculateHealth({
      doc: buildPortfolio({
        riskUsage: 'auto',
        holdings,
      }),
    });
    const profileConsistent = await calculateHealth({
      doc: buildPortfolio({
        id: 'portfolio-health-profile-consistent',
        riskUsage: 'profile_consistent',
        holdings,
      }),
    });

    for (const key of ['diversification', 'dataQuality', 'drift']) {
      expect(auto.result.subScores[key]).toBe(profileConsistent.result.subScores[key]);
    }

    expect(auto.result.sourceMetrics.top1Pct).toBe(profileConsistent.result.sourceMetrics.top1Pct);
    expect(auto.result.sourceMetrics.top3Pct).toBe(profileConsistent.result.sourceMetrics.top3Pct);
    expect(auto.result.sourceMetrics.dataCoveragePct).toBe(profileConsistent.result.sourceMetrics.dataCoveragePct);
  });

  test('does not treat quote currency as economic FX exposure', async () => {
    const eurQuoted = await calculateHealth({
      doc: buildPortfolio({
        id: 'portfolio-health-eur-quoted',
        holdings: buildHoldings({ currencies: ['EUR', 'EUR', 'EUR', 'EUR', 'EUR'] }),
      }),
    });
    const usdQuoted = await calculateHealth({
      doc: buildPortfolio({
        id: 'portfolio-health-usd-quoted',
        holdings: buildHoldings({ currencies: ['USD', 'USD', 'USD', 'USD', 'USD'] }),
      }),
    });

    expect(usdQuoted.result.score).toBe(eurQuoted.result.score);
    expect(usdQuoted.result.subScores).not.toHaveProperty('currencyRisk');
    expect(usdQuoted.result.sourceMetrics).not.toHaveProperty('foreignCurrencyPct');
    expect(usdQuoted.result.sourceMetrics).not.toHaveProperty('unknownCurrencyPct');
    expect(hasDriver(usdQuoted.result, 'high_currency_exposure')).toBe(false);
  });
  test.each([
    [
      'auto downward exemption',
      buildPortfolio({
        riskUsage: 'auto',
      }),
      'aggressive',
    ],
    [
      'legacy downward mismatch',
      buildPortfolio({
        id: 'portfolio-health-legacy-status',
        riskUsage: 'profile_consistent',
      }),
      'aggressive',
    ],
    [
      'upward mismatch',
      buildPortfolio({
        id: 'portfolio-health-upward-status',
        riskUsage: 'auto',
        allocation: {
          equities: 80,
          bonds: 10,
          commodities: 0,
          cash: 10,
        },
      }),
      'conservative',
    ],
  ])('keeps existing score status bands for %s', async (_label, doc, riskProfile) => {
    const { result } = await calculateHealth({
      doc,
      riskProfile,
    });
    expect(result.status).toBe(expectedHealthStatus(result.score));
  });
  test('health_check_v4 does not reuse a fresh health_check_v3 snapshot and keeps the 15-day TTL', async () => {
    const doc = buildPortfolio({
      id: 'portfolio-health-version-bump',
      riskUsage: 'auto',
    });
    const cachedHealth = {
      userEmail: 'client@example.com',
      portfolioId: String(doc._id),
      portfolioFingerprint: `fingerprint-${doc._id}`,
      version: 'health_check_v3',
      score: 1,
      status: 'critical',
      nextCheckAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    };
    const { result, healthCollection, riskCollection } = await calculateHealth({
      doc,
      cachedHealth,
    });
    expect(healthCollection.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        portfolioId: String(doc._id),
        version: HEALTH_VERSION,
      })
    );
    expect(result.version).toBe(HEALTH_VERSION);
    expect(result.fromCache).toBe(false);
    expect(result.score).not.toBe(1);
    expect(riskCollection.findOne).toHaveBeenCalledTimes(1);
    expect(healthCollection.replaceOne).toHaveBeenCalledWith(
      expect.objectContaining({
        portfolioId: String(doc._id),
        version: HEALTH_VERSION,
      }),
      expect.objectContaining({
        version: HEALTH_VERSION,
        checkIntervalDays: 15,
      }),
      {
        upsert: true,
      }
    );
    const savedSnapshot = healthCollection.replaceOne.mock.calls[0][1];
    expect(savedSnapshot.nextCheckAt.getTime() - savedSnapshot.lastCheckedAt.getTime()).toBe(15 * 24 * 60 * 60 * 1000);
  });
  test('health calculation remains deterministic and introduces no AI result', async () => {
    const { result } = await calculateHealth({
      doc: buildPortfolio({
        riskUsage: 'auto',
      }),
    });
    expect(result.source).toBe('automatic');
    expect(result.engine).toBe('deterministic_rules_v1');
    expect(result.aiInsight).toBeNull();
  });
});
describe('portfolio health construction-aware concentration', () => {
  test('does not penalize a compact portfolio anchored by diversified equity and bond core ETFs', async () => {
    const holdings = [
      buildCategorizedHolding({
        isin: 'IE00B3YLTY66',
        symbol: 'ACWI',
        name: 'ACWI IMI',
        weight: 70,
        categoryId: 'EQ_ALL_WORLD_CORE',
        assetClass: 'equity',
        kind: 'ETF_EQ',
      }),
      buildCategorizedHolding({
        isin: 'IE00BDBRDM35',
        symbol: 'AGGH',
        name: 'Global Aggregate Bond',
        weight: 30,
        categoryId: 'BD_GLOBAL_AGG_CORE',
        assetClass: 'bond',
        kind: 'ETF_BD',
      }),
    ];
    const { result } = await calculateHealth({
      doc: buildPortfolio({
        id: 'portfolio-health-diversified-core',
        riskUsage: 'auto',
        allocation: {
          equities: 70,
          bonds: 30,
          commodities: 0,
          cash: 0,
        },
        holdings,
      }),
    });
    expect(result.sourceMetrics.top1Pct).toBe(70);
    expect(result.sourceMetrics.top3Pct).toBe(100);
    expect(result.sourceMetrics.diversifiedCorePct).toBe(100);
    expect(result.sourceMetrics.concentratedTop1Pct).toBe(0);
    expect(result.subScores.diversification).toBe(100);
    expect(hasDriver(result, 'high_concentration')).toBe(false);
    expect(hasDriver(result, 'good_diversification')).toBe(true);
  });
  test('does not penalize a compact defensive portfolio made of money-market and short-government core ETFs', async () => {
    const holdings = [
      buildCategorizedHolding({
        isin: 'LU0290358497',
        symbol: 'XEON',
        name: 'EUR Overnight',
        weight: 70,
        categoryId: 'CASH_MMF_CORE',
        assetClass: 'cash',
        kind: 'ETF_MM',
      }),
      buildCategorizedHolding({
        isin: 'IE00B3VTMJ91',
        symbol: 'IBGS',
        name: 'Euro Government 1-3',
        weight: 30,
        categoryId: 'BD_GOV_SHORT_CORE',
        assetClass: 'bond',
        kind: 'ETF_BD',
      }),
    ];
    const { result } = await calculateHealth({
      doc: buildPortfolio({
        id: 'portfolio-health-defensive-core',
        riskUsage: 'capital_protection',
        allocation: {
          equities: 0,
          bonds: 30,
          commodities: 0,
          cash: 70,
        },
        holdings,
      }),
      riskProfile: 'conservative',
    });
    expect(result.sourceMetrics.diversifiedCorePct).toBe(100);
    expect(result.subScores.diversification).toBe(100);
    expect(hasDriver(result, 'high_concentration')).toBe(false);
  });
  test.each([
    ['single stock', 'US67066G1040', 'NVDA', 'Nvidia', 'STOCK_LARGE_OPT', 'STOCK'],
    ['thematic ETF', 'IE00BLR6Q544', 'ESPO', 'Video Games & Esports', 'EQ_THEME_SAT', 'ETF_EQ'],
    ['crypto ETP', 'GB00BJYDH287', 'BTCW', 'Bitcoin ETP', 'ALT_CRYPTO_ETP_SAT', 'ETC'],
  ])('keeps a real %s concentration penalized', async (_label, isin, symbol, name, categoryId, kind) => {
    const holdings = [
      buildCategorizedHolding({
        isin: 'IE00B3YLTY66',
        symbol: 'ACWI',
        name: 'ACWI IMI',
        weight: 60,
        categoryId: 'EQ_ALL_WORLD_CORE',
        assetClass: 'equity',
        kind: 'ETF_EQ',
      }),
      buildCategorizedHolding({
        isin,
        symbol,
        name,
        weight: 40,
        categoryId,
        assetClass: categoryId === 'ALT_CRYPTO_ETP_SAT' ? 'alternatives' : 'equity',
        kind,
      }),
    ];
    const { result } = await calculateHealth({
      doc: buildPortfolio({
        id: `portfolio-health-concentrated-${symbol}`,
        riskUsage: 'auto',
        allocation: {
          equities: categoryId === 'ALT_CRYPTO_ETP_SAT' ? 60 : 100,
          bonds: 0,
          commodities: categoryId === 'ALT_CRYPTO_ETP_SAT' ? 40 : 0,
          cash: 0,
        },
        holdings,
      }),
    });
    expect(result.sourceMetrics.diversifiedCorePct).toBe(60);
    expect(result.sourceMetrics.concentrationPolicyCapExcessPct).toBeGreaterThan(0);
    expect(result.subScores.diversification).toBeLessThan(100);
    expect(hasDriver(result, 'high_concentration')).toBe(true);
  });
  test('preserves legacy concentration behavior when construction metadata is unavailable', async () => {
    const holdings = [
      {
        isin: 'UNKNOWN00001',
        symbol: 'AAA',
        weight: 60,
        m: {
          ccy: 'EUR',
        },
      },
      {
        isin: 'UNKNOWN00002',
        symbol: 'BBB',
        weight: 40,
        m: {
          ccy: 'EUR',
        },
      },
    ];
    const { result } = await calculateHealth({
      doc: buildPortfolio({
        id: 'portfolio-health-legacy-concentration',
        holdings,
      }),
    });
    expect(result.sourceMetrics.diversifiedCorePct).toBe(0);
    expect(result.subScores.diversification).toBeLessThan(100);
    expect(hasDriver(result, 'high_concentration')).toBe(true);
  });
});
