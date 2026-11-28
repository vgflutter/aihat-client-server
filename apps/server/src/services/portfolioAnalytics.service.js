const { normalizeQuoteUnit } = require('../utils/marketSnapshot');
const { eodhdGet } = require('../utils/eodhdClient');
const { fetchEodhdEtfData } = require('../utils/eodhdEtfData');
const { classifySavedHolding } = require('./portfolioXray.service');
const { findUniverseTaxonomy } = require('./universeTaxonomy.service');

const DEFAULT_MACRO_EXPOSURE_MODEL = 'v1_macro_profile_2b';
const INVESTMENT_FACTOR_META = [
  { key: 'growth', label: 'Growth' },
  { key: 'value', label: 'Value' },
  { key: 'quality', label: 'Quality' },
  { key: 'smallCap', label: 'Small Cap' },
  { key: 'income', label: 'Income' },
];
const MACRO_EXPOSURE_META = [
  { key: 'cyclical', label: 'Cyclical' },
  { key: 'defensive', label: 'Defensive' },
];
const DEFAULT_MACRO_EXPOSURE_BY_CATEGORY_ID = {
  CASH_MMF_CORE: { cyclical: 0.05, defensive: 0.95 },
  CASH_ULTRASHORT_OPT: { cyclical: 0.1, defensive: 0.9 },
  EQ_ALL_WORLD_CORE: { cyclical: 0.7, defensive: 0.3 },
  EQ_DEV_WORLD_CORE: { cyclical: 0.68, defensive: 0.32 },
  EQ_EM_CORE: { cyclical: 0.82, defensive: 0.18 },
  EQ_US_BROAD_OPT: { cyclical: 0.72, defensive: 0.28 },
  EQ_DEV_EXUS_OPT: { cyclical: 0.66, defensive: 0.34 },
  EQ_EUROPE_BROAD_OPT: { cyclical: 0.62, defensive: 0.38 },
  EQ_JAPAN_BROAD_OPT: { cyclical: 0.6, defensive: 0.4 },
  EQ_PACIFIC_EX_JAPAN_OPT: { cyclical: 0.66, defensive: 0.34 },
  EQ_HOME_BIAS_OPT: { cyclical: 0.64, defensive: 0.36 },
  EQ_DEV_SMALL_CAP_TILT: { cyclical: 0.88, defensive: 0.12 },
  EQ_FACTOR_QUALITY_TILT: { cyclical: 0.35, defensive: 0.65 },
  EQ_FACTOR_DIVIDEND_INCOME_TILT_OPT: { cyclical: 0.4, defensive: 0.6 },
  EQ_FACTOR_MINVOL_TILT: { cyclical: 0.25, defensive: 0.75 },
  EQ_FACTOR_MOMENTUM_TILT_OPT: { cyclical: 0.75, defensive: 0.25 },
  EQ_FACTOR_VALUE_TILT_OPT: { cyclical: 0.45, defensive: 0.55 },
  EQ_REIT_OPT: { cyclical: 0.55, defensive: 0.45 },
  EQ_SECTOR_SAT: { cyclical: 0.8, defensive: 0.2 },
  EQ_THEME_SAT: { cyclical: 0.9, defensive: 0.1 },
  STOCK_LARGE_OPT: { cyclical: 0.7, defensive: 0.3 },
  BD_GLOBAL_AGG_CORE: { cyclical: 0.2, defensive: 0.8 },
  BD_GOV_GLOBAL_CORE: { cyclical: 0.08, defensive: 0.92 },
  BD_GOV_SHORT_CORE: { cyclical: 0.03, defensive: 0.97 },
  BD_GOV_INTERMEDIATE_OPT: { cyclical: 0.06, defensive: 0.94 },
  BD_GOV_LONG_TILT: { cyclical: 0.1, defensive: 0.9 },
  BD_US_AGG_OPT: { cyclical: 0.18, defensive: 0.82 },
  BD_CORP_IG_OPT: { cyclical: 0.25, defensive: 0.75 },
  BD_HIGH_YIELD_SAT: { cyclical: 0.55, defensive: 0.45 },
  BD_EM_DEBT_SAT: { cyclical: 0.65, defensive: 0.35 },
  BD_INFLATION_LINKED_TILT: { cyclical: 0.35, defensive: 0.65 },
  CM_GOLD_OPT: { cyclical: 0.05, defensive: 0.95 },
  CM_BROAD_OPT: { cyclical: 0.75, defensive: 0.25 },
};

function analysisError(status, payload) {
  return { error: { status, payload } };
}

function normalizeSymbol(value) {
  return typeof value === 'string' && value.trim() ? value.trim().toUpperCase() : null;
}

function normalizeIsin(value) {
  return typeof value === 'string' && value.trim() ? value.trim().toUpperCase() : null;
}

function parsePercentLike(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v !== 'string') return null;
  const n = Number(v.replace('%', '').trim());
  return Number.isFinite(n) ? n : null;
}

function parseFiniteNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function liquidityBucketFromAdv(adv) {
  // Thresholds expressed in instrument currency notional per day.
  if (typeof adv !== 'number' || !Number.isFinite(adv) || adv <= 0) return null;
  if (adv >= 20_000_000) return 'High Liquidity';
  if (adv >= 2_000_000) return 'Medium Liquidity';
  return 'Low Liquidity';
}

async function fetchLiquiditySnapshot(symbol) {
  const now = new Date();
  const from = new Date(now.getTime() - 45 * 24 * 60 * 60 * 1000);
  const [general, realtime, history] = await Promise.all([
    eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(symbol)}`, { filter: 'General' }),
    eodhdGet(`/real-time/${encodeURIComponent(symbol)}`),
    eodhdGet(`/eod/${encodeURIComponent(symbol)}`, {
      from: from.toISOString().slice(0, 10),
      to: now.toISOString().slice(0, 10),
      period: 'd',
      order: 'a',
    }),
  ]);
  if (!general || typeof general !== 'object' || !realtime || typeof realtime !== 'object') return null;

  const rawPrice = parseFiniteNumber(realtime.close);
  const normalized = typeof rawPrice === 'number' ? normalizeQuoteUnit(rawPrice, general.CurrencyCode) : null;
  const price = normalized?.px ?? null;
  const currency = normalized?.ccy ?? null;

  const volumes = (Array.isArray(history) ? history : [])
    .map((row) => parseFiniteNumber(row?.volume))
    .filter((value) => typeof value === 'number' && value >= 0);
  const averageVolume = volumes.length ? volumes.reduce((sum, value) => sum + value, 0) / volumes.length : null;
  const volume = parseFiniteNumber(realtime.volume);
  const adv = typeof averageVolume === 'number' && typeof price === 'number' ? averageVolume * price : null;
  const bucket = liquidityBucketFromAdv(adv);

  return {
    symbol,
    currency,
    price,
    averageVolume,
    volume,
    averageDailyTurnover: adv,
    bucket,
  };
}

function countryToRegion(countryName) {
  const c = typeof countryName === 'string' ? countryName.trim() : '';
  if (!c) return 'Other';

  if (['US', 'USA', 'United States', 'United States of America'].includes(c)) return 'USA';
  if (c === 'Australia' || c === 'New Zealand') return 'Australia';

  const europe = new Set([
    'United Kingdom',
    'France',
    'Germany',
    'Switzerland',
    'Netherlands',
    'Spain',
    'Italy',
    'Sweden',
    'Norway',
    'Denmark',
    'Finland',
    'Belgium',
    'Ireland',
    'Austria',
    'Portugal',
    'Luxembourg',
    'Iceland',
  ]);

  const asia = new Set(['Japan', 'Hong Kong', 'Singapore', 'Taiwan', 'Korea (the Republic of)', 'South Korea', 'Israel']);

  const emerging = new Set([
    'China',
    'India',
    'Brazil',
    'Mexico',
    'South Africa',
    'Indonesia',
    'Thailand',
    'Malaysia',
    'Philippines',
    'Saudi Arabia',
    'United Arab Emirates',
    'UAE',
    'Qatar',
    'Kuwait',
    'Turkey',
    'Poland',
    'Czechia',
    'Czech Republic',
    'Hungary',
    'Romania',
    'Chile',
    'Peru',
    'Colombia',
    'Argentina',
    'Greece',
  ]);

  const frontier = new Set(['Vietnam', 'Pakistan', 'Bangladesh', 'Sri Lanka', 'Kenya', 'Nigeria', 'Morocco', 'Kazakhstan']);

  if (europe.has(c)) return 'Europe';
  if (asia.has(c)) return 'Asia';
  if (emerging.has(c)) return 'Emerging Markets';
  if (frontier.has(c)) return 'Frontier Markets';
  return 'Other';
}

function normalizeWeights01(items, getWeight) {
  const rows = [];
  (items || []).forEach((x) => {
    const w = getWeight(x);
    if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0) return;
    rows.push({ item: x, weight: w });
  });
  const sum = rows.reduce((acc, x) => acc + x.weight, 0);
  if (!(sum > 0)) return [];
  return rows.map((x) => ({ item: x.item, weight: x.weight / sum }));
}

function buildInvestmentFactorCategoryMap(taxonomyDoc) {
  const rows = Array.isArray(taxonomyDoc?.categories) ? taxonomyDoc.categories : [];
  const map = new Map();

  rows.forEach((category) => {
    const id = typeof category?.id === 'string' ? category.id.trim() : '';
    if (!id) return;

    const factors =
      category?.investmentFactors && typeof category.investmentFactors === 'object' ? category.investmentFactors : null;

    map.set(id, factors);
  });

  return map;
}

function fallbackInvestmentFactorsForCategory(category) {
  const assetClass = typeof category?.assetClass === 'string' ? category.assetClass.trim().toLowerCase() : '';
  if (assetClass === 'cash') return { growth: 0.02, value: 0.03, quality: 0.2, smallCap: 0, income: 0.75 };
  if (assetClass === 'bonds') return { growth: 0.03, value: 0.07, quality: 0.25, smallCap: 0, income: 0.65 };
  if (assetClass === 'commodities') return { growth: 0.1, value: 0.65, quality: 0.15, smallCap: 0, income: 0.1 };
  if (assetClass === 'equity') return { growth: 0.28, value: 0.22, quality: 0.25, smallCap: 0.1, income: 0.15 };
  return null;
}

function fallbackMacroExposureForCategory(category) {
  const id = typeof category?.id === 'string' ? category.id.trim() : '';
  if (id && DEFAULT_MACRO_EXPOSURE_BY_CATEGORY_ID[id]) {
    return DEFAULT_MACRO_EXPOSURE_BY_CATEGORY_ID[id];
  }

  const assetClass = typeof category?.assetClass === 'string' ? category.assetClass.trim().toLowerCase() : '';
  if (assetClass === 'cash') return { cyclical: 0.05, defensive: 0.95 };
  if (assetClass === 'bonds') return { cyclical: 0.2, defensive: 0.8 };
  if (assetClass === 'commodities') return { cyclical: 0.6, defensive: 0.4 };
  if (assetClass === 'equity') return { cyclical: 0.7, defensive: 0.3 };
  return null;
}

function buildMacroExposureCategoryMap(taxonomyDoc) {
  const rows = Array.isArray(taxonomyDoc?.categories) ? taxonomyDoc.categories : [];
  const map = new Map();

  rows.forEach((category) => {
    const id = typeof category?.id === 'string' ? category.id.trim() : '';
    if (!id) return;

    const exposures =
      category?.macroExposure && typeof category.macroExposure === 'object'
        ? category.macroExposure
        : fallbackMacroExposureForCategory(category);

    map.set(id, exposures);
  });

  return map;
}

function buildHoldingIsinLookup(doc) {
  const map = new Map();
  const candidateLists = [
    doc?.result?.holdings,
    doc?.result?.proposal?.holdings,
    doc?.result?.holdings_proposal,
    doc?.proposal?.holdings,
  ];

  candidateLists.forEach((rows) => {
    if (!Array.isArray(rows)) return;
    rows.forEach((holding) => {
      const symbolRaw = holding?.symbol ?? holding?.ticker;
      const isinRaw = holding?.isin;
      const symbol = typeof symbolRaw === 'string' ? symbolRaw.trim().toUpperCase() : '';
      const isin = typeof isinRaw === 'string' ? isinRaw.trim().toUpperCase() : '';
      if (symbol && isin && !map.has(symbol)) {
        map.set(symbol, isin);
      }
    });
  });

  return map;
}

async function fetchCompositionWeights(symbol, section, labelKey, options) {
  const metadata = await fetchEodhdEtfData(symbol, {
    fallback: options.fallback === true,
    sections: [section],
    expectedIsin: options.expectedIsin,
  });
  const rows = Array.isArray(metadata?.[section]) ? metadata[section] : [];
  const sum = rows.reduce((acc, row) => acc + Number(row.weightPct || 0), 0);
  if (!(sum > 0)) return null;
  const dataSources = (metadata?.dataSources || []).filter((source) => source.section === section);
  // A recovered partial breakdown must not be presented as full coverage.
  const denominator = dataSources.length && sum < 99.5 ? 100 : sum;
  return {
    rows: rows.map((row) => ({ [labelKey]: row[labelKey], weightPct: (row.weightPct / denominator) * 100 })),
    dataSources,
  };
}

async function fetchRegionWeightsFromEtf(symbol, options = {}) {
  const value = await fetchCompositionWeights(symbol, 'regionWeightings', 'region', options);
  return options.includeSources ? value : value?.rows || null;
}

function isFundLikeGeneral(general) {
  return /ETF|FUND|ETC/.test(
    String(general?.Type || '')
      .trim()
      .toUpperCase()
  );
}

async function fetchProfileRegion(symbol, generalPayload = null) {
  const general =
    generalPayload || (await eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(symbol)}`, { filter: 'General' }));
  const countryRaw = general?.CountryName || general?.CountryISO;
  const country = typeof countryRaw === 'string' ? countryRaw.trim() : '';
  if (!country) return null;
  return countryToRegion(country);
}

async function getRegionWeightsLookthrough(symbol, cache, options = {}) {
  if (!cache.has(symbol)) {
    cache.set(
      symbol,
      (async () => {
        const general = await eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(symbol)}`, { filter: 'General' });
        if (isFundLikeGeneral(general)) {
          const etf = await fetchRegionWeightsFromEtf(symbol, {
            ...options,
            fallback: options.fallback === true,
            includeSources: true,
          });
          if (etf?.rows.length) {
            return { source: 'eodhd_world_regions', ...etf };
          }
          throw new Error('No underlying geographic region data from ETF_Data; fund domicile is not an exposure');
        }

        const profileRegion = await fetchProfileRegion(symbol, general);
        if (profileRegion) {
          return {
            source: 'profile_region',
            rows: [{ region: profileRegion, weightPct: 100 }],
          };
        }

        throw new Error('No geographic region data from ETF_Data or profile');
      })()
    );
  }
  return cache.get(symbol);
}

async function fetchSectorWeightsFromEtf(symbol, options = {}) {
  const value = await fetchCompositionWeights(symbol, 'sectorWeightings', 'sector', options);
  return options.includeSources ? value : value?.rows || null;
}

async function fetchProfileSector(symbol, generalPayload = null) {
  const general =
    generalPayload || (await eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(symbol)}`, { filter: 'General' }));
  const sectorRaw = general?.Sector;
  const sector = typeof sectorRaw === 'string' ? sectorRaw.trim() : '';
  if (!sector) return null;
  return sector;
}

async function getSectorWeightsLookthrough(symbol, cache, options = {}) {
  if (!cache.has(symbol)) {
    cache.set(
      symbol,
      (async () => {
        const general = await eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(symbol)}`, { filter: 'General' });
        if (isFundLikeGeneral(general)) {
          const etf = await fetchSectorWeightsFromEtf(symbol, {
            ...options,
            fallback: options.fallback === true,
            includeSources: true,
          });
          if (etf?.rows.length) {
            return { source: 'eodhd_sector_weights', ...etf };
          }
        }

        const profileSector = await fetchProfileSector(symbol, general);
        if (profileSector) {
          return {
            source: 'profile_sector_fallback',
            rows: [{ sector: profileSector, weightPct: 100 }],
          };
        }

        throw new Error('No sector data from ETF sector-weightings or profile');
      })()
    );
  }
  return cache.get(symbol);
}

function normalizeSymbolWeightHoldings(holdingsRaw, knownHoldings = []) {
  const knownBySymbol = new Map(
    knownHoldings.map((holding) => [
      String(holding.symbol || holding.ticker || '')
        .trim()
        .toUpperCase(),
      holding,
    ])
  );
  return normalizeWeights01(
    holdingsRaw
      .map((h) => {
        const symbol = h?.symbol ?? h?.ticker ?? null;
        const known = knownBySymbol.get(
          String(symbol || '')
            .trim()
            .toUpperCase()
        );
        const identity =
          known &&
          !(h?.isin && known.isin && String(h.isin).trim().toUpperCase() !== String(known.isin).trim().toUpperCase())
            ? known
            : h;
        return {
          symbol,
          isin: h?.isin || identity?.isin,
          fallback: classifySavedHolding({ ...identity, kind: identity?.k || identity?.kind }) !== 'non_equity',
          weight: parseFiniteNumber(h?.weight ?? h?.allocation ?? h?.weightPct),
        };
      })
      .filter((x) => x.symbol),
    (x) => x.weight
  ).map((x) => ({ symbol: x.item.symbol, weight: x.weight, isin: x.item.isin, fallback: x.item.fallback }));
}

function normalizeIsinWeightHoldings(holdingsRaw) {
  return normalizeWeights01(
    holdingsRaw
      .map((h) => ({
        isin: h?.isin ?? null,
        weight: parseFiniteNumber(h?.weight ?? h?.allocation ?? h?.weightPct),
      }))
      .filter((x) => x.isin),
    (x) => x.weight
  ).map((x) => ({ isin: String(x.item.isin).trim().toUpperCase(), weight: x.weight }));
}

function buildMembershipByUppercaseIsin(memberships) {
  const membershipByIsin = new Map();
  memberships.forEach((row) => {
    const isin = typeof row?.isin === 'string' ? row.isin.trim().toUpperCase() : '';
    if (isin && !membershipByIsin.has(isin)) {
      membershipByIsin.set(isin, row);
    }
  });
  return membershipByIsin;
}

/**
 * Calcola il lookthrough geografico del portfolio.
 * Usato da POST /api/v1/portfolio/geographic-allocation.
 * Non salva dati e non modifica il portfolio.
 */
async function buildGeographicAllocationAnalysis({ holdingsRaw, baseCurrency, knownHoldings = [] }) {
  const normHoldings = normalizeSymbolWeightHoldings(holdingsRaw, knownHoldings);
  if (!normHoldings.length) {
    return analysisError(400, {
      error: 'Not enough valid holdings. Each holding must include { symbol, weight }.',
    });
  }

  const symbolGeoCache = new Map();
  const byRegion = new Map();
  const okSymbols = [];
  const skipped = [];
  const dataSources = [];

  await Promise.all(
    normHoldings.map(async (h) => {
      try {
        const geo = await getRegionWeightsLookthrough(h.symbol, symbolGeoCache, {
          fallback: h.fallback,
          expectedIsin: h.isin,
        });
        okSymbols.push(h.symbol);
        dataSources.push(...(geo.dataSources || []));

        geo.rows.forEach((r) => {
          const contribPct = h.weight * r.weightPct;
          byRegion.set(r.region, (byRegion.get(r.region) || 0) + contribPct);
        });
      } catch (e) {
        skipped.push({
          symbol: h.symbol,
          error: e?.message || String(e),
        });
      }
    })
  );

  const regionRows = Array.from(byRegion.entries())
    .map(([region, weight]) => ({ region, weight: Number(weight.toFixed(4)) }))
    .sort((a, b) => b.weight - a.weight);

  const coveredWeight = regionRows.reduce((acc, x) => acc + x.weight, 0);

  return {
    payload: {
      asOf: new Date().toISOString(),
      ...(dataSources.length ? { dataSources } : {}),
      method: 'lookthrough_eodhd_world_regions_v1',
      baseCurrency,
      byRegion: regionRows,
      coveragePct: Number(coveredWeight.toFixed(4)),
      okSymbols,
      skipped,
    },
  };
}

/**
 * Calcola il lookthrough settoriale del portfolio.
 * Usato da POST /api/v1/portfolio/sector-allocation.
 * Non salva dati e non modifica il portfolio.
 */
async function buildSectorAllocationAnalysis({ holdingsRaw, baseCurrency, knownHoldings = [] }) {
  const normHoldings = normalizeSymbolWeightHoldings(holdingsRaw, knownHoldings);
  if (!normHoldings.length) {
    return analysisError(400, {
      error: 'Not enough valid holdings. Each holding must include { symbol, weight }.',
    });
  }

  const symbolSectorCache = new Map();
  const bySector = new Map();
  const bySource = new Map();
  const bySymbol = [];
  const okSymbols = [];
  const skipped = [];
  const dataSources = [];

  await Promise.all(
    normHoldings.map(async (h) => {
      try {
        const sec = await getSectorWeightsLookthrough(h.symbol, symbolSectorCache, {
          fallback: h.fallback,
          expectedIsin: h.isin,
        });
        okSymbols.push(h.symbol);
        dataSources.push(...(sec.dataSources || []));

        const wPct = h.weight * 100;
        const dominantRow = [...sec.rows].sort((a, b) => b.weightPct - a.weightPct)[0] || null;
        bySymbol.push({
          symbol: h.symbol,
          weight: Number(wPct.toFixed(4)),
          source: sec.source,
          dominantSector: dominantRow?.sector ?? null,
        });

        bySource.set(sec.source, (bySource.get(sec.source) || 0) + wPct);

        sec.rows.forEach((r) => {
          const contribPct = h.weight * r.weightPct;
          bySector.set(r.sector, (bySector.get(r.sector) || 0) + contribPct);
        });
      } catch (e) {
        skipped.push({
          symbol: h.symbol,
          error: e?.message || String(e),
        });
      }
    })
  );

  const sectorRows = Array.from(bySector.entries())
    .map(([sector, weight]) => ({ sector, weight: Number(weight.toFixed(4)) }))
    .sort((a, b) => b.weight - a.weight);

  const sourceRows = Array.from(bySource.entries())
    .map(([source, weight]) => ({ source, weight: Number(weight.toFixed(4)) }))
    .sort((a, b) => b.weight - a.weight);

  bySymbol.sort((a, b) => b.weight - a.weight);

  return {
    payload: {
      asOf: new Date().toISOString(),
      ...(dataSources.length ? { dataSources } : {}),
      method: 'lookthrough_etf_sector_weightings_v1',
      baseCurrency,
      bySector: sectorRows,
      bySymbol,
      bySource: sourceRows,
      coveragePct: Number(sectorRows.reduce((acc, x) => acc + x.weight, 0).toFixed(4)),
      okSymbols,
      skipped,
    },
  };
}

/**
 * Calcola bucket e copertura di liquidita' del portfolio.
 * Usato da POST /api/v1/portfolio/liquidity-analysis.
 * Non salva dati e non modifica il portfolio.
 */
async function buildLiquidityAnalysis({ holdingsRaw, baseCurrency }) {
  const normHoldings = normalizeSymbolWeightHoldings(holdingsRaw);
  if (!normHoldings.length) {
    return analysisError(400, {
      error: 'Not enough valid holdings. Each holding must include { symbol, weight }.',
    });
  }

  const snapshotCache = new Map();
  const symbolRows = [];
  const bucketMap = new Map();
  const okSymbols = [];
  const skipped = [];

  await Promise.all(
    normHoldings.map(async (h) => {
      try {
        if (!snapshotCache.has(h.symbol)) {
          snapshotCache.set(h.symbol, fetchLiquiditySnapshot(h.symbol));
        }
        const snap = await snapshotCache.get(h.symbol);

        if (!snap || !snap.bucket) {
          throw new Error('No liquidity bucket from profile data');
        }

        okSymbols.push(h.symbol);

        const wPct = h.weight * 100;
        symbolRows.push({
          symbol: h.symbol,
          weight: Number(wPct.toFixed(4)),
          bucket: snap.bucket,
          averageVolume: snap.averageVolume,
          volume: snap.volume,
          price: snap.price,
          currency: snap.currency,
          averageDailyTurnover: snap.averageDailyTurnover,
        });

        const prev = bucketMap.get(snap.bucket) || { weight: 0, holdings: 0 };
        prev.weight += wPct;
        prev.holdings += 1;
        bucketMap.set(snap.bucket, prev);
      } catch (e) {
        skipped.push({
          symbol: h.symbol,
          error: e?.message || String(e),
        });
      }
    })
  );

  const bucketOrder = ['High Liquidity', 'Medium Liquidity', 'Low Liquidity'];
  const byBucket = bucketOrder
    .map((bucket) => {
      const row = bucketMap.get(bucket);
      if (!row) return null;
      return {
        bucket,
        weight: Number(row.weight.toFixed(4)),
        holdings: row.holdings,
      };
    })
    .filter(Boolean);

  symbolRows.sort((a, b) => b.weight - a.weight);

  return {
    payload: {
      asOf: new Date().toISOString(),
      method: 'profile_avg_turnover_bucket_v1',
      baseCurrency,
      byBucket,
      bySymbol: symbolRows,
      coveragePct: Number(byBucket.reduce((acc, x) => acc + x.weight, 0).toFixed(4)),
      okSymbols,
      skipped,
      thresholds: {
        highMinAverageDailyTurnover: 20_000_000,
        mediumMinAverageDailyTurnover: 2_000_000,
      },
    },
  };
}

/**
 * Calcola esposizione ai fattori d'investimento usando universe membership/provider fallback.
 * Usato da POST /api/v1/portfolio/investment-factors.
 * Non salva dati e non modifica il portfolio.
 */
async function buildInvestmentFactorsAnalysis({
  db,
  holdingsRaw,
  setId,
  taxonomyId,
  resolveClassicUniverseMembershipFilter,
  resolvePortfolioAssetMap,
}) {
  const normHoldings = normalizeIsinWeightHoldings(holdingsRaw);
  if (!normHoldings.length) {
    return analysisError(400, {
      error: 'Not enough valid holdings. Each holding must include { isin, weight }.',
    });
  }

  const taxonomyDoc = await findUniverseTaxonomy(db, taxonomyId, {
    projection: { _id: 1, investmentFactorsModel: 1, categories: 1 },
  });

  if (!taxonomyDoc) {
    return analysisError(500, {
      error: `Universe taxonomy not found: ${taxonomyId}`,
    });
  }

  const categoryById = buildInvestmentFactorCategoryMap(taxonomyDoc);
  const uniqueIsins = [...new Set(normHoldings.map((h) => h.isin))];

  const memberships = await db
    .collection('universe_memberships')
    .find(
      {
        isin: { $in: uniqueIsins },
        setId,
        taxonomyId,
        ...(await resolveClassicUniverseMembershipFilter(db)),
      },
      { projection: { _id: 0, isin: 1, categoryId: 1 } }
    )
    .toArray();

  const membershipByIsin = buildMembershipByUppercaseIsin(memberships);
  const assetByIsin = await resolvePortfolioAssetMap(uniqueIsins, {
    db,
    holdings: holdingsRaw,
    validateHistory: false,
    includeFundDetails: true,
    logExternal: false,
    traceId: 'investment-factors',
  });

  const factorTotals = {};
  INVESTMENT_FACTOR_META.forEach((factor) => {
    factorTotals[factor.key] = 0;
  });

  const skipped = [];
  let coverage01 = 0;

  normHoldings.forEach((holding) => {
    const membership = membershipByIsin.get(holding.isin);
    const asset = assetByIsin.get(holding.isin) || null;
    const categoryId =
      (typeof membership?.categoryId === 'string' && membership.categoryId.trim()) ||
      (typeof asset?.categoryId === 'string' && asset.categoryId.trim()) ||
      '';
    const categoryFactors =
      (categoryId ? categoryById.get(categoryId) || null : null) ||
      (asset?.investmentFactors && typeof asset.investmentFactors === 'object' ? asset.investmentFactors : null) ||
      fallbackInvestmentFactorsForCategory({ assetClass: asset?.assetClass || null });
    if (!categoryFactors) {
      skipped.push({
        isin: holding.isin,
        ...(asset?.symbol ? { symbol: asset.symbol } : {}),
        ...(categoryId ? { categoryId } : {}),
        error: 'Investment factors not found for category or provider classification.',
      });
      return;
    }

    coverage01 += holding.weight;

    INVESTMENT_FACTOR_META.forEach((factor) => {
      const raw = Number(categoryFactors[factor.key]);
      if (Number.isFinite(raw) && raw > 0) {
        factorTotals[factor.key] += holding.weight * raw;
      }
    });
  });

  const factorTotal = INVESTMENT_FACTOR_META.reduce((acc, factor) => acc + factorTotals[factor.key], 0);
  const factors = INVESTMENT_FACTOR_META.map((factor) => {
    const pct = factorTotal > 0 ? (factorTotals[factor.key] / factorTotal) * 100 : 0;
    return {
      key: factor.key,
      label: factor.label,
      weight: Number(pct.toFixed(2)),
    };
  });

  return {
    payload: {
      asOf: new Date().toISOString(),
      model: taxonomyDoc.investmentFactorsModel || 'v1_category_profile_5f',
      factors,
      coveragePct: Number((coverage01 * 100).toFixed(4)),
      matchedHoldings: normHoldings.length - skipped.length,
      skipped,
    },
  };
}

/**
 * Calcola esposizione macroeconomica usando universe membership/provider fallback.
 * Usato da POST /api/v1/portfolio/macroeconomic-exposure.
 * Non salva dati e non modifica il portfolio.
 */
async function buildMacroeconomicExposureAnalysis({
  db,
  doc,
  holdingsRaw,
  setId,
  taxonomyId,
  resolveClassicUniverseMembershipFilter,
  resolvePortfolioAssetMap,
}) {
  const isinLookup = buildHoldingIsinLookup(doc);
  const normHoldings = normalizeWeights01(
    holdingsRaw
      .map((h) => {
        const symbolRaw = h?.symbol ?? h?.ticker;
        const symbol = normalizeSymbol(symbolRaw);
        const explicitIsin = normalizeIsin(h?.isin);
        const isin = explicitIsin || (symbol ? isinLookup.get(symbol) || null : null);

        return {
          isin,
          symbol,
          weight: parseFiniteNumber(h?.weight ?? h?.allocation ?? h?.weightPct),
        };
      })
      .filter((x) => x.isin),
    (x) => x.weight
  ).map((x) => ({ isin: x.item.isin, symbol: x.item.symbol, weight: x.weight }));

  if (!normHoldings.length) {
    return analysisError(400, {
      error: 'Not enough valid holdings. Each holding must include { symbol|isin, weight }.',
    });
  }

  const taxonomyDoc = await findUniverseTaxonomy(db, taxonomyId, {
    projection: { _id: 1, macroeconomicExposureModel: 1, categories: 1 },
  });

  if (!taxonomyDoc) {
    return analysisError(500, {
      error: `Universe taxonomy not found: ${taxonomyId}`,
    });
  }

  const categoryById = buildMacroExposureCategoryMap(taxonomyDoc);
  const uniqueIsins = [...new Set(normHoldings.map((h) => h.isin))];

  const memberships = await db
    .collection('universe_memberships')
    .find(
      {
        isin: { $in: uniqueIsins },
        setId,
        taxonomyId,
        ...(await resolveClassicUniverseMembershipFilter(db)),
      },
      { projection: { _id: 0, isin: 1, categoryId: 1 } }
    )
    .toArray();

  const membershipByIsin = new Map();
  memberships.forEach((row) => {
    if (row?.isin && !membershipByIsin.has(row.isin)) {
      membershipByIsin.set(row.isin, row);
    }
  });
  const assetByIsin = await resolvePortfolioAssetMap(uniqueIsins, {
    db,
    holdings: normHoldings,
    validateHistory: false,
    includeFundDetails: true,
    logExternal: false,
    traceId: 'macroeconomic-exposure',
  });

  const exposureTotals = {};
  MACRO_EXPOSURE_META.forEach((bucket) => {
    exposureTotals[bucket.key] = 0;
  });

  const skipped = [];
  let coverage01 = 0;

  normHoldings.forEach((holding) => {
    const membership = membershipByIsin.get(holding.isin);
    const asset = assetByIsin.get(holding.isin) || null;
    const categoryId =
      (typeof membership?.categoryId === 'string' && membership.categoryId.trim()) ||
      (typeof asset?.categoryId === 'string' && asset.categoryId.trim()) ||
      '';
    const categoryExposure =
      (categoryId ? categoryById.get(categoryId) || null : null) ||
      fallbackMacroExposureForCategory({ assetClass: asset?.assetClass || null });
    if (!categoryId && !categoryExposure) {
      skipped.push({
        isin: holding.isin,
        symbol: holding.symbol || undefined,
        error: 'Universe membership not found and provider classification unavailable.',
      });
      return;
    }

    if (!categoryExposure) {
      skipped.push({
        isin: holding.isin,
        symbol: holding.symbol || undefined,
        categoryId,
        error: 'Macroeconomic exposure not found for category.',
      });
      return;
    }

    coverage01 += holding.weight;

    MACRO_EXPOSURE_META.forEach((bucket) => {
      const raw = Number(categoryExposure[bucket.key]);
      if (Number.isFinite(raw) && raw > 0) {
        exposureTotals[bucket.key] += holding.weight * raw;
      }
    });
  });

  const exposureTotal = MACRO_EXPOSURE_META.reduce((acc, bucket) => acc + exposureTotals[bucket.key], 0);
  const exposures = MACRO_EXPOSURE_META.map((bucket) => {
    const pct = exposureTotal > 0 ? (exposureTotals[bucket.key] / exposureTotal) * 100 : 0;
    return {
      key: bucket.key,
      label: bucket.label,
      weight: Number(pct.toFixed(2)),
    };
  });

  return {
    payload: {
      asOf: new Date().toISOString(),
      model: taxonomyDoc.macroeconomicExposureModel || DEFAULT_MACRO_EXPOSURE_MODEL,
      exposures,
      coveragePct: Number((coverage01 * 100).toFixed(4)),
      matchedHoldings: normHoldings.length - skipped.length,
      skipped,
    },
  };
}

module.exports = {
  INVESTMENT_FACTOR_META,
  MACRO_EXPOSURE_META,
  buildGeographicAllocationAnalysis,
  buildHoldingIsinLookup,
  buildInvestmentFactorCategoryMap,
  buildInvestmentFactorsAnalysis,
  buildLiquidityAnalysis,
  buildMacroeconomicExposureAnalysis,
  buildMacroExposureCategoryMap,
  buildSectorAllocationAnalysis,
  countryToRegion,
  fallbackInvestmentFactorsForCategory,
  fallbackMacroExposureForCategory,
  fetchRegionWeightsFromEtf,
  fetchLiquiditySnapshot,
  fetchProfileRegion,
  fetchProfileSector,
  fetchSectorWeightsFromEtf,
  getRegionWeightsLookthrough,
  getSectorWeightsLookthrough,
  liquidityBucketFromAdv,
  normalizeWeights01,
  parseFiniteNumber,
  parsePercentLike,
};
