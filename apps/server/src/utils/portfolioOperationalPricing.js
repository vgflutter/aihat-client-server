const { eodhdGet } = require('./eodhdClient');
const { normalizeQuoteUnit } = require('./marketSnapshot');

function normalizeIsin(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function normalizeSymbol(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function normalizeCurrency(value) {
  const currency = typeof value === 'string' ? value.trim() : '';
  return currency || null;
}

// GBP stored in a catalog/holding can be a normalized currency rather than the
// raw London quote unit. Confirm that unit before pairing it with an EOD price.
async function resolveEodQuoteCurrency(symbol, quoteCurrency) {
  const currency = normalizeCurrency(quoteCurrency);
  if (!normalizeSymbol(symbol).endsWith('.LSE') || currency === 'GBp' || currency?.toUpperCase() !== 'GBP') {
    return currency;
  }

  const general = await eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(symbol)}`, { filter: 'General' });
  const providerCurrency = normalizeCurrency(general?.CurrencyCode || general?.Currency);
  if (providerCurrency === 'GBp' || providerCurrency?.toUpperCase() === 'GBX') return providerCurrency;
  return providerCurrency?.toUpperCase() === 'GBP' ? 'GBP' : null;
}

function normalizeText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function inferAssetClassFromKind(value) {
  const kind = normalizeText(value)?.toUpperCase();
  if (kind === 'ETF_EQ' || kind === 'STOCK') return 'equities';
  if (kind === 'ETF_BD' || kind === 'BOND') return 'bonds';
  if (kind === 'ETF_MM') return 'cash';
  if (kind === 'ETF_CM' || kind === 'ETC') return 'commodities';
  return null;
}

function parseLastClose(payload) {
  if (typeof payload === 'number' || typeof payload === 'string') {
    const value = Number(payload);
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  if (Array.isArray(payload)) {
    const row = payload.find((entry) => entry && typeof entry === 'object');
    const value = Number(row?.adjusted_close ?? row?.close);
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  if (payload && typeof payload === 'object') {
    const value = Number(payload.adjusted_close ?? payload.close);
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  return null;
}

async function mapWithConcurrency(items, limit, iteratorFn) {
  const rows = Array.isArray(items) ? items : [];
  const results = new Array(rows.length);
  let cursor = 0;

  async function worker() {
    const index = cursor;
    cursor += 1;
    if (index >= rows.length) return;
    results[index] = await iteratorFn(rows[index], index);
    return worker();
  }

  await Promise.all(Array.from({ length: Math.min(Math.max(1, Number(limit) || 1), rows.length) }, () => worker()));
  return results;
}

/**
 * Pricing operativo per create/import/rebalance:
 * - simbolo e valuta provengono dall'universo Mongo;
 * - il prezzo è l'ultimo close EOD persistito dalla cache EODHD;
 * - usa General solo per distinguere GBP da pence sulle quotazioni londinesi; mai real-time.
 */
async function resolveUniverseEodPriceMap(isins, { db, concurrency = 6 } = {}) {
  const normalizedIsins = [...new Set((Array.isArray(isins) ? isins : []).map(normalizeIsin).filter(Boolean))];
  if (!db || !normalizedIsins.length) return new Map();

  const assets = await db
    .collection('universe_assets')
    .find({ _id: { $in: normalizedIsins } }, { projection: { _id: 1, isin: 1, symbol: 1, quoteCurrency: 1 } })
    .toArray();

  const rows = await mapWithConcurrency(assets, concurrency, async (asset) => {
    const isin = normalizeIsin(asset?.isin || asset?._id);
    const symbol = normalizeSymbol(asset?.symbol);
    const quoteCurrency = normalizeCurrency(asset?.quoteCurrency);
    if (!isin || !symbol || !quoteCurrency) return null;

    try {
      const payload = await eodhdGet(`/eod/${encodeURIComponent(symbol)}`, { filter: 'last_close' });
      const rawPrice = parseLastClose(payload);
      if (!rawPrice) return null;
      const rawQuoteCurrency = await resolveEodQuoteCurrency(symbol, quoteCurrency);
      if (!rawQuoteCurrency) return null;
      const normalized = normalizeQuoteUnit(rawPrice, rawQuoteCurrency);
      const price = Number(normalized?.px);
      if (!Number.isFinite(price) || price <= 0 || !normalized?.ccy) return null;

      return [
        isin,
        {
          symbol,
          price,
          currency: normalized.ccy,
          source: 'eodhd_eod_last_close',
          priceSource: 'eodhd_eod_last_close',
          priceAsOf: null,
          fetchedAt: new Date().toISOString(),
        },
      ];
    } catch {
      return null;
    }
  });

  return new Map(rows.filter(Boolean));
}

/**
 * Pricing EOD delle holdings gia' salvate:
 * - preferisce simbolo e valuta persistiti nella holding;
 * - completa i metadati mancanti dall'universo Mongo;
 * - usa l'ultimo close EOD e verifica l'unità GBP/GBX ambigua su LSE; mai real-time.
 */
async function resolvePortfolioHoldingEodPriceMap(holdings, { db, concurrency = 6 } = {}) {
  const normalizedHoldings = (Array.isArray(holdings) ? holdings : [])
    .map((holding) => ({
      holding,
      isin: normalizeIsin(holding?.isin),
    }))
    .filter((row) => row.isin);
  if (!db || !normalizedHoldings.length) return new Map();

  const isins = [...new Set(normalizedHoldings.map((row) => row.isin))];
  const assets = await db
    .collection('universe_assets')
    .find(
      { $or: [{ _id: { $in: isins } }, { isin: { $in: isins } }] },
      { projection: { _id: 1, isin: 1, symbol: 1, quoteCurrency: 1 } }
    )
    .toArray();
  const assetByIsin = new Map(
    assets.map((asset) => [normalizeIsin(asset?.isin || asset?._id), asset]).filter(([isin]) => Boolean(isin))
  );

  const rows = await mapWithConcurrency(normalizedHoldings, concurrency, async ({ holding, isin }) => {
    const fallbackAsset = assetByIsin.get(isin) || null;
    const symbol = normalizeSymbol(holding?.symbol || fallbackAsset?.symbol);
    const quoteCurrency = normalizeCurrency(holding?.m?.ccy || fallbackAsset?.quoteCurrency);
    if (!symbol || !quoteCurrency) return null;

    try {
      const payload = await eodhdGet(`/eod/${encodeURIComponent(symbol)}`, { filter: 'last_close' });
      const rawPrice = parseLastClose(payload);
      if (!rawPrice) return null;
      const rawQuoteCurrency = await resolveEodQuoteCurrency(symbol, quoteCurrency);
      if (!rawQuoteCurrency) return null;
      const normalized = normalizeQuoteUnit(rawPrice, rawQuoteCurrency);
      const price = Number(normalized?.px);
      if (!Number.isFinite(price) || price <= 0 || !normalized?.ccy) return null;

      return [
        isin,
        {
          symbol,
          price,
          currency: normalized.ccy,
          source: 'eodhd_eod_last_close',
          priceSource: 'eodhd_eod_last_close',
          priceAsOf: null,
          fetchedAt: new Date().toISOString(),
        },
      ];
    } catch {
      return null;
    }
  });

  return new Map(rows.filter(Boolean));
}

/**
 * Resolver operativo per l'enrichment finale delle proposte create:
 * completa prezzo, simbolo e classificazione usando soltanto Mongo + ultimo close EOD.
 */
async function resolvePortfolioOperationalAssetMap(
  isins,
  { db, concurrency = 6, setId = 'universe_set_default_v1', taxonomyId = 'universe_taxonomy_v2_1' } = {}
) {
  const normalizedIsins = [...new Set((Array.isArray(isins) ? isins : []).map(normalizeIsin).filter(Boolean))];
  if (!db || !normalizedIsins.length) return new Map();

  const [priceByIsin, assets, memberships, taxonomy] = await Promise.all([
    resolveUniverseEodPriceMap(normalizedIsins, { db, concurrency }),
    db
      .collection('universe_assets')
      .find(
        { $or: [{ _id: { $in: normalizedIsins } }, { isin: { $in: normalizedIsins } }] },
        { projection: { _id: 1, isin: 1, k: 1, l: 1 } }
      )
      .toArray(),
    db
      .collection('universe_memberships')
      .find({
        setId,
        taxonomyId,
        enabled: true,
        isin: { $in: normalizedIsins },
      })
      .toArray(),
    db.collection('universe_sets').findOne({ _id: taxonomyId }, { projection: { categories: 1 } }),
  ]);

  const assetByIsin = new Map(
    assets.map((asset) => [normalizeIsin(asset?.isin || asset?._id), asset]).filter(([isin]) => Boolean(isin))
  );
  const membershipRowsByIsin = new Map();
  memberships.forEach((membership) => {
    const isin = normalizeIsin(membership?.isin);
    if (!isin) return;
    const rows = membershipRowsByIsin.get(isin) || [];
    rows.push(membership);
    membershipRowsByIsin.set(isin, rows);
  });
  const categoryById = new Map(
    (Array.isArray(taxonomy?.categories) ? taxonomy.categories : [])
      .map((category) => [normalizeText(category?.id), category])
      .filter(([categoryId]) => Boolean(categoryId))
  );

  const entries = normalizedIsins
    .map((isin) => {
      const price = priceByIsin.get(isin);
      const asset = assetByIsin.get(isin);
      const membershipRows = membershipRowsByIsin.get(isin) || [];
      const membership = membershipRows.length === 1 ? membershipRows[0] : null;
      const categoryId = normalizeText(membership?.categoryId);
      const category = categoryId ? categoryById.get(categoryId) || null : null;
      const assetClass = normalizeText(category?.assetClass) || inferAssetClassFromKind(asset?.k);
      if (!price || !asset || !assetClass) return null;

      return [
        isin,
        {
          ...price,
          isin,
          name: normalizeText(asset?.l),
          assetClass,
          categoryId,
          classificationSource: category ? 'mongo_taxonomy' : 'mongo_asset_kind',
          classificationConfidence: category ? 'high' : 'medium',
          provider: 'eodhd',
          providerStatus: 'verified',
          inUniverse: Boolean(membership),
          historicalAvailable: null,
          historyPoints: null,
          missing: [],
        },
      ];
    })
    .filter(Boolean);

  return new Map(entries);
}

// Imports can contain valid instruments outside the construction universe. Resolve
// those by ISIN on the server, then price them with the same EOD policy as catalog assets.
async function resolveImportedPortfolioOperationalAssetMap(isins, options = {}) {
  const result = await resolvePortfolioOperationalAssetMap(isins, options);
  const unresolved = [...new Set((Array.isArray(isins) ? isins : []).map(normalizeIsin).filter(Boolean))].filter(
    (isin) => !result.has(isin)
  );
  if (!unresolved.length) return result;

  // eslint-disable-next-line global-require
  const { resolvePortfolioAssetMap } = require('./marketDataResolver');
  const providerMap = await resolvePortfolioAssetMap(unresolved, {
    db: options.db,
    concurrency: options.concurrency,
    traceId: options.traceId,
    validateHistory: true,
    includeFundDetails: true,
    requireClassification: true,
  });
  await mapWithConcurrency(unresolved, options.concurrency || 6, async (isin) => {
    const asset = providerMap.get(isin);
    if (asset?.providerStatus !== 'verified' || !asset.symbol || !asset.currency || !asset.assetClass) return;
    try {
      const payload = await eodhdGet(`/eod/${encodeURIComponent(asset.symbol)}`, { filter: 'last_close' });
      const rawQuoteCurrency = await resolveEodQuoteCurrency(asset.symbol, asset.quoteCurrency || asset.currency);
      if (!rawQuoteCurrency) return;
      const normalized = normalizeQuoteUnit(parseLastClose(payload), rawQuoteCurrency);
      if (!(normalized?.px > 0) || !normalized?.ccy) return;
      result.set(isin, {
        ...asset,
        price: normalized.px,
        currency: normalized.ccy,
        priceSource: 'eodhd_eod_last_close',
        priceAsOf: null,
        priceFallbackUsed: false,
        fetchedAt: new Date().toISOString(),
      });
    } catch {
      // Missing authoritative EOD prices remain unresolved and fail enrichment.
    }
  });
  return result;
}

async function getEodFxRate(fromCcy, toCcy, cache = {}) {
  const from = typeof fromCcy === 'string' ? fromCcy.trim().toUpperCase() : '';
  const to = typeof toCcy === 'string' ? toCcy.trim().toUpperCase() : '';
  if (!from || !to || from === to) {
    return { pair: `${from}_${to}`, rate: 1, asOf: null };
  }

  const key = `${from}_${to}`;
  if (cache[key]) return cache[key];

  async function fetchPair(left, right) {
    try {
      const payload = await eodhdGet(`/eod/${encodeURIComponent(`${left}${right}.FOREX`)}`, {
        filter: 'last_close',
      });
      return parseLastClose(payload);
    } catch {
      return null;
    }
  }

  let rate = await fetchPair(from, to);
  if (!rate) {
    const reverseRate = await fetchPair(to, from);
    if (!reverseRate) throw new Error(`EOD FX not available for ${key}`);
    rate = 1 / reverseRate;
  }

  const result = { pair: key, rate, asOf: null };
  Object.assign(cache, { [key]: result });
  return result;
}

module.exports = {
  getEodFxRate,
  parseLastClose,
  resolvePortfolioHoldingEodPriceMap,
  resolveImportedPortfolioOperationalAssetMap,
  resolvePortfolioOperationalAssetMap,
  resolveUniverseEodPriceMap,
};
