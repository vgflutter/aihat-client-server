// src/utils/portfolioVolatility.js
const { eodhdGet } = require('./eodhdClient');
const { isAmbiguousQuoteUnitRatio } = require('./historicalPriceIntegrity');

const VOLATILITY_ERROR_CODES = Object.freeze({
  MIN_HOLDINGS_REQUIRED: 'PORTFOLIO_VOLATILITY_MIN_HOLDINGS_REQUIRED',
  INVALID_HOLDINGS: 'PORTFOLIO_VOLATILITY_INVALID_HOLDINGS',
  INSUFFICIENT_HISTORY: 'PORTFOLIO_VOLATILITY_INSUFFICIENT_HISTORY',
  INCOHERENT_HISTORY: 'PORTFOLIO_VOLATILITY_INCOHERENT_HISTORY',
  PROVIDER_UNAVAILABLE: 'PORTFOLIO_VOLATILITY_PROVIDER_UNAVAILABLE',
  MIXED_DATA_ISSUE: 'PORTFOLIO_VOLATILITY_MIXED_DATA_ISSUE',
  DATA_UNAVAILABLE: 'PORTFOLIO_VOLATILITY_DATA_UNAVAILABLE',
});
const VOLATILITY_ERROR_CODE_SET = new Set(Object.values(VOLATILITY_ERROR_CODES));

function createVolatilityError(code, message, details = {}) {
  const error = new Error(message);
  error.code = code;
  error.details = { ...details, reasonCode: code };
  return error;
}

function readUpstreamStatus(error) {
  const candidates = [error?.status, error?.statusCode, error?.response?.status, error?.cause?.status];
  const found = candidates.map(Number).find((value) => Number.isInteger(value) && value >= 100 && value <= 599);
  return found || null;
}

function isProviderUnavailablePayload(value) {
  let text = '';
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value);
  } catch (_error) {
    return false;
  }
  return /premium query|subscription|upgrade your plan|rate limit|too many requests|provider unavailable/i.test(text);
}

function isClearlyProviderUnavailableError(error) {
  const status = readUpstreamStatus(error);
  if ([401, 402, 403, 408, 425, 429].includes(status) || status >= 500) return true;
  if (/^(ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)/i.test(String(error?.code || ''))) return true;
  return /missing EODHD_API_TOKEN|network error|socket hang up/i.test(String(error?.message || ''));
}

function readVolatilityErrorCode(error) {
  return VOLATILITY_ERROR_CODE_SET.has(error?.code) ? error.code : VOLATILITY_ERROR_CODES.DATA_UNAVAILABLE;
}

function toProviderUnavailableError(error, { endpoint }) {
  return createVolatilityError(
    VOLATILITY_ERROR_CODES.PROVIDER_UNAVAILABLE,
    'Market data provider is unavailable for portfolio volatility.',
    {
      endpoint,
      upstreamStatus: readUpstreamStatus(error),
      providerCode: error?.response?.data?.error?.code || error?.code || null,
    }
  );
}

function normalizeCurrency(ccy) {
  const raw = String(ccy || '').trim();
  if (!raw) return null;
  const up = raw.toUpperCase();
  // LSE instruments can be quoted in GBp/GBX; normalize to GBP.
  if (raw === 'GBp' || up === 'GBX') return 'GBP';
  return up;
}

function withPromiseCache(cache, key, loader) {
  if (!cache) return Promise.resolve().then(loader);
  if (cache.has(key)) return cache.get(key);

  const p = Promise.resolve().then(loader);
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  return p;
}

function normalizeWeights(items) {
  const w = items.map((x) => (typeof x.weight === 'number' ? x.weight : null));
  if (w.some((x) => x == null || !Number.isFinite(x))) return null;

  const ww = w.map((x) => x);
  const sum = ww.reduce((total, value) => total + value, 0);
  if (sum <= 0) return null;
  return ww.map((x) => x / sum);
}

function avg(arr) {
  if (!arr.length) return null;
  let s = 0;
  for (const x of arr) s += x;
  return s / arr.length;
}

function sampleStd(arr) {
  if (!Array.isArray(arr) || arr.length < 2) return null;
  const m = avg(arr);
  if (m == null) return null;

  let ss = 0;
  for (const x of arr) {
    const d = x - m;
    ss += d * d;
  }
  return Math.sqrt(ss / (arr.length - 1));
}

function pickEodRows(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.historical)) return data.historical;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

function parseNumber(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) {
    return Number(v);
  }
  return null;
}

function pickClose(row) {
  // Prefer adjusted close when available.
  const candidates = [row?.adjusted_close, row?.adjClose, row?.adjustedClose, row?.close];
  for (const c of candidates) {
    const n = parseNumber(c);
    if (n != null && n > 0) return n;
  }
  return null;
}

function sortDatesAsc(dates) {
  return [...dates].sort((a, b) => {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  });
}

function buildCloseSeries(rows) {
  const byDate = new Map();
  for (const r of rows) {
    const date = typeof r?.date === 'string' ? r.date.slice(0, 10) : null;
    const close = pickClose(r);
    if (!date || close == null) continue;
    byDate.set(date, close);
  }

  const dates = sortDatesAsc(byDate.keys());
  const closes = dates.map((d) => byDate.get(d)).filter((x) => typeof x === 'number' && Number.isFinite(x) && x > 0);

  return { dates, closes };
}

function buildReturnMap(dates, closes) {
  const out = new Map();
  const n = Math.min(dates.length, closes.length);
  for (let i = 1; i < n; i++) {
    const prev = closes[i - 1];
    const curr = closes[i];
    if (!(prev > 0 && curr > 0)) continue;
    const ret = curr / prev - 1;
    if (Number.isFinite(ret)) out.set(dates[i], ret);
  }
  return out;
}

function returnArrayFromMap(retMap, orderedDates) {
  const out = [];
  for (const d of orderedDates) {
    const v = retMap.get(d);
    if (typeof v === 'number' && Number.isFinite(v)) out.push(v);
  }
  return out;
}

function invertCloses(closes) {
  return closes.map((x) => (x > 0 ? 1 / x : null)).filter((x) => typeof x === 'number' && Number.isFinite(x) && x > 0);
}

async function fetchEodCloseSeries(symbol, { seriesCache } = {}) {
  return withPromiseCache(seriesCache, symbol, async () => {
    const endpoint = '/eod';
    let raw;
    try {
      raw = await eodhdGet(`/eod/${encodeURIComponent(symbol)}`, { period: 'd', order: 'a' });
    } catch (error) {
      if (isClearlyProviderUnavailableError(error)) {
        throw toProviderUnavailableError(error, { endpoint });
      }
      throw error;
    }
    const rows = pickEodRows(raw);
    if (!rows.length) {
      if (isProviderUnavailablePayload(raw)) {
        throw toProviderUnavailableError(null, { endpoint });
      }
      throw createVolatilityError(VOLATILITY_ERROR_CODES.INSUFFICIENT_HISTORY, `No EOD data returned for symbol=${symbol}`, {
        endpoint,
        minimumRequiredPoints: 3,
        actualPoints: 0,
      });
    }
    const { dates, closes } = buildCloseSeries(rows);
    if (closes.length < 3) {
      throw createVolatilityError(
        VOLATILITY_ERROR_CODES.INSUFFICIENT_HISTORY,
        `Not enough clean EOD closes for symbol=${symbol}`,
        {
          endpoint,
          minimumRequiredPoints: 3,
          actualPoints: closes.length,
          rows: rows.length,
          firstDate: dates[0] ?? null,
          lastDate: dates[dates.length - 1] ?? null,
        }
      );
    }

    return { symbol, dates, closes };
  });
}

async function fetchSymbolCurrency(symbol, { currencyCache } = {}) {
  return withPromiseCache(currencyCache, symbol, async () => {
    const general = await eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(symbol)}`, { filter: 'General' });
    return normalizeCurrency(general?.CurrencyCode);
  });
}

async function fetchFxCloseSeries(fromCcy, toCcy, { fxSeriesCache, seriesCache } = {}) {
  const from = normalizeCurrency(fromCcy);
  const to = normalizeCurrency(toCcy);
  if (!from || !to || from === to) return null;

  const key = `${from}_${to}`;
  return withPromiseCache(fxSeriesCache, key, async () => {
    const direct = `${from}${to}.FOREX`;
    try {
      return await fetchEodCloseSeries(direct, { seriesCache });
    } catch (_) {
      const reverse = `${to}${from}.FOREX`;
      const revSeries = await fetchEodCloseSeries(reverse, { seriesCache });
      const inv = invertCloses(revSeries.closes);
      const n = Math.min(revSeries.dates.length, inv.length);
      const dates = revSeries.dates.slice(-n);
      const closes = inv.slice(-n);
      if (closes.length < 3) {
        const err = new Error(`Not enough FX closes for ${from}/${to}`);
        err.details = {
          from,
          to,
          direct,
          reverse,
          closes: closes.length,
        };
        throw err;
      }
      return { symbol: direct, dates, closes };
    }
  });
}

async function fetchAnnualizedVolFromEod(
  symbol,
  { periodLength = 252, annualizationDays = 252, baseCurrency = null, currencyCache, seriesCache, fxSeriesCache } = {}
) {
  const assetSeries = await fetchEodCloseSeries(symbol, { seriesCache });
  const assetRetMap = buildReturnMap(assetSeries.dates, assetSeries.closes);

  let retMap = assetRetMap;

  const base = normalizeCurrency(baseCurrency);
  if (base) {
    const symbolCcy = await fetchSymbolCurrency(symbol, { currencyCache }).catch(() => null);

    if (symbolCcy && symbolCcy !== base) {
      const fxSeries = await fetchFxCloseSeries(symbolCcy, base, {
        fxSeriesCache,
        seriesCache,
      }).catch(() => null);

      if (fxSeries) {
        const fxRetMap = buildReturnMap(fxSeries.dates, fxSeries.closes);
        const combined = new Map();

        for (const [date, ra] of assetRetMap.entries()) {
          const rf = fxRetMap.get(date);
          if (typeof rf !== 'number' || !Number.isFinite(rf)) continue;
          const rb = (1 + ra) * (1 + rf) - 1;
          if (Number.isFinite(rb)) combined.set(date, rb);
        }

        // Use FX-adjusted returns only when we have enough overlap.
        if (combined.size >= Math.max(2, Math.min(30, Number(periodLength) || 252))) {
          retMap = combined;
        }
      }
    }
  }

  const orderedDates = sortDatesAsc(retMap.keys());
  const allReturns = returnArrayFromMap(retMap, orderedDates);

  const win = Math.max(2, Number(periodLength) || 252);
  const rets = allReturns.slice(-win);

  // Some provider histories mix pounds and pence even in adjusted_close.
  // A near-100x discontinuity is ambiguous: exclude this series rather than
  // inventing a correction or presenting the jump as measured investment risk.
  // Only inspect the returns actually used, so older bad data do not invalidate
  // an otherwise usable current window.
  const ambiguousIndex = rets.findIndex((ret) => isAmbiguousQuoteUnitRatio(1 + ret));
  if (ambiguousIndex !== -1) {
    throw createVolatilityError(
      VOLATILITY_ERROR_CODES.INCOHERENT_HISTORY,
      `Historical price series contains an ambiguous near-100x discontinuity for symbol=${symbol}`,
      {
        symbol,
        date: orderedDates.slice(-win)[ambiguousIndex],
        priceRatio: 1 + rets[ambiguousIndex],
        periodLength: win,
        actualReturns: rets.length,
      }
    );
  }

  const sigmaDaily = sampleStd(rets);
  if (sigmaDaily == null || !Number.isFinite(sigmaDaily)) {
    throw createVolatilityError(
      VOLATILITY_ERROR_CODES.INSUFFICIENT_HISTORY,
      `Failed to compute return stddev for symbol=${symbol}`,
      {
        minimumRequiredPoints: 3,
        minimumRequiredReturns: 2,
        actualPoints: rets.length + 1,
        actualReturns: rets.length,
        periodLength: win,
      }
    );
  }

  const annFactor = Math.sqrt(Number(annualizationDays) || 252);
  return sigmaDaily * annFactor;
}

/**
 * SIMPLE portfolio volatility output for UI:
 * - per-asset annualized vol from close-to-close returns
 * - assetsBySymbol map: { [symbol]: { weight, volAnnualized } }
 * - averages:
 *   - meanVolAnnualized: simple average of asset vols
 *   - weightedMeanVolAnnualized: sum(w * vol)
 * - diag portfolio vol (no correlations): sqrt(sum(w^2 * vol^2))
 *
 * holdings: [{ symbol, weight }]
 */
async function computePortfolioVolatility({
  holdings,
  periodLength = 252,
  lookbackDays = null,
  timeframe = '1day',
  annualizationDays = 252,
  baseCurrency = null,
  minAssets = 2,
} = {}) {
  if (!Array.isArray(holdings) || holdings.length < minAssets) {
    throw createVolatilityError(VOLATILITY_ERROR_CODES.MIN_HOLDINGS_REQUIRED, `Need at least ${minAssets} holdings.`, {
      holdingsCount: Array.isArray(holdings) ? holdings.length : 0,
      minimumRequiredHoldings: minAssets,
    });
  }

  // ticker-only hard rule
  const cleaned = holdings
    .map((h) => ({
      symbol: h?.symbol ? String(h.symbol).trim() : null,
      weight: typeof h?.weight === 'number' ? h.weight : null,
    }))
    .filter((h) => h.symbol && typeof h.weight === 'number' && Number.isFinite(h.weight));

  if (cleaned.length < minAssets) {
    throw createVolatilityError(
      VOLATILITY_ERROR_CODES.INVALID_HOLDINGS,
      'Not enough valid holdings. Each must include { symbol, weight }.',
      {
        holdingsCount: holdings.length,
        validHoldingsCount: cleaned.length,
        minimumRequiredHoldings: minAssets,
      }
    );
  }

  const weights = normalizeWeights(cleaned);
  if (!weights) {
    throw createVolatilityError(VOLATILITY_ERROR_CODES.INVALID_HOLDINGS, 'Invalid weights (cannot normalize).', {
      holdingsCount: holdings.length,
      validHoldingsCount: cleaned.length,
    });
  }

  const period = Number(periodLength) || Number(lookbackDays) || 252;

  const currencyCache = new Map();
  const seriesCache = new Map();
  const fxSeriesCache = new Map();

  const settled = await Promise.allSettled(
    cleaned.map(async (h, i) => {
      const { symbol } = h;
      const w = weights[i];

      const volAnnualized = await fetchAnnualizedVolFromEod(symbol, {
        periodLength: period,
        annualizationDays: Number(annualizationDays) || 252,
        baseCurrency,
        currencyCache,
        seriesCache,
        fxSeriesCache,
      });

      return { symbol, weight: w, volAnnualized };
    })
  );

  const assetsBySymbol = {};
  const skipped = [];

  for (let idx = 0; idx < settled.length; idx++) {
    const r = settled[idx];
    const { symbol } = cleaned[idx];

    if (r.status === 'fulfilled') {
      assetsBySymbol[symbol] = {
        weight: r.value.weight,
        volAnnualized: r.value.volAnnualized,
      };
    } else {
      const { reason } = r;
      assetsBySymbol[symbol] = {
        weight: weights[idx],
        volAnnualized: null,
      };
      skipped.push({
        symbol,
        error: reason?.message || 'Portfolio volatility data unavailable.',
        reasonCode: readVolatilityErrorCode(reason),
        upstreamStatus: readUpstreamStatus(reason) || reason?.details?.upstreamStatus || null,
        details: reason?.details ?? null,
      });
    }
  }

  const okSymbols = Object.keys(assetsBySymbol).filter((s) => typeof assetsBySymbol[s]?.volAnnualized === 'number');

  if (okSymbols.length < minAssets) {
    const skippedReasonCounts = skipped.reduce((counts, item) => {
      const code = item.reasonCode || VOLATILITY_ERROR_CODES.DATA_UNAVAILABLE;
      return { ...counts, [code]: Number(counts[code] || 0) + 1 };
    }, {});
    const reasonCodes = Object.keys(skippedReasonCounts);
    const reasonCode = reasonCodes.length === 1 ? reasonCodes[0] : VOLATILITY_ERROR_CODES.MIXED_DATA_ISSUE;
    const actualPoints = skipped
      .map((item) => Number(item?.details?.actualPoints))
      .filter((value) => Number.isFinite(value) && value >= 0);
    const upstreamStatuses = [...new Set(skipped.map((item) => item.upstreamStatus).filter(Boolean))];
    const hasInsufficientHistory = Boolean(skippedReasonCounts[VOLATILITY_ERROR_CODES.INSUFFICIENT_HISTORY]);

    throw createVolatilityError(reasonCode, 'Not enough assets could be processed to compute portfolio volatility.', {
      validSeriesCount: okSymbols.length,
      missingSeriesCount: skipped.length,
      ...(hasInsufficientHistory ? { minimumRequiredPoints: 3 } : {}),
      minimumActualPoints: actualPoints.length ? Math.min(...actualPoints) : null,
      maximumActualPoints: actualPoints.length ? Math.max(...actualPoints) : null,
      skippedReasonCounts,
      upstreamStatus: upstreamStatuses.length === 1 ? upstreamStatuses[0] : null,
      skipped,
    });
  }

  const vols = okSymbols.map((s) => assetsBySymbol[s].volAnnualized);
  const meanVolAnnualized = avg(vols);

  let weightedMeanVolAnnualized = 0;
  let diagVar = 0;

  for (const s of okSymbols) {
    const w = assetsBySymbol[s].weight;
    const v = assetsBySymbol[s].volAnnualized;
    weightedMeanVolAnnualized += w * v;
    diagVar += w * w * v * v;
  }

  const portfolioVolAnnualizedDiag = Math.sqrt(Math.max(diagVar, 0));

  return {
    method: 'simple_asset_vol_map',
    periodLength: period,
    timeframe,
    annualizationDays: Number(annualizationDays) || 252,

    assetsBySymbol, // ✅ MAP for UI
    meanVolAnnualized, // ✅ average of vols (simple)
    weightedMeanVolAnnualized, // ✅ weighted average of vols
    portfolioVolAnnualizedDiag, // ✅ diag (no-corr) portfolio vol

    okSymbols,
    skipped,
  };
}

module.exports = { VOLATILITY_ERROR_CODES, computePortfolioVolatility, normalizeWeights };
