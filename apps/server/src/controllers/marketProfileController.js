// controllers/marketProfileController.js

const logger = require('../config/logger');
const { fetchSecurityProfile } = require('../utils/marketDataResolver');
const { isinListToSymbolMap } = require('../utils/isinSymbolResolver');
const { eodhdGet } = require('../utils/eodhdClient');
const { normalizeQuoteUnit } = require('../utils/marketSnapshot');
const { createHistoricalPriceError, assertHistoricalPriceWindow } = require('../utils/historicalPriceIntegrity');

async function resolveMarketRequestSymbol(req, { traceId = null } = {}) {
  const symbol = String(req.query.symbol || '')
    .trim()
    .toUpperCase();
  if (symbol) return { symbol, isin: null, asset: null };

  const isin = String(req.query.isin || '')
    .trim()
    .toUpperCase();
  if (!isin) return { symbol: '', isin: null, asset: null };

  const symbols = await isinListToSymbolMap([isin], {
    db: req.app?.locals?.db || null,
  });
  if (!symbols[isin]) {
    logger.info('[market] unable to resolve symbol from ISIN trace=%s', traceId || 'market');
    return { symbol: '', isin, asset: null };
  }

  return { symbol: symbols[isin], isin, asset: null };
}

// -------------------------------
// PROFILE
// -------------------------------

function findChiefExecutive(officers) {
  let rows = [];
  if (Array.isArray(officers)) rows = officers;
  else if (officers && typeof officers === 'object') rows = Object.values(officers);
  const chief = rows.find((row) => /chief executive|\bceo\b/i.test(String(row?.Title || row?.title || '')));
  return chief?.Name || chief?.name || null;
}

function finiteNumberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function buildMarketProfileItem(profile) {
  const general = profile?.general || {};
  const realtime = profile?.realtime || {};
  const address = general.AddressData && typeof general.AddressData === 'object' ? general.AddressData : {};
  const typeText = String(profile?.type || '').toLowerCase();
  return {
    symbol: profile?.symbol || null,
    price: profile?.price ?? null,
    change: finiteNumberOrNull(realtime.change),
    changePercentage: finiteNumberOrNull(realtime.change_p),
    volume: finiteNumberOrNull(realtime.volume),
    companyName: profile?.name || null,
    issuerName: profile?.issuerName || null,
    currency: profile?.currency || null,
    marketCap: profile?.marketCap ?? null,
    beta: profile?.beta ?? null,
    lastDividend: profile?.lastDividend ?? null,
    range: profile?.range || null,
    totalAssets: profile?.totalAssets ?? null,
    dividendYield: profile?.dividendYield ?? null,
    earningsPerShare: profile?.earningsPerShare ?? null,
    peRatio: profile?.peRatio ?? null,
    profitMarginPct: profile?.profitMarginPct ?? null,
    returnOnEquityPct: profile?.returnOnEquityPct ?? null,
    movingAverage50: profile?.movingAverage50 ?? null,
    movingAverage200: profile?.movingAverage200 ?? null,
    dividendFrequency: profile?.dividendFrequency || null,
    domicile: profile?.domicile || null,
    benchmarkIndex: profile?.benchmarkIndex || null,
    ongoingChargePct: profile?.ongoingChargePct ?? null,
    holdingsCount: profile?.holdingsCount ?? null,
    fundCategory: profile?.fundCategory || null,
    cik: general.CIK || null,
    isin: profile?.isin || null,
    cusip: general.CUSIP || null,
    exchangeFullName: profile?.exchange || null,
    exchange: profile?.exchangeShortName || profile?.exchange || null,
    industry: profile?.industry || null,
    website: profile?.website || null,
    description: profile?.description || null,
    ceo: findChiefExecutive(general.Officers),
    sector: profile?.sector || null,
    country: profile?.country || null,
    fullTimeEmployees: finiteNumberOrNull(general.FullTimeEmployees),
    phone: general.Phone || null,
    address: address.Street || general.Address || null,
    city: address.City || null,
    state: address.State || null,
    zip: address.ZIP || address.Zip || null,
    image: general.LogoURL || null,
    ipoDate: profile?.inceptionDate || general.IPODate || null,
    isEtf: profile?.isEtf === true,
    isFund: profile?.isFund === true,
    isAdr: typeText.includes('adr'),
    isActivelyTrading: typeof general.IsDelisted === 'boolean' ? !general.IsDelisted : null,
  };
}

/**
 * GET /api/v1/market/profile?symbol=DBXT.DE
 * Ritorna:
 * {
 *   asOf: ISO,
 *   symbol: "DBXT.DE",
 *   item: { ...profilo normalizzato... }
 * }
 */
async function getMarketProfile(req, res) {
  try {
    const resolved = await resolveMarketRequestSymbol(req, { traceId: 'market-profile' });
    const { symbol, isin } = resolved;
    if (!symbol) {
      return res.status(isin ? 404 : 400).json({ error: isin ? 'ISIN_NOT_RESOLVED' : 'MISSING_SYMBOL', isin });
    }

    const profile = await fetchSecurityProfile(symbol, { includeDetails: true });
    if (!profile) throw new Error('EODHD profile unavailable');
    const item = buildMarketProfileItem(profile);

    return res.json({
      asOf: new Date().toISOString(),
      symbol,
      isin: isin || item?.isin || null,
      item,
    });
  } catch (e) {
    const msg = String(e?.message || e);
    if (msg.toLowerCase().includes('aborted') || msg.toLowerCase().includes('abort')) {
      return res.status(504).json({ error: 'EODHD_TIMEOUT', message: msg });
    }
    return res.status(502).json({ error: 'EODHD_PROFILE_FAILED', message: msg });
  }
}

// -------------------------------
// HISTORY (LONG-TERM TREND)
// -------------------------------

// cache in-memory semplice: ok per dev / single instance
const _cache = new Map(); // key -> { exp:number, value:any }
function cacheGet(key) {
  const hit = _cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.exp) {
    _cache.delete(key);
    return null;
  }
  return hit.value;
}
function cacheSet(key, value, ttlMs) {
  _cache.set(key, { exp: Date.now() + ttlMs, value });
}

// Preserve both ends of the measurement window when the chart has room.
function downsample(points, maxPoints) {
  const m = Number(maxPoints);
  if (!Number.isFinite(m) || m <= 0) return points;
  const count = Math.max(1, Math.floor(m));
  if (points.length <= count) return points;
  if (count === 1) return [points[points.length - 1]];
  return Array.from({ length: count }, (_, index) => points[Math.floor((index * (points.length - 1)) / (count - 1))]);
}

function normalizeHistoryAdjustment(adj) {
  if (adj === 'full') return 'full';
  if (adj === 'light') return 'light';
  return 'dividend';
}

function compareDatesAsc(a, b) {
  if (a.date < b.date) return -1;
  if (a.date > b.date) return 1;
  return 0;
}

async function fetchHistoryEodhd(symbol, { adj = 'dividend' } = {}) {
  const now = new Date();
  const from = new Date(now.getTime() - 5 * 366 * 24 * 60 * 60 * 1000);
  const fromDate = from.toISOString().slice(0, 10);
  const toDate = now.toISOString().slice(0, 10);
  const [data, generalPayload] = await Promise.all([
    eodhdGet(`/eod/${encodeURIComponent(symbol)}`, {
      from: fromDate,
      to: toDate,
      period: 'd',
      order: 'a',
    }),
    eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(symbol)}`, { filter: 'General' }).catch(() => null),
  ]);
  if (!Array.isArray(data) || !data.length) throw new Error('EODHD history unavailable');
  const useAdjustedClose = normalizeHistoryAdjustment(adj) !== 'light';
  let general = null;
  if (Array.isArray(generalPayload)) {
    general = generalPayload.find((row) => row && typeof row === 'object') || null;
  } else if (generalPayload && typeof generalPayload === 'object') {
    general = generalPayload;
  }
  const currency = String(general?.CurrencyCode || general?.Currency || '').trim();
  const providerCurrency = currency === 'GBp' || /^[A-Z]{3}$/i.test(currency) ? currency : null;
  if (symbol.toUpperCase().endsWith('.LSE') && !providerCurrency) {
    throw createHistoricalPriceError(
      'PORTFOLIO_HISTORY_QUOTE_UNIT_UNAVAILABLE',
      `Authoritative quote unit is unavailable for ${symbol}.`,
      { symbol }
    );
  }
  const normalizedUnit = normalizeQuoteUnit(1, providerCurrency);
  const unit = {
    rawQuoteUnit: providerCurrency,
    normalizedCurrency: normalizedUnit.ccy || null,
    unitScale: normalizedUnit.px,
    unitSource: providerCurrency ? 'eodhd_general' : 'unavailable',
  };
  const rawBars = data
    .map((row) => {
      const date = typeof row?.date === 'string' ? row.date.slice(0, 10) : null;
      const providerClose = finiteNumberOrNull(row?.close);
      const providerAdjustedClose = finiteNumberOrNull(row?.adjusted_close);
      const priceField = useAdjustedClose && providerAdjustedClose > 0 ? 'adjusted_close' : 'close';
      const close = priceField === 'adjusted_close' ? providerAdjustedClose : providerClose;
      if (!date || !Number.isFinite(Date.parse(date)) || date < fromDate || date > toDate || !(close > 0)) return null;
      return { date, close, priceField, providerClose, providerAdjustedClose, volume: finiteNumberOrNull(row?.volume) };
    })
    .filter(Boolean)
    .sort(compareDatesAsc);
  if (!rawBars.length) throw new Error('EODHD history unavailable in the requested window');
  assertHistoricalPriceWindow(rawBars, symbol);
  return {
    points: rawBars.map((bar) => ({
      date: bar.date,
      close: normalizeQuoteUnit(bar.close, providerCurrency).px,
      volume: bar.volume,
      priceProvenance: {
        field: bar.priceField,
        rawValue: bar.close,
        providerClose: bar.providerClose,
        providerAdjustedClose: bar.providerAdjustedClose,
      },
    })),
    unit,
    priceBasis: rawBars[0].priceField,
  };
}

/**
 * GET /api/v1/market/history?symbol=DBXT.DE&adj=dividend&maxPoints=600
 *
 * Query:
 * - symbol (required)
 * - adj: "dividend" | "light" | "full" (default "dividend")
 * - maxPoints: numero max punti per il chart (default 600)
 *
 * Ritorna:
 * {
 *   asOf: ISO,
 *   symbol: "DBXT.DE",
 *   adj: "dividend",
 *   points: [
 *     { date: "2021-01-04", close: 123.45, volume: 123456, perfPct: 0.0, index100: 100.0 },
 *     ...
 *   ]
 * }
 */
async function getMarketHistory(req, res) {
  try {
    const resolved = await resolveMarketRequestSymbol(req, { traceId: 'market-history' });
    const { symbol, isin } = resolved;
    if (!symbol) {
      return res.status(isin ? 404 : 400).json({ error: isin ? 'ISIN_NOT_RESOLVED' : 'MISSING_SYMBOL', isin });
    }

    const adjRaw = String(req.query.adj || 'dividend')
      .trim()
      .toLowerCase();
    const adj = normalizeHistoryAdjustment(adjRaw);

    const maxPoints = Number(req.query.maxPoints || 600);

    // lungo periodo: cambia 1 volta al giorno -> cache tranquilla
    const ttlMs = 6 * 60 * 60 * 1000; // 6h (puoi portarla a 24h)

    const cacheKey = `marketHistory:verifiedUnits:${symbol}:${adj}:${maxPoints}`;
    const cached = cacheGet(cacheKey);
    if (cached) {
      return res.json(isin && !cached.isin ? { ...cached, isin } : cached);
    }

    const { points: normalized, unit, priceBasis } = await fetchHistoryEodhd(symbol, { adj });
    const series = downsample(normalized, maxPoints);

    // Sampling must not move the origin of the measured return.
    const base = normalized[0].close;
    const points = series.map((p) => {
      const perfPct = (p.close / base - 1) * 100;
      const index100 = (p.close / base) * 100;
      return { ...p, perfPct, index100 };
    });

    const payload = {
      asOf: new Date().toISOString(),
      symbol,
      isin: isin || null,
      adj,
      currency: unit.normalizedCurrency,
      dataMethod: {
        source: 'provider_historical_closes',
        coverage: 100,
        priceBasis,
        priceUnit: unit,
        originDate: normalized[0].date,
        originClose: base,
        limitations: priceBasis === 'close' ? ['Unadjusted price changes do not account for splits or distributions.'] : [],
      },
      points,
    };

    cacheSet(cacheKey, payload, ttlMs);
    return res.json(payload);
  } catch (e) {
    const msg = String(e?.message || e);
    if (msg.toLowerCase().includes('aborted') || msg.toLowerCase().includes('abort')) {
      return res.status(504).json({ error: 'EODHD_TIMEOUT', message: msg });
    }
    const integrityFailure = String(e?.code || '').startsWith('PORTFOLIO_HISTORY_');
    return res.status(502).json({
      error: 'EODHD_HISTORY_FAILED',
      message: msg,
      ...(integrityFailure
        ? {
            reasonCode: e.code,
            points: [],
            dataMethod: { source: 'provider_historical_closes', coverage: 0, limitations: [msg] },
          }
        : {}),
    });
  }
}

module.exports = {
  buildMarketProfileItem,
  getMarketProfile,
  getMarketHistory,
};
