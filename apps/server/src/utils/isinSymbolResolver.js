require('dotenv').config();

const logger = require('../config/logger');
const { eodhdGet } = require('./eodhdClient');

const EUROPEAN_EXCHANGE_PRIORITY = Object.freeze(['XETRA', 'LSE', 'SW', 'VX', 'AS', 'PA', 'MI', 'CO', 'F']);
const EUROPEAN_EXCHANGES = new Set(EUROPEAN_EXCHANGE_PRIORITY);

function normalizeIsin(value) {
  const normalized = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return /^[A-Z0-9]{12}$/.test(normalized) ? normalized : '';
}

function normalizeSymbol(value) {
  return typeof value === 'string' && value.trim() ? value.trim().toUpperCase() : '';
}

function normalizeCurrency(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (raw === 'GBp' || raw.toUpperCase() === 'GBX') return 'GBP';
  const normalized = raw.toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : null;
}

function exchangeSuffix(symbol) {
  const normalized = normalizeSymbol(symbol);
  const separator = normalized.lastIndexOf('.');
  return separator >= 0 ? normalized.slice(separator + 1) : '';
}

function isEuropeanListing(candidate) {
  return EUROPEAN_EXCHANGES.has(exchangeSuffix(candidate?.symbol));
}

function isFundLike(value) {
  return /ETF|ETC|FUND/.test(
    String(value || '')
      .trim()
      .toUpperCase()
  );
}

function normalizeHint(value) {
  if (typeof value === 'string') return { symbol: normalizeSymbol(value), quoteCurrency: null, kind: null };
  return {
    symbol: normalizeSymbol(value?.symbol || value?.ticker),
    quoteCurrency: normalizeCurrency(value?.quoteCurrency || value?.priceCcy || value?.currency),
    kind: typeof value?.kind === 'string' ? value.kind.trim().toUpperCase() : null,
  };
}

function buildSymbolHintsByIsin(rows) {
  const hints = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const isin = normalizeIsin(row?.isin);
    const hint = normalizeHint({
      symbol: row?.symbol || row?.ticker,
      quoteCurrency: row?.quoteCurrency || row?.priceCcy || row?.currency || row?.marketData?.currency,
      kind: row?.k || row?.kind || row?.assetType || row?.productType,
    });
    if (isin && (hint.symbol || hint.quoteCurrency || hint.kind) && !hints.has(isin)) hints.set(isin, hint);
  });
  return hints;
}

function readHint(hints, isin) {
  if (hints instanceof Map) return normalizeHint(hints.get(isin));
  if (hints && typeof hints === 'object') return normalizeHint(hints[isin]);
  return normalizeHint(null);
}

async function loadUniverseSymbolHints(db, isins) {
  if (!db || !isins.length) return new Map();
  const rows = await db
    .collection('universe_assets')
    .find(
      { $or: [{ isin: { $in: isins } }, { _id: { $in: isins } }] },
      { projection: { _id: 1, isin: 1, symbol: 1, quoteCurrency: 1, k: 1 } }
    )
    .toArray();

  const hints = new Map();
  rows.forEach((row) => {
    const isin = normalizeIsin(row?.isin || row?._id);
    const hint = normalizeHint({ symbol: row?.symbol, quoteCurrency: row?.quoteCurrency, kind: row?.k });
    if (isin && hint.symbol) hints.set(isin, hint);
  });
  return hints;
}

function rowsFromPayload(payload) {
  if (Array.isArray(payload?.data)) return payload.data;
  return Array.isArray(payload) ? payload : [];
}

function mappingRows(payload, isin) {
  const rows = rowsFromPayload(payload);
  return rows
    .map((row) => ({ symbol: normalizeSymbol(row?.symbol), isin: normalizeIsin(row?.isin) }))
    .filter((row) => row.symbol && row.isin === isin);
}

function generalRow(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const general = payload.General && typeof payload.General === 'object' ? payload.General : payload;
  return {
    symbol: normalizeSymbol(general.PrimaryTicker),
    isin: normalizeIsin(general.ISIN),
    currency: normalizeCurrency(general.CurrencyCode || general.Currency),
    type: typeof general.Type === 'string' ? general.Type.trim() : null,
  };
}

function mergeCandidates(rows) {
  const bySymbol = new Map();
  rows.forEach((row) => {
    const symbol = normalizeSymbol(row?.symbol);
    if (!symbol) return;
    bySymbol.set(symbol, { ...(bySymbol.get(symbol) || {}), ...row, symbol });
  });
  return [...bySymbol.values()];
}

function rankCandidates(candidates, hint, primarySymbol) {
  const fundLike = isFundLike(hint?.kind) || candidates.some((candidate) => isFundLike(candidate.type));
  const european = fundLike ? candidates.filter(isEuropeanListing) : [];
  const eligible = european.length ? european : candidates;
  return [...eligible].sort((left, right) => {
    const score = (candidate) => {
      let value = 0;
      if (candidate.symbol === primarySymbol) value += 10_000;
      if (candidate.isPrimary) value += 5_000;
      if (hint?.quoteCurrency && candidate.currency === hint.quoteCurrency) value += 1_000;
      if (fundLike && isEuropeanListing(candidate)) value += 500;
      const exchangeRank = EUROPEAN_EXCHANGE_PRIORITY.indexOf(exchangeSuffix(candidate.symbol));
      if (exchangeRank >= 0) value += EUROPEAN_EXCHANGE_PRIORITY.length - exchangeRank;
      return value;
    };
    return score(right) - score(left) || left.symbol.localeCompare(right.symbol);
  });
}

async function resolveExternalIsin(isin, hint = null) {
  const mappingPayload = await eodhdGet('/id-mapping', {
    'filter[isin]': isin,
    'page[limit]': 100,
    'page[offset]': 0,
  });
  let candidates = mergeCandidates(mappingRows(mappingPayload, isin));
  if (!candidates.length) return { symbol: null, candidates: [], source: 'eodhd' };

  const initial = rankCandidates(candidates, hint, null)[0];
  const primary = generalRow(
    await eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(initial.symbol)}`, { filter: 'General' })
  );

  const primarySymbol = primary?.isin === isin ? primary.symbol : null;
  if (primarySymbol) {
    candidates = mergeCandidates([
      ...candidates,
      { symbol: primarySymbol, isin, currency: primary.currency, type: primary.type, isPrimary: true },
    ]);
  }
  const ranked = rankCandidates(candidates, hint, primarySymbol);
  return { symbol: ranked[0]?.symbol || null, candidates: ranked.map((row) => row.symbol), source: 'eodhd' };
}

async function asyncPool(limit, items, iterator) {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(Math.max(1, limit), queue.length) }, async () => {
    while (queue.length) await iterator(queue.shift());
  });
  await Promise.all(workers);
}

async function resolveLocalHints(isins, options) {
  const explicit = new Map();
  isins.forEach((isin) => {
    const hint = readHint(options.symbolHintsByIsin, isin);
    if (hint.symbol) explicit.set(isin, hint);
  });
  const unresolved = isins.filter((isin) => !explicit.has(isin));
  const database = await loadUniverseSymbolHints(options.db, unresolved);
  return { explicit, database };
}

async function resolveSymbolCandidates(isins, options = {}) {
  const normalized = [...new Set((Array.isArray(isins) ? isins : []).map(normalizeIsin).filter(Boolean))];
  const result = {};
  const { explicit, database } = await resolveLocalHints(normalized, options);
  const unresolved = [];

  normalized.forEach((isin) => {
    const contextualHint = readHint(options.symbolHintsByIsin, isin);
    const local = explicit.get(isin) || database.get(isin) || null;
    result[isin] = local?.symbol ? [local.symbol] : [];
    if (!local) {
      unresolved.push({ isin, hint: local || contextualHint });
    }
  });

  await asyncPool(options.concurrency || 5, unresolved, async ({ isin, hint }) => {
    try {
      const external = await resolveExternalIsin(isin, hint);
      result[isin] = [...new Set([...result[isin], ...external.candidates])];
      if (options.throwOnMissing && !result[isin].length) {
        const error = new Error('No symbol resolved for ISIN');
        error.code = 'ISIN_SYMBOL_NOT_FOUND';
        throw error;
      }
    } catch (error) {
      logger.warn('isin_symbol_resolution_failed', {
        provider: 'eodhd',
        status: Number(error?.status) || null,
        errorCode: error?.code || 'EODHD_SYMBOL_RESOLUTION_FAILED',
        errorType: error?.name || 'Error',
      });
      if (options.throwOnMissing && !result[isin].length) throw error;
    }
  });
  return result;
}

async function isinListToSymbolMap(isins, options = {}) {
  const candidates = await resolveSymbolCandidates(isins, options);
  return Object.fromEntries(Object.entries(candidates).map(([isin, symbols]) => [isin, symbols[0] || null]));
}

module.exports = {
  buildSymbolHintsByIsin,
  isinListToSymbolMap,
};
