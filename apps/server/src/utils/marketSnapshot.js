const { eodhdGet } = require('./eodhdClient');

const EOD_FALLBACK_LOOKBACK_DAYS = 14;
const EOD_FALLBACK_MAX_AGE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

function normalizeQuoteUnit(px, ccy) {
  const raw = String(ccy || '').trim();
  const normalizedCurrency = raw.toUpperCase();
  if (raw === 'GBp' || normalizedCurrency === 'GBX') return { px: px / 100, ccy: 'GBP' };
  return { px, ccy: normalizedCurrency };
}

function normalizeSymbol(symbol) {
  return typeof symbol === 'string' && symbol.trim() ? symbol.trim().toUpperCase() : '';
}

function firstRecord(payload) {
  if (Array.isArray(payload)) return payload.find((row) => row && typeof row === 'object') || null;
  return payload && typeof payload === 'object' ? payload : null;
}

function toIsoDate(date) {
  return date.toISOString().slice(0, 10);
}

function parseEodRows(payload) {
  return (Array.isArray(payload) ? payload : [])
    .map((row) => ({
      date: typeof row?.date === 'string' ? row.date.slice(0, 10) : null,
      close: Number(row?.close ?? row?.adjusted_close),
    }))
    .filter((row) => row.date && Number.isFinite(row.close) && row.close > 0)
    .sort((a, b) => b.date.localeCompare(a.date));
}

function logEodFallback({ isin = null, symbol, traceId, reason = 'realtime_close_unavailable', realtimeClose, fallback }) {
  try {
    // Lazy loading keeps this utility usable in isolated tests without loading app config.
    // eslint-disable-next-line global-require
    const logger = require('../config/logger');
    logger.warn(
      '[market-data-fallback] event=eod_fallback trace=%s provider=eodhd isin=%s symbol=%s reason=%s realtimeClose=%s eodDate=%s eodPrice=%s',
      traceId || 'n/a',
      isin || 'n/a',
      symbol,
      reason,
      realtimeClose == null ? 'missing' : String(realtimeClose),
      fallback.asOf,
      fallback.price
    );
  } catch {
    // Pricing must never fail because diagnostic logging is unavailable.
  }
}

async function fetchRecentEodClose(symbol, { now = new Date(), maxAgeDays = EOD_FALLBACK_MAX_AGE_DAYS } = {}) {
  const normalizedSymbol = normalizeSymbol(symbol);
  if (!normalizedSymbol || !(now instanceof Date) || Number.isNaN(now.getTime())) return null;

  const from = new Date(now.getTime() - EOD_FALLBACK_LOOKBACK_DAYS * DAY_MS);

  try {
    const payload = await eodhdGet(`/eod/${encodeURIComponent(normalizedSymbol)}`, {
      from: toIsoDate(from),
      to: toIsoDate(now),
      period: 'd',
      order: 'd',
    });
    const latest = parseEodRows(payload)[0] || null;
    if (!latest) return null;

    const latestTimestamp = Date.parse(`${latest.date}T00:00:00.000Z`);
    if (!Number.isFinite(latestTimestamp)) return null;
    const ageDays = Math.floor((now.getTime() - latestTimestamp) / DAY_MS);
    if (ageDays < -1 || ageDays > maxAgeDays) return null;

    return {
      price: latest.close,
      asOf: latest.date,
      source: 'eodhd_eod_fallback',
    };
  } catch {
    return null;
  }
}

async function symbolToSnapshot(symbol, { isin = null, traceId = null, now = new Date() } = {}) {
  const normalizedSymbol = normalizeSymbol(symbol);
  if (!normalizedSymbol) return null;

  try {
    const [generalPayload, realtimeResult] = await Promise.all([
      eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(normalizedSymbol)}`, { filter: 'General' }),
      eodhdGet(`/real-time/${encodeURIComponent(normalizedSymbol)}`)
        .then((payload) => ({ payload, failed: false }))
        .catch(() => ({ payload: null, failed: true })),
    ]);
    const general = firstRecord(generalPayload);
    const realtime = firstRecord(realtimeResult.payload);
    const currency = general?.CurrencyCode || general?.Currency;
    if (!currency) return null;

    const realtimePrice = Number(realtime?.close);
    const hasRealtimePrice = Number.isFinite(realtimePrice) && realtimePrice > 0;
    const fallback = hasRealtimePrice ? null : await fetchRecentEodClose(normalizedSymbol, { now });
    const price = hasRealtimePrice ? realtimePrice : fallback?.price;
    if (!(Number.isFinite(price) && price > 0)) return null;

    if (fallback) {
      logEodFallback({
        isin,
        symbol: normalizedSymbol,
        traceId,
        reason: realtimeResult.failed ? 'realtime_request_failed' : 'realtime_close_unavailable',
        realtimeClose: realtime?.close,
        fallback,
      });
    }

    const normalized = normalizeQuoteUnit(price, currency);
    return {
      px: normalized.px,
      ccy: normalized.ccy || null,
      ex: typeof general?.Exchange === 'string' ? general.Exchange : null,
      priceSource: fallback?.source || 'eodhd_realtime',
      priceAsOf: fallback?.asOf || null,
    };
  } catch {
    return null;
  }
}

module.exports = {
  EOD_FALLBACK_MAX_AGE_DAYS,
  fetchRecentEodClose,
  logEodFallback,
  normalizeQuoteUnit,
  symbolToSnapshot,
};
