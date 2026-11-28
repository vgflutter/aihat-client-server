// src/utils/historyPerformance.js

const { eodhdGet } = require('./eodhdClient');
const { normalizeQuoteUnit } = require('./marketSnapshot');
const { createHistoricalPriceError, assertHistoricalPriceWindow } = require('./historicalPriceIntegrity');

const PERIODS = ['1D', '5D', '1M', '3M', '6M', 'ytd', '1Y', '3Y', '5Y', '10Y', 'max']; // kept for later
const HISTORICAL_FX_EXCLUDED_WARNING =
  'Historical performance uses local instrument closes and fixed weights; historical FX conversion is not included.';
const PARTIAL_HISTORY_WARNING =
  'Total portfolio history is unavailable with incomplete coverage; observed holding contributions are reported separately.';

function hasCompleteCoverage(coveragePct) {
  return typeof coveragePct === 'number' && Number.isFinite(coveragePct) && coveragePct >= 100 - 1e-6;
}

function normalizeWeight(w) {
  if (typeof w !== 'number' || !Number.isFinite(w)) return null;
  // All weights share one input scale. Converting individual values above 1
  // corrupts a valid 99%/1% portfolio before its total is normalized below.
  return w;
}

function createHistoricalDataMethod({
  mode = 'real',
  base = null,
  coverageWeight = null,
  warnings = [],
  priceUnits = [],
} = {}) {
  return {
    mode: String(mode || 'real'),
    source: 'provider_historical_closes',
    fxIncluded: false,
    baseCurrency: base || null,
    coverage: typeof coverageWeight === 'number' && Number.isFinite(coverageWeight) ? coverageWeight : null,
    priceBasis: 'adjusted_close_preferred',
    priceUnits,
    portfolioMetricsComplete: hasCompleteCoverage(coverageWeight),
    uncoveredWeightTreatment: 'portfolio_totals_unavailable',
    observedContributionsUseOriginalWeights: true,
    limitations: Array.isArray(warnings) ? warnings : [],
  };
}

function computeWalletNotionalBase({ doc, holdings }) {
  const amount = doc?.portfolioInput?.amount;
  if (typeof amount === 'number' && Number.isFinite(amount)) return amount;

  let sum = 0;
  let ok = false;
  for (const h of holdings) {
    const tb = h?.calc?.targetBase;
    if (typeof tb === 'number' && Number.isFinite(tb)) {
      sum += tb;
      ok = true;
    }
  }
  return ok ? sum : null;
}

function toUnixSec(d) {
  return Math.floor(d.getTime() / 1000);
}

function unixSecToISO(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return null;
  return new Date(sec * 1000).toISOString();
}

function parseFiniteNumber(value) {
  if (value == null || (typeof value === 'string' && !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function pickEodhdClose(row) {
  for (const field of ['adjusted_close', 'close']) {
    const close = parseFiniteNumber(row?.[field]);
    if (close != null && close > 0) return { close, priceField: field };
  }
  return null;
}

function dateIsoToUnixSec(date) {
  if (typeof date !== 'string') return null;
  const normalized = date.slice(0, 10);
  const parsed = new Date(`${normalized}T00:00:00.000Z`);
  const time = parsed.getTime();
  if (!Number.isFinite(time)) return null;
  return Math.floor(time / 1000);
}

function unixSecToDateParam(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return null;
  return new Date(sec * 1000).toISOString().slice(0, 10);
}

async function fetchHistoricalBars(symbol, startSec, endSec) {
  const from = unixSecToDateParam(startSec);
  const to = unixSecToDateParam(endSec);
  const raw = await eodhdGet(`/eod/${encodeURIComponent(symbol)}`, {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    period: 'd',
    order: 'd',
  });

  const bars = (Array.isArray(raw) ? raw : [])
    .map((row) => {
      const time = dateIsoToUnixSec(row?.date);
      const selected = pickEodhdClose(row);
      if (time == null || selected == null) return null;
      return {
        time,
        ...selected,
        rawClose: parseFiniteNumber(row?.close),
        adjustedClose: parseFiniteNumber(row?.adjusted_close),
      };
    })
    .filter(Boolean);

  if (bars.length < 2) {
    throw new Error(`EODHD: not enough bars for ${symbol}`);
  }

  bars.sort((a, b) => b.time - a.time);
  return bars;
}

function findBarAtOrBefore(barsDesc, targetSec) {
  for (const b of barsDesc) {
    if (typeof b?.time === 'number' && b.time <= targetSec && typeof b?.close === 'number') {
      return b;
    }
  }
  return null;
}

async function resolveHistoricalQuoteUnit(symbol, savedCurrency) {
  const currency = typeof savedCurrency === 'string' ? savedCurrency.trim() : '';
  const isLondon = String(symbol).trim().toUpperCase().endsWith('.LSE');
  const isSterling = currency === 'GBp' || ['GBP', 'GBX'].includes(currency.toUpperCase());
  // Saved GBP prices have already been normalized. They do not identify the raw
  // unit of a separately fetched London history.
  if (isLondon && (isSterling || !currency)) {
    let general;
    try {
      general = await eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(symbol)}`, { filter: 'General' });
    } catch {
      general = null;
    }
    const rawUnit = typeof general?.CurrencyCode === 'string' ? general.CurrencyCode.trim() : general?.Currency;
    const providerCurrency = String(rawUnit || '').toUpperCase();
    if (
      rawUnit === 'GBp' ||
      ['GBP', 'GBX'].includes(providerCurrency) ||
      (!currency && /^[A-Z]{3}$/.test(providerCurrency))
    ) {
      const normalized = normalizeQuoteUnit(1, rawUnit);
      return { rawQuoteUnit: rawUnit, currency: normalized.ccy, scale: normalized.px, source: 'eodhd_general' };
    }
    throw createHistoricalPriceError(
      'PORTFOLIO_HISTORY_QUOTE_UNIT_UNAVAILABLE',
      `Authoritative GBP/pence quote unit is unavailable for ${symbol}.`,
      { symbol }
    );
  }
  const normalized = normalizeQuoteUnit(1, currency);
  return {
    rawQuoteUnit: currency || null,
    currency: normalized.ccy || null,
    scale: normalized.px,
    source: currency ? 'saved_holding_currency' : 'unavailable',
  };
}

async function prepareHistoricalWindow(holding, barsDesc, startSec, endSec) {
  const anchor = findBarAtOrBefore(barsDesc, startSec);
  if (!anchor) throw new Error('Missing closeThen near range start');
  // Include the actual preceding trading-day anchor, but not unrelated buffer
  // history. Inspect before downsampling so a bad intermediate bar cannot hide.
  const window = barsDesc.filter((bar) => bar.time >= anchor.time && bar.time <= endSec).reverse();
  assertHistoricalPriceWindow(window, holding.symbol);
  const unit = await resolveHistoricalQuoteUnit(holding.symbol, holding.priceCcy);
  const bars = window.map((bar) => ({
    ...bar,
    rawValue: bar.close,
    close: normalizeQuoteUnit(bar.close, unit.rawQuoteUnit).px,
  }));
  return { bars, unit };
}

function historicalPriceProvenance(unit, bar) {
  return {
    rawQuoteUnit: unit.rawQuoteUnit,
    normalizedCurrency: unit.currency,
    unitScale: unit.scale,
    unitSource: unit.source,
    field: bar.priceField,
    rawValue: bar.rawValue,
    providerClose: bar.rawClose,
    providerAdjustedClose: bar.adjustedClose,
  };
}

function yearsBetween(a, b) {
  return Math.max(0, (b.getTime() - a.getTime()) / (365.25 * 24 * 3600 * 1000));
}

function computeCagr(totalReturnFraction, years) {
  if (!(years > 0)) return null;
  const gross = 1 + totalReturnFraction;
  if (!(gross > 0)) return null;
  return gross ** (1 / years) - 1;
}

function clampDaysSpan(secMin, secMax) {
  if (typeof secMin !== 'number' || typeof secMax !== 'number') return null;
  const spanSec = Math.max(0, secMax - secMin);
  return spanSec / 86400;
}

function normalizeRange(range) {
  const normalized = String(range || 'YTD')
    .trim()
    .toUpperCase();
  if (normalized === '1W') return '1W';
  if (normalized === '1M') return '1M';
  if (normalized === '1A' || normalized === '1Y') return '1A';
  if (normalized === '3A' || normalized === '3Y') return '3Y';
  if (normalized === '5A' || normalized === '5Y') return '5Y';
  if (normalized === 'MAX') return 'MAX';
  return 'YTD';
}

function normalizeMode(mode) {
  return String(mode || 'real')
    .trim()
    .toLowerCase() === 'simulation'
    ? 'simulation'
    : 'real';
}

function resolvePortfolioBaseCurrency(doc) {
  const base =
    typeof doc?.portfolioInput?.baseCurrency === 'string' ? doc.portfolioInput.baseCurrency.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(base) ? base : null;
}

function createMissingBaseCurrencyError() {
  const error = new Error('A valid portfolioInput.baseCurrency is required to compute historical performance.');
  error.code = 'PORTFOLIO_BASE_CURRENCY_REQUIRED';
  return error;
}

function resolvePortfolioCreationDate(doc, holdingsRaw) {
  const portfolioCreatedAt = doc?.createdAt ? new Date(doc.createdAt) : null;
  if (portfolioCreatedAt instanceof Date && !Number.isNaN(portfolioCreatedAt.getTime())) {
    return portfolioCreatedAt;
  }

  const candidates = [];
  for (const h of holdingsRaw) {
    if (h?.m?.asOf) candidates.push(new Date(h.m.asOf));
  }

  const valid = candidates.filter((candidate) => candidate instanceof Date && !Number.isNaN(candidate.getTime()));
  if (!valid.length) return null;
  return new Date(Math.min(...valid.map((candidate) => candidate.getTime())));
}

function resolveSeriesStartDate(range, now, doc, holdingsRaw, mode = 'real') {
  const normalized = normalizeRange(range);
  const createdAt = resolvePortfolioCreationDate(doc, holdingsRaw);
  const normalizedMode = normalizeMode(mode);

  if (normalizedMode === 'real' && createdAt) {
    return createdAt;
  }

  let requestedStart = null;
  // Daily history and snapshot requests use UTC calendar dates, regardless of
  // the server or browser timezone.
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();

  if (normalized === '1W') {
    requestedStart = new Date(Date.UTC(year, month, day - 7));
  }
  if (normalized === '1M') {
    requestedStart = new Date(Date.UTC(year, month - 1, day));
  }
  if (normalized === '1A') {
    requestedStart = new Date(Date.UTC(year - 1, month, day));
  }
  if (normalized === '3Y') {
    requestedStart = new Date(Date.UTC(year - 3, month, day));
  }
  if (normalized === '5Y') {
    requestedStart = new Date(Date.UTC(year - 5, month, day));
  }
  if (normalized === 'YTD') {
    requestedStart = new Date(Date.UTC(year, 0, 1));
  }

  if (normalized === 'MAX') {
    return new Date(Date.UTC(year - 3, month, day));
  }

  if (normalizedMode === 'simulation') {
    return requestedStart ?? new Date(Date.UTC(year - 3, month, day));
  }

  if (requestedStart) {
    return requestedStart;
  }

  return createdAt ?? new Date(Date.UTC(year - 3, month, day));
}

function downsampleSeries(points, maxPoints = 120) {
  if (!Array.isArray(points) || points.length <= maxPoints) return points;

  const result = [];
  const step = Math.max(1, Math.floor(points.length / (maxPoints - 1)));
  for (let i = 0; i < points.length; i += step) {
    result.push(points[i]);
  }

  const last = points[points.length - 1];
  const prev = result[result.length - 1];
  if (!prev || prev.date !== last.date) result.push(last);
  return result;
}

/**
 * Snapshot custom: "if I bought the portfolio at startDate"
 * FX excluded (local-currency returns per ticker), weights fixed.
 *
 * Output adds coverage info:
 * - coverage_weight_pct / missing_weight_pct
 * - missing_holdings with weight + reason
 */
async function getPortfolioSnapshotSince({ doc, startDate }) {
  const holdingsRaw = doc?.result?.holdings ?? [];
  const now = new Date();
  const base = resolvePortfolioBaseCurrency(doc);

  if (!base) {
    throw createMissingBaseCurrencyError();
  }

  if (!holdingsRaw.length) {
    const warnings = ['Missing holdings.'];
    return {
      asOf: now.toISOString(),
      base,
      snapshot: null,
      warnings,
      dataMethod: createHistoricalDataMethod({
        mode: 'historical_snapshot',
        base,
        coverageWeight: 0,
        warnings,
      }),
    };
  }

  const notional = computeWalletNotionalBase({ doc, holdings: holdingsRaw });
  if (typeof notional !== 'number') {
    const warnings = ['Missing portfolioInput.amount (and cannot derive from holdings.calc.targetBase).'];
    return {
      asOf: now.toISOString(),
      base,
      snapshot: null,
      warnings,
      dataMethod: createHistoricalDataMethod({
        mode: 'historical_snapshot',
        base,
        coverageWeight: 0,
        warnings,
      }),
    };
  }

  const start = startDate instanceof Date ? startDate : new Date(String(startDate));
  if (Number.isNaN(start.getTime())) {
    const warnings = ['Invalid startDate.'];
    return {
      asOf: now.toISOString(),
      base,
      snapshot: null,
      warnings,
      dataMethod: createHistoricalDataMethod({
        mode: 'historical_snapshot',
        base,
        coverageWeight: 0,
        warnings,
      }),
    };
  }
  if (start >= now) {
    const warnings = ['startDate must be in the past.'];
    return {
      asOf: now.toISOString(),
      base,
      snapshot: null,
      warnings,
      dataMethod: createHistoricalDataMethod({
        mode: 'historical_snapshot',
        base,
        coverageWeight: 0,
        warnings,
      }),
    };
  }

  const warnings = [HISTORICAL_FX_EXCLUDED_WARNING];
  const holdings = [];

  for (const h of holdingsRaw) {
    const symbol = h?.symbol;
    const w = normalizeWeight(h?.weight);

    if (!symbol) {
      warnings.push('Holding without symbol.');
      continue;
    }
    if (w == null) {
      warnings.push(`Missing/invalid weight for ${symbol}.`);
      continue;
    }

    const priceCcy = h?.m?.ccy || h?.calc?.priceCcy || null;
    holdings.push({ symbol, weight: w, priceCcy });
  }

  if (!holdings.length) {
    const outWarnings = warnings.length ? warnings : ['No valid holdings.'];
    return {
      asOf: now.toISOString(),
      base,
      snapshot: null,
      warnings: outWarnings,
      dataMethod: createHistoricalDataMethod({
        mode: 'historical_snapshot',
        base,
        coverageWeight: 0,
        warnings: outWarnings,
      }),
    };
  }

  // normalize weights to sum 1
  const sumW = holdings.reduce((a, x) => a + x.weight, 0);
  if (!(sumW > 0)) {
    const outWarnings = [...warnings, 'Weights sum to 0.'];
    return {
      asOf: now.toISOString(),
      base,
      snapshot: null,
      warnings: outWarnings,
      dataMethod: createHistoricalDataMethod({
        mode: 'historical_snapshot',
        base,
        coverageWeight: 0,
        warnings: outWarnings,
      }),
    };
  }
  for (const h of holdings) h.weight /= sumW;

  const startSec = toUnixSec(start);
  const endSec = toUnixSec(now);

  // buffer for non-trading days around startDate
  const bufferStartSec = startSec - 30 * 86400;

  const settled = await Promise.allSettled(
    holdings.map(async (h) => {
      const barsDesc = await fetchHistoricalBars(h.symbol, bufferStartSec, endSec);
      const { bars, unit } = await prepareHistoricalWindow(h, barsDesc, startSec, endSec);
      const nowBar = bars[bars.length - 1];
      const thenBar = bars[0];

      if (!nowBar || !Number.isFinite(nowBar.close)) throw new Error('Missing closeNow');
      if (!thenBar || !Number.isFinite(thenBar.close) || thenBar.close <= 0)
        throw new Error('Missing closeThen near startDate');

      const r = nowBar.close / thenBar.close - 1; // fraction
      return { symbol: h.symbol, nowBar, thenBar, unit, returnPct: r * 100 };
    })
  );

  const perHolding = [];
  let portfolioReturn = 0;

  const missingHoldings = []; // { symbol, weight, reason }
  let missingWeight = 0;

  let nowMin = null;
  let nowMax = null;
  let thenMin = null;
  let thenMax = null;

  for (let i = 0; i < holdings.length; i++) {
    const h = holdings[i];
    const s = settled[i];

    if (s.status === 'fulfilled') {
      const { nowBar, thenBar, unit, returnPct } = s.value;

      nowMin = nowMin == null ? nowBar.time : Math.min(nowMin, nowBar.time);
      nowMax = nowMax == null ? nowBar.time : Math.max(nowMax, nowBar.time);
      thenMin = thenMin == null ? thenBar.time : Math.min(thenMin, thenBar.time);
      thenMax = thenMax == null ? thenBar.time : Math.max(thenMax, thenBar.time);

      const rFrac = returnPct / 100;
      const contrib = h.weight * rFrac;
      portfolioReturn += contrib;

      perHolding.push({
        symbol: h.symbol,
        weight: h.weight,
        price_ccy: unit.currency,
        priceProvenance: {
          then: historicalPriceProvenance(unit, thenBar),
          now: historicalPriceProvenance(unit, nowBar),
        },

        close_then: thenBar.close,
        used_then_date: unixSecToISO(thenBar.time)?.slice(0, 10) || null,

        close_now: nowBar.close,
        used_now_date: unixSecToISO(nowBar.time)?.slice(0, 10) || null,

        return_pct: returnPct,
        contribution_pct: contrib * 100,
      });
    } else {
      const reason = String(s.reason?.message || s.reason || 'Unknown error');
      missingHoldings.push({ symbol: h.symbol, weight: h.weight, reason, reasonCode: s.reason?.code || null });
      missingWeight += h.weight;
      warnings.push(`${h.symbol}: ${reason}`);
    }
  }

  const coverageWeight = Math.max(0, 1 - missingWeight);
  const completeCoverage = hasCompleteCoverage(coverageWeight * 100) && perHolding.length > 0;
  if (!completeCoverage) warnings.push(PARTIAL_HISTORY_WARNING);

  if (missingHoldings.length) {
    const list = missingHoldings.map((x) => `${x.symbol} ${(x.weight * 100).toFixed(2)}%`).join(', ');
    warnings.push(
      `Coverage: ${(coverageWeight * 100).toFixed(2)}% of portfolio weight; missing ${(missingWeight * 100).toFixed(
        2
      )}% (${list}).`
    );
  }

  const nowSpanDays = clampDaysSpan(nowMin, nowMax);
  if (typeof nowSpanDays === 'number' && nowSpanDays >= 1) {
    warnings.push(`Latest close dates are not aligned across holdings (span ~${nowSpanDays.toFixed(2)} day(s)).`);
  }

  const thenSpanDays = clampDaysSpan(thenMin, thenMax);
  if (typeof thenSpanDays === 'number' && thenSpanDays >= 3) {
    warnings.push(`Start-date closes are not aligned across holdings (span ~${thenSpanDays.toFixed(2)} day(s)).`);
  }

  const yrs = yearsBetween(start, now);
  const cagr = completeCoverage ? computeCagr(portfolioReturn, yrs) : null;

  return {
    asOf: now.toISOString(),
    base,
    snapshot: {
      startDate: start.toISOString().slice(0, 10),
      endDate: now.toISOString().slice(0, 10),
      years: yrs,

      asOf_used_min: unixSecToISO(nowMin)?.slice(0, 10) || null,
      asOf_used_max: unixSecToISO(nowMax)?.slice(0, 10) || null,

      notional_base_used: notional,

      portfolio_change_pct: completeCoverage ? portfolioReturn * 100 : null,
      wallet_today_if_bought_then: completeCoverage ? notional * (1 + portfolioReturn) : null,
      cagr_pct: typeof cagr === 'number' ? cagr * 100 : null,
      observedContributionPct: perHolding.length ? portfolioReturn * 100 : null,
      ...(!completeCoverage ? { reasonCode: 'PORTFOLIO_HISTORY_PARTIAL_COVERAGE' } : {}),

      coverage_weight_pct: coverageWeight * 100,
      missing_weight_pct: missingWeight * 100,
      missing_holdings: missingHoldings.length ? missingHoldings : null,

      holdings: perHolding,
    },
    warnings: warnings.length ? warnings : null,
    dataMethod: createHistoricalDataMethod({
      mode: 'historical_snapshot',
      base,
      coverageWeight: coverageWeight * 100,
      warnings,
      priceUnits: perHolding.map((holding) => ({ symbol: holding.symbol, ...holding.priceProvenance.now })),
    }),
  };
}

async function getPortfolioSeries({ doc, range = 'YTD', mode = 'real' }) {
  const holdingsRaw = doc?.result?.holdings ?? [];
  const now = new Date();
  const normalizedMode = normalizeMode(mode);
  const normalizedRange = normalizeRange(range);
  const base = resolvePortfolioBaseCurrency(doc);

  if (!base) {
    throw createMissingBaseCurrencyError();
  }

  if (!holdingsRaw.length) {
    const warnings = ['Missing holdings.'];
    return {
      asOf: now.toISOString(),
      base,
      range: normalizedRange,
      mode: normalizedMode,
      points: [],
      warnings,
      dataMethod: createHistoricalDataMethod({
        mode: normalizedMode,
        base,
        coverageWeight: 0,
        warnings,
      }),
    };
  }

  const notional = computeWalletNotionalBase({ doc, holdings: holdingsRaw });
  if (typeof notional !== 'number') {
    const warnings = ['Missing portfolioInput.amount (and cannot derive from holdings.calc.targetBase).'];
    return {
      asOf: now.toISOString(),
      base,
      range: normalizedRange,
      mode: normalizedMode,
      points: [],
      warnings,
      dataMethod: createHistoricalDataMethod({
        mode: normalizedMode,
        base,
        coverageWeight: 0,
        warnings,
      }),
    };
  }

  const start = resolveSeriesStartDate(range, now, doc, holdingsRaw, normalizedMode);
  if (Number.isNaN(start.getTime()) || start >= now) {
    const warnings = ['Invalid start range for historical series.'];
    return {
      asOf: now.toISOString(),
      base,
      range: normalizedRange,
      mode: normalizedMode,
      points: [],
      warnings,
      dataMethod: createHistoricalDataMethod({
        mode: normalizedMode,
        base,
        coverageWeight: 0,
        warnings,
      }),
    };
  }

  const warnings = [HISTORICAL_FX_EXCLUDED_WARNING];
  const holdings = [];

  for (const h of holdingsRaw) {
    const symbol = h?.symbol;
    const weight = normalizeWeight(h?.weight);

    if (!symbol) {
      warnings.push('Holding without symbol.');
      continue;
    }
    if (weight == null) {
      warnings.push(`Missing/invalid weight for ${symbol}.`);
      continue;
    }

    holdings.push({ symbol, weight, priceCcy: h?.m?.ccy || h?.calc?.priceCcy || null });
  }

  if (!holdings.length) {
    const outWarnings = warnings.length ? warnings : ['No valid holdings.'];
    return {
      asOf: now.toISOString(),
      base,
      range: normalizedRange,
      mode: normalizedMode,
      points: [],
      warnings: outWarnings,
      dataMethod: createHistoricalDataMethod({
        mode: normalizedMode,
        base,
        coverageWeight: 0,
        warnings: outWarnings,
      }),
    };
  }

  const sumW = holdings.reduce((acc, holding) => acc + holding.weight, 0);
  if (!(sumW > 0)) {
    const outWarnings = [...warnings, 'Weights sum to 0.'];
    return {
      asOf: now.toISOString(),
      base,
      range: normalizedRange,
      mode: normalizedMode,
      points: [],
      warnings: outWarnings,
      dataMethod: createHistoricalDataMethod({
        mode: normalizedMode,
        base,
        coverageWeight: 0,
        warnings: outWarnings,
      }),
    };
  }
  for (const holding of holdings) holding.weight /= sumW;

  const startSec = toUnixSec(start);
  const endSec = toUnixSec(now);
  const bufferStartSec = startSec - 35 * 86400;

  const settled = await Promise.allSettled(
    holdings.map(async (holding) => {
      const barsDesc = await fetchHistoricalBars(holding.symbol, bufferStartSec, endSec);
      const { bars, unit } = await prepareHistoricalWindow(holding, barsDesc, startSec, endSec);
      const thenBar = bars[0];

      if (!thenBar || !Number.isFinite(thenBar.close) || thenBar.close <= 0) {
        throw new Error('Missing closeThen near range start');
      }

      const barsAsc = bars.filter((bar) => bar.time >= startSec);

      return {
        symbol: holding.symbol,
        weight: holding.weight,
        thenBar,
        barsAsc,
        priceUnit: historicalPriceProvenance(unit, bars[bars.length - 1]),
      };
    })
  );

  const usableSeries = [];
  const missingHoldings = [];
  let missingWeight = 0;

  for (let i = 0; i < holdings.length; i++) {
    const holding = holdings[i];
    const item = settled[i];

    if (item.status === 'fulfilled') {
      usableSeries.push(item.value);
    } else {
      const reason = String(item.reason?.message || item.reason || 'Unknown error');
      missingHoldings.push({
        symbol: holding.symbol,
        weight: holding.weight,
        reason,
        reasonCode: item.reason?.code || null,
      });
      missingWeight += holding.weight;
      warnings.push(`${holding.symbol}: ${reason}`);
    }
  }

  if (!usableSeries.length) {
    const outWarnings = [...warnings, PARTIAL_HISTORY_WARNING];
    return {
      asOf: now.toISOString(),
      base,
      range: normalizedRange,
      mode: normalizedMode,
      coverageWeight: 0,
      missingWeight: missingWeight * 100,
      missingHoldings,
      points: [],
      observedPoints: [],
      reasonCode: 'PORTFOLIO_HISTORY_PARTIAL_COVERAGE',
      warnings: outWarnings,
      dataMethod: createHistoricalDataMethod({
        mode: normalizedMode,
        base,
        coverageWeight: 0,
        warnings: outWarnings,
      }),
    };
  }

  const coverageWeight = Math.max(0, 1 - missingWeight);
  const completeCoverage = hasCompleteCoverage(coverageWeight * 100);
  if (!completeCoverage) warnings.push(PARTIAL_HISTORY_WARNING);

  const dateSet = new Set([startSec]);
  for (const series of usableSeries) {
    for (const bar of series.barsAsc) {
      dateSet.add(bar.time);
    }
  }
  const datesAsc = Array.from(dateSet).sort((a, b) => a - b);

  const cursors = usableSeries.map(() => 0);
  const lastCloses = usableSeries.map((series) => series.thenBar.close);

  const observedPoints = datesAsc.map((timeSec) => {
    let portfolioReturn = 0;

    for (let i = 0; i < usableSeries.length; i++) {
      const series = usableSeries[i];
      const bars = series.barsAsc;
      let cursor = cursors[i];

      while (cursor < bars.length && bars[cursor].time <= timeSec) {
        lastCloses[i] = bars[cursor].close;
        cursor += 1;
      }

      cursors[i] = cursor;

      const anchor = series.thenBar.close;
      const current = lastCloses[i];
      const rFrac = anchor > 0 ? current / anchor - 1 : 0;
      portfolioReturn += series.weight * rFrac;
    }

    return {
      date: new Date(timeSec * 1000).toISOString(),
      contributionPct: portfolioReturn * 100,
      contributionBase: notional * portfolioReturn,
    };
  });

  if (missingHoldings.length) {
    const list = missingHoldings.map((item) => `${item.symbol} ${(item.weight * 100).toFixed(2)}%`).join(', ');
    warnings.push(
      `Coverage: ${(coverageWeight * 100).toFixed(2)}% of portfolio weight; missing ${(missingWeight * 100).toFixed(
        2
      )}% (${list}).`
    );
  }

  return {
    asOf: now.toISOString(),
    base,
    range: normalizedRange,
    mode: normalizedMode,
    coverageWeight: coverageWeight * 100,
    missingWeight: missingWeight * 100,
    missingHoldings,
    points: completeCoverage
      ? downsampleSeries(
          observedPoints.map((point) => ({
            date: point.date,
            value: Number((notional + point.contributionBase).toFixed(2)),
          }))
        )
      : [],
    ...(!completeCoverage
      ? { observedPoints: downsampleSeries(observedPoints), reasonCode: 'PORTFOLIO_HISTORY_PARTIAL_COVERAGE' }
      : {}),
    warnings: warnings.length ? warnings : null,
    dataMethod: createHistoricalDataMethod({
      mode: normalizedMode,
      base,
      coverageWeight: coverageWeight * 100,
      warnings,
      priceUnits: usableSeries.map((series) => ({ symbol: series.symbol, ...series.priceUnit })),
    }),
  };
}

module.exports = {
  PERIODS,
  getPortfolioSnapshotSince,
  getPortfolioSeries,
  resolvePortfolioCreationDate,
  resolveSeriesStartDate,
};
