const { getPortfolioSnapshotSince, getPortfolioSeries } = require('../utils/historyPerformance');
const {
  computeWalletSnapshot,
  fxRateToBase: defaultFxRateToBase,
  getFxRate: defaultGetFxRate,
} = require('../utils/walletPerformance');
const {
  normalizeQuoteUnit: defaultNormalizeQuoteUnit,
  symbolToSnapshot: defaultSymbolToSnapshot,
} = require('../utils/marketSnapshot');

let marketDataResolver = null;

function getDefaultResolvePortfolioAssetMap() {
  if (!marketDataResolver) {
    // Lazy load keeps shape/debug scripts free from config/env requirements.
    // eslint-disable-next-line global-require
    marketDataResolver = require('../utils/marketDataResolver');
  }

  return marketDataResolver.resolvePortfolioAssetMap;
}

/**
 * Calcola la performance corrente del portfolio.
 * Usato da GET /api/v1/portfolio/performance.
 * Non salva dati e non modifica il portfolio.
 */
async function buildCurrentPortfolioPerformance({
  doc,
  now = new Date(),
  symbolToSnapshot = defaultSymbolToSnapshot,
  fxRateToBase = defaultFxRateToBase,
}) {
  return computeWalletSnapshot({
    doc,
    now,
    symbolToSnapshot: (symbol) => symbolToSnapshot(symbol, { traceId: 'portfolio-performance', now }),
    fxRateToBase,
  });
}

function normalizePerformanceCurrency(value) {
  const currency = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(currency) ? currency : null;
}

/**
 * Converte uno snapshot corrente gia' calcolato nella valuta richiesta.
 * La percentuale non cambia; vengono convertiti soltanto gli importi monetari.
 */
async function convertCurrentPortfolioPerformanceBase({ performance, targetBase, getFxRate, fxCache = {} }) {
  const sourceBase = normalizePerformanceCurrency(performance?.base);
  const normalizedTarget = normalizePerformanceCurrency(targetBase);
  if (!sourceBase || !normalizedTarget || sourceBase === normalizedTarget || !performance?.wallet) {
    return performance;
  }

  const fxResult = await getFxRate(sourceBase, normalizedTarget, fxCache);
  const rate = typeof fxResult === 'number' ? fxResult : fxResult?.rate;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    const error = new Error(`FX not available for ${sourceBase}_${normalizedTarget}`);
    error.code = 'PORTFOLIO_DASHBOARD_FX_UNAVAILABLE';
    throw error;
  }

  const convertAmount = (value) => (typeof value === 'number' && Number.isFinite(value) ? value * rate : value);
  const wallet = {
    ...performance.wallet,
    budgetBase: convertAmount(performance.wallet.budgetBase),
    thenBase: convertAmount(performance.wallet.thenBase),
    nowBase: convertAmount(performance.wallet.nowBase),
    cashRoundingBase: convertAmount(performance.wallet.cashRoundingBase),
  };

  return {
    ...performance,
    base: normalizedTarget,
    wallet,
    ...(Array.isArray(performance.items)
      ? {
          items: performance.items.map((item) => ({
            ...item,
            thenBase: convertAmount(item.thenBase),
            nowBase: convertAmount(item.nowBase),
          })),
        }
      : {}),
    dataMethod:
      performance.dataMethod && typeof performance.dataMethod === 'object'
        ? { ...performance.dataMethod, baseCurrency: normalizedTarget }
        : performance.dataMethod,
  };
}

/**
 * Calcola snapshot storico performance da una data iniziale.
 * Usato da GET /api/v1/portfolio/performance/snapshot.
 * Non salva dati e non modifica il portfolio.
 */
async function buildPortfolioPerformanceSnapshot({ doc, startDate }) {
  return getPortfolioSnapshotSince({ doc, startDate });
}

/**
 * Calcola la serie storica performance per range/mode richiesti.
 * Usato da GET /api/v1/portfolio/performance/series.
 * Non salva dati e non modifica il portfolio.
 */
async function buildPortfolioPerformanceSeries({ doc, range, mode }) {
  return getPortfolioSeries({ doc, range, mode });
}

function getMissingSymbolIsins(holdings) {
  return (Array.isArray(holdings) ? holdings : [])
    .filter((h) => !(typeof h?.symbol === 'string' && h.symbol.trim()) && typeof h?.isin === 'string' && h.isin.trim())
    .map((h) => h.isin.trim().toUpperCase());
}

function resolvePerformanceAssetSymbol(holding, fallbackAsset) {
  if (typeof holding?.symbol === 'string' && holding.symbol.trim()) {
    return holding.symbol.trim().toUpperCase();
  }

  return fallbackAsset?.symbol || null;
}

function buildPerformanceAssetRow({
  holding,
  fallbackAsset,
  snapNow,
  nowIso,
  normalizeQuoteUnit = defaultNormalizeQuoteUnit,
}) {
  const symbol = resolvePerformanceAssetSymbol(holding, fallbackAsset);
  const pxThen = holding?.m?.px ?? null;
  const ccyThen = holding?.m?.ccy ?? null;

  const { px: pxNow, ccy: ccyNow } = normalizeQuoteUnit(snapNow?.px, snapNow?.ccy);

  const retPctLocal =
    typeof pxThen === 'number' && typeof pxNow === 'number' && pxThen !== 0 ? (pxNow / pxThen - 1) * 100 : null;

  return {
    isin: holding?.isin ?? null,
    name: holding?.name ?? null,
    weight: typeof holding?.weight === 'number' ? holding.weight : null,
    symbol,
    then: { px: pxThen, ccy: ccyThen, asOf: holding?.m?.asOf ?? null },
    now: { px: pxNow, ccy: ccyNow, asOf: nowIso },
    retPctLocal,
  };
}

/**
 * Calcola performance locale per singolo asset usando snapshot correnti.
 * Usato da GET /api/v1/portfolio/performance/assets.
 * Non salva dati e non modifica il portfolio.
 */
async function buildPortfolioAssetsPerformance({
  db,
  doc,
  now = new Date(),
  resolvePortfolioAssetMap = getDefaultResolvePortfolioAssetMap(),
  symbolToSnapshot = defaultSymbolToSnapshot,
  normalizeQuoteUnit = defaultNormalizeQuoteUnit,
  fxRateToBase = defaultFxRateToBase,
  getFxRate = defaultGetFxRate,
  targetBase = null,
}) {
  const holdings = doc?.result?.holdings ?? [];
  const nowIso = now.toISOString();
  const isinsMissingSymbol = getMissingSymbolIsins(holdings);
  const fallbackAssetByIsin = isinsMissingSymbol.length
    ? await resolvePortfolioAssetMap(isinsMissingSymbol, {
        db,
        validateHistory: false,
        includeFundDetails: false,
        logExternal: false,
        traceId: 'performance-assets',
      })
    : new Map();

  const items = await Promise.all(
    holdings.map(async (h) => {
      const isin = typeof h?.isin === 'string' && h.isin.trim() ? h.isin.trim().toUpperCase() : null;
      const fallbackAsset = isin ? fallbackAssetByIsin.get(isin) || null : null;
      const symbol = resolvePerformanceAssetSymbol(h, fallbackAsset);
      const snapNow = symbol ? await symbolToSnapshot(symbol, { isin, traceId: 'portfolio-performance-assets', now }) : null;

      return buildPerformanceAssetRow({
        holding: h,
        fallbackAsset,
        snapNow,
        nowIso,
        normalizeQuoteUnit,
      });
    })
  );

  // Legacy documents can still expose local quotes without an authoritative
  // portfolio currency. Do not let the optional valuation remove those rows.
  const sourceBase = typeof doc?.portfolioInput?.baseCurrency === 'string' ? doc.portfolioInput.baseCurrency.trim() : '';
  if (!sourceBase) {
    const warnings = ['Position values unavailable: missing portfolioInput.baseCurrency.'];
    return {
      asOf: nowIso,
      base: null,
      items: items.map((item) => ({ ...item, valuation: null })),
      dataMethod: {
        mode: 'real',
        source: 'provider_quotes',
        fxIncluded: false,
        baseCurrency: null,
        coverage: 0,
        limitations: warnings,
      },
      warnings,
      updatedAt: doc?.updatedAt ?? null,
      createdAt: doc?.createdAt ?? null,
    };
  }

  // Reuse the wallet's quantity/cash/FX accounting and the quotes already fetched
  // above. Target allocation weights are not current position values.
  const snapshots = new Map(items.filter((item) => item.symbol).map((item) => [item.symbol, item.now]));
  const currentPerformance = await computeWalletSnapshot({
    doc: {
      ...doc,
      result: {
        ...doc.result,
        holdings: holdings.map((holding, index) => ({
          ...holding,
          symbol: items[index].symbol,
        })),
      },
    },
    now,
    symbolToSnapshot: async (symbol) => snapshots.get(symbol) || null,
    fxRateToBase,
  });
  const valuation = await convertCurrentPortfolioPerformanceBase({
    performance: currentPerformance,
    targetBase,
    getFxRate,
  });
  const valueByIsin = new Map((valuation.items || []).map((item) => [item.isin, item]));

  return {
    asOf: nowIso,
    base: valuation.base,
    items: items.map((item) => ({
      ...item,
      valuation: valueByIsin.has(item.isin) ? { base: valuation.base, ...valueByIsin.get(item.isin) } : null,
    })),
    dataMethod: valuation.dataMethod,
    warnings: valuation.warnings,
    updatedAt: doc?.updatedAt ?? null,
    createdAt: doc?.createdAt ?? null,
  };
}

module.exports = {
  buildCurrentPortfolioPerformance,
  convertCurrentPortfolioPerformanceBase,
  buildPerformanceAssetRow,
  buildPortfolioAssetsPerformance,
  buildPortfolioPerformanceSeries,
  buildPortfolioPerformanceSnapshot,
  getMissingSymbolIsins,
  resolvePerformanceAssetSymbol,
};
