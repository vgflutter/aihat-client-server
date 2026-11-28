const crypto = require('crypto');
const {
  getEffectivePortfolioHoldingRangeForInput,
  getPortfolioHoldingRangeForInput,
  getMinExecutableRowsForInput,
} = require('../utils/portfolioHoldingRange');
const { getEodFxRate, resolveUniverseEodPriceMap } = require('../utils/portfolioOperationalPricing');
const { calculateMinimumWholeShareWeight } = require('../utils/portfolioWholeShareWeight');

const EXECUTABLE_UNIVERSE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }

  return `{${Object.entries(value)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`)
    .join(',')}}`;
}

function hashStableValue(value) {
  return crypto.createHash('sha256').update(stableStringify(value)).digest('hex');
}

function roundMoney(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Number(amount.toFixed(2)) : null;
}

function normalizeRiskProfileValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value <= 20) return 'conservative';
    if (value <= 80) return 'balanced';
    return 'aggressive';
  }

  if (typeof value !== 'string') return null;

  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;

  if (['conservative', 'low', 'cautious', 'defensive'].includes(normalized)) {
    return 'conservative';
  }
  if (['balanced', 'medium', 'moderate', 'mid', 'neutral'].includes(normalized)) {
    return 'balanced';
  }
  if (['aggressive', 'high', 'dynamic', 'growth'].includes(normalized)) {
    return 'aggressive';
  }

  return null;
}

async function mapWithConcurrency(items, limit, iteratorFn) {
  const rows = Array.isArray(items) ? items : [];
  const concurrency = Math.max(1, Number(limit) || 1);
  const results = new Array(rows.length);
  let cursor = 0;

  async function worker() {
    const index = cursor;
    cursor += 1;

    if (index >= rows.length) return;

    results[index] = await iteratorFn(rows[index], index);
    return worker();
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, () => worker()));

  return results;
}

function getExecutableUniverseCache(app) {
  const locals = app?.locals;
  if (!locals) return null;
  if (!locals.executableUniverseCache) locals.executableUniverseCache = new Map();
  return locals.executableUniverseCache;
}

function buildExecutableUniverseCacheKey(universe, baseCurrency) {
  const rows = Array.isArray(universe) ? universe : [];
  return hashStableValue({
    baseCurrency,
    universe: rows.map((row) => ({
      i: typeof row?.i === 'string' ? row.i.trim().toUpperCase() : null,
      k: typeof row?.k === 'string' ? row.k.trim() : null,
      l: typeof row?.l === 'string' ? row.l.trim() : null,
    })),
  });
}

function shouldKeepExecutableUniverseRow(row, amount) {
  const budget = Number(amount);
  const oneShareBase = Number(row?.oneShareBase);
  if (!Number.isFinite(budget) || budget <= 0) return false;
  if (!Number.isFinite(oneShareBase) || oneShareBase <= 0) return false;
  if (oneShareBase > budget) return false;

  return true;
}

function isCryptoLikeUniverseRow(row) {
  const item = row?.item && typeof row.item === 'object' ? row.item : {};
  const text = [row?.symbol, row?.isin, item?.i, item?.k, item?.l, item?.d, item?.c, item?.cat, item?.categoryId]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return /\bbitcoin\b|\bbtc\b|\bibtc\b|\bcrypto\b|\bblockchain\b|\bcoinshares\b/.test(text);
}

function shouldKeepRiskCompatibleUniverseRow(row, portfolioInput) {
  const risk = normalizeRiskProfileValue(portfolioInput?.risk);
  const item = row?.item && typeof row.item === 'object' ? row.item : {};
  const kind = typeof item?.k === 'string' ? item.k.trim().toUpperCase() : '';
  const riskBucket = Number(item?.x);

  if (risk === 'conservative') {
    if (isCryptoLikeUniverseRow(row)) return false;
    if (kind === 'STOCK') return false;
    if (Number.isFinite(riskBucket) && riskBucket > 3) return false;
  }

  if (risk === 'balanced') {
    if (isCryptoLikeUniverseRow(row)) return false;
    if (Number.isFinite(riskBucket) && riskBucket > 4) return false;
  }

  return true;
}

function shouldAlwaysExcludeForRisk(row, portfolioInput) {
  const risk = normalizeRiskProfileValue(portfolioInput?.risk);

  if (risk === 'conservative' || risk === 'balanced') {
    return isCryptoLikeUniverseRow(row);
  }

  return false;
}

function compactExecutableUniverseRow(row, amount) {
  const budget = Number(amount);
  const oneShareBase = Number(row?.oneShareBase);
  const minimumWeight = calculateMinimumWholeShareWeight({ oneShareBase, budget });

  return {
    ...row.item,
    p: roundMoney(oneShareBase),
    mw: minimumWeight.integerPct,
    mwRaw: minimumWeight.rawPct,
  };
}

function logExecutableUniverse(requestLogger, traceId, stats) {
  if (!requestLogger || typeof requestLogger.info !== 'function') return;
  requestLogger.info('[%s] executable-universe %s', traceId || 'portfolio', JSON.stringify(stats));
}

/**
 * Risolve simboli/prezzi dell'universo compatto e converte il costo di una quota nella base currency.
 */
async function getPricedUniverseRowsForBaseCurrency({ app, universe, baseCurrency }) {
  const rows = Array.isArray(universe) ? universe : [];
  const normalizedBaseCurrency =
    typeof baseCurrency === 'string' && baseCurrency.trim() ? baseCurrency.trim().toUpperCase() : '';
  if (!rows.length || !/^[A-Z]{3}$/.test(normalizedBaseCurrency)) return [];

  const cache = getExecutableUniverseCache(app);
  const cacheKey = buildExecutableUniverseCacheKey(rows, normalizedBaseCurrency);
  const cached = cache?.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < EXECUTABLE_UNIVERSE_CACHE_TTL_MS) {
    if (Array.isArray(cached.rows) && cached.rows.length > 0) {
      return cached.rows;
    }
    cache?.delete(cacheKey);
  }

  const isins = rows.map((row) => (typeof row?.i === 'string' ? row.i.trim().toUpperCase() : null)).filter(Boolean);
  const marketDataByIsin = await resolveUniverseEodPriceMap(isins, {
    concurrency: 6,
    db: app?.locals?.db || null,
  });
  const fxCache = {};

  const pricedRows = await mapWithConcurrency(rows, 6, async (item) => {
    const isin = typeof item?.i === 'string' ? item.i.trim().toUpperCase() : '';
    if (!isin) return null;

    const marketData = marketDataByIsin.get(isin) || null;
    const symbol = marketData?.symbol || null;
    if (!symbol) return null;

    const price = Number(marketData?.price);
    const priceCcy =
      typeof marketData?.currency === 'string' && marketData.currency.trim() ? marketData.currency.trim().toUpperCase() : '';
    if (!Number.isFinite(price) || price <= 0 || !priceCcy) return null;

    try {
      const fx = await getEodFxRate(priceCcy, normalizedBaseCurrency, fxCache);
      const oneShareBase = price * fx.rate;
      if (!Number.isFinite(oneShareBase) || oneShareBase <= 0) return null;

      return {
        item,
        isin,
        symbol,
        price,
        priceCcy,
        oneShareBase,
      };
    } catch {
      return null;
    }
  });

  const cleanRows = pricedRows.filter(Boolean);
  if (cleanRows.length > 0) {
    cache?.set(cacheKey, {
      createdAt: Date.now(),
      rows: cleanRows,
    });
  } else {
    cache?.delete(cacheKey);
  }

  return cleanRows;
}

/**
 * Prepara l'universo eseguibile per generate/import/rebalance.
 * `p` = prezzo approssimativo di una quota in base currency.
 * `mw` = peso minimo percentuale per comprare almeno una quota intera.
 * Non applica proposalPolicy: produce solo candidate rows utilizzabili dai prompt.
 */
async function getExecutableUniverseForPrompt({
  app,
  universe,
  baseCurrency,
  amount,
  portfolioInput,
  riskProfileResult,
  traceId,
  contextLabel,
  logger: requestLogger,
}) {
  const budget = Number(amount);
  const originalRows = Array.isArray(universe) ? universe : [];
  const holdingRange = getPortfolioHoldingRangeForInput(portfolioInput || { amount: budget });
  const effectiveHoldingRange = getEffectivePortfolioHoldingRangeForInput(portfolioInput || { amount: budget }, {
    riskProfileResult,
  });

  if (!originalRows.length || !Number.isFinite(budget) || budget <= 0) {
    return {
      universe: originalRows,
      stats: {
        originalCount: originalRows.length,
        pricedCount: 0,
        executableCount: originalRows.length,
        skipped: true,
        holdingRange: holdingRange.schemaLabel,
        baseHoldingRange: holdingRange.schemaLabel,
        effectiveHoldingRange: effectiveHoldingRange.schemaLabel,
      },
    };
  }

  const pricedRows = await getPricedUniverseRowsForBaseCurrency({
    app,
    universe: originalRows,
    baseCurrency,
  });
  const executableRows = pricedRows.filter((row) => shouldKeepExecutableUniverseRow(row, budget));
  const minRequiredRows = getMinExecutableRowsForInput(portfolioInput || { amount: budget });
  const guardedRows = executableRows.filter((row) => !shouldAlwaysExcludeForRisk(row, portfolioInput || {}));
  const riskCompatibleRows = executableRows.filter((row) => shouldKeepRiskCompatibleUniverseRow(row, portfolioInput || {}));
  let rowsForPrompt = executableRows;

  if (riskCompatibleRows.length >= minRequiredRows) {
    rowsForPrompt = riskCompatibleRows;
  } else if (guardedRows.length >= minRequiredRows) {
    rowsForPrompt = guardedRows;
  } else if (riskCompatibleRows.length) {
    rowsForPrompt = riskCompatibleRows;
  } else if (guardedRows.length) {
    rowsForPrompt = guardedRows;
  }

  const compactRows = rowsForPrompt.map((row) => compactExecutableUniverseRow(row, budget));
  const stats = {
    originalCount: originalRows.length,
    pricedCount: pricedRows.length,
    executableCount: executableRows.length,
    guardedCount: guardedRows.length,
    riskCompatibleCount: riskCompatibleRows.length,
    preShapingCandidateCount: compactRows.length,
    amount: roundMoney(budget),
    baseCurrency,
    holdingRange: holdingRange.schemaLabel,
    baseHoldingRange: holdingRange.schemaLabel,
    effectiveHoldingRange: effectiveHoldingRange.schemaLabel,
    risk: normalizeRiskProfileValue(portfolioInput?.risk),
    contextLabel,
  };

  logExecutableUniverse(requestLogger, traceId, stats);

  if (pricedRows.length === 0) {
    return {
      universe: [],
      stats,
      error: {
        status: 503,
        payload: {
          error: 'PORTFOLIO_MARKET_DATA_UNAVAILABLE',
          message: 'Market data is temporarily unavailable for the investable universe.',
          baseCurrency,
          amount: roundMoney(budget),
          pricedCount: 0,
        },
      },
    };
  }

  if (compactRows.length < minRequiredRows) {
    return {
      universe: compactRows,
      stats,
      error: {
        status: 422,
        payload: {
          error: 'PORTFOLIO_EXECUTABLE_UNIVERSE_TOO_SMALL',
          message:
            'Not enough investable-universe instruments can be bought with the provided amount and whole-share constraints.',
          baseCurrency,
          amount: roundMoney(budget),
          executableCount: compactRows.length,
          requiredCount: minRequiredRows,
        },
      },
    };
  }

  return {
    universe: compactRows,
    stats,
  };
}

module.exports = {
  getPricedUniverseRowsForBaseCurrency,
  getExecutableUniverseForPrompt,
};
