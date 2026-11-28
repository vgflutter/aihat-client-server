require('dotenv').config();

const logger = require('../config/logger');
const {
  buildClassicUniverseMembershipFilterFromCategories,
  findUniverseTaxonomy,
} = require('../services/universeTaxonomy.service');
const { fetchRecentEodClose, logEodFallback, normalizeQuoteUnit } = require('./marketSnapshot');
const { buildSymbolHintsByIsin, isinListToSymbolMap } = require('./isinSymbolResolver');
const { eodhdGet } = require('./eodhdClient');
const { fetchEodhdEtfData } = require('./eodhdEtfData');

const DEFAULT_UNIVERSE_SET_ID = 'universe_set_default_v1';
const DEFAULT_UNIVERSE_TAXONOMY_ID = 'universe_taxonomy_v2_1';

async function asyncPool(limit, arr, iteratorFn) {
  const ret = [];
  const executing = new Set();

  for (const item of arr) {
    const p = Promise.resolve().then(() => iteratorFn(item));
    ret.push(p);
    executing.add(p);

    const clean = () => executing.delete(p);
    p.then(clean).catch(clean);

    if (executing.size >= limit) {
      await Promise.race(executing);
    }
  }

  return Promise.all(ret);
}

function normalizeIsin(isin) {
  return typeof isin === 'string' ? isin.trim().toUpperCase() : '';
}

function normalizeCurrency(currency) {
  const value = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(value) ? value : null;
}

function parseFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeSymbol(symbol) {
  return typeof symbol === 'string' && symbol.trim() ? symbol.trim().toUpperCase() : '';
}

function pickRecord(value) {
  if (Array.isArray(value)) return value.find((row) => row && typeof row === 'object') || null;
  return value && typeof value === 'object' ? value : null;
}

function firstText(...values) {
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const normalized = value.trim();
    if (normalized && !['-', 'na', 'n/a', 'null'].includes(normalized.toLowerCase())) return normalized;
  }
  return null;
}

function build52WeekRange(technicals) {
  const low = parseFiniteNumber(technicals?.['52WeekLow']);
  const high = parseFiniteNumber(technicals?.['52WeekHigh']);
  return typeof low === 'number' && typeof high === 'number' ? `${low}-${high}` : null;
}

function fractionToPercent(value) {
  const parsed = parseFiniteNumber(value);
  return typeof parsed === 'number' ? parsed * 100 : null;
}

function dateParamFromDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

async function fetchHistoricalAvailability(symbol, { minPoints = 2 } = {}) {
  const normalizedSymbol = normalizeSymbol(symbol);
  if (!normalizedSymbol) {
    return {
      available: false,
      source: null,
      points: 0,
      earliestDate: null,
      latestDate: null,
      error: 'Missing symbol',
    };
  }

  const now = new Date();
  const from = new Date(now.getTime() - 540 * 24 * 60 * 60 * 1000);

  try {
    const raw = await eodhdGet(`/eod/${encodeURIComponent(normalizedSymbol)}`, {
      from: dateParamFromDate(from),
      to: dateParamFromDate(now),
      period: 'd',
      order: 'a',
    });
    const rows = (Array.isArray(raw) ? raw : [])
      .map((row) => ({
        date: typeof row?.date === 'string' ? row.date.slice(0, 10) : null,
        close: parseFiniteNumber(row?.adjusted_close ?? row?.close),
      }))
      .filter((row) => row.date && typeof row.close === 'number' && row.close > 0);
    rows.sort((a, b) => a.date.localeCompare(b.date));
    return {
      available: rows.length >= minPoints,
      source: 'eodhd',
      points: rows.length,
      earliestDate: rows[0]?.date || null,
      latestDate: rows[rows.length - 1]?.date || null,
      error: rows.length >= minPoints ? null : `EODHD returned ${rows.length} valid historical rows`,
    };
  } catch (error) {
    return {
      available: false,
      source: 'eodhd',
      points: 0,
      earliestDate: null,
      latestDate: null,
      error: error?.code || 'EODHD_HISTORY_FAILED',
    };
  }
}

async function fetchEtfMetadata(symbol) {
  const normalizedSymbol = normalizeSymbol(symbol);
  if (!normalizedSymbol) return { info: null, holdings: null, sectorWeightings: null, regionWeightings: null };
  const metadata = await fetchEodhdEtfData(normalizedSymbol).catch(() => null);
  if (!metadata) return { info: null, holdings: null, sectorWeightings: null, regionWeightings: null };
  return {
    info: metadata.info,
    holdings: metadata.holdings.slice(0, 25),
    sectorWeightings: metadata.sectorWeightings,
    regionWeightings: metadata.regionWeightings,
  };
}

async function fetchSecurityProfile(symbol, { includeDetails = false, isin = null, traceId = null, now = new Date() } = {}) {
  const normalizedSymbol = normalizeSymbol(symbol);
  if (!normalizedSymbol) return null;

  try {
    const fundamentalsPath = `/v1.1/fundamentals/${encodeURIComponent(normalizedSymbol)}`;
    const [fundamentalsPayload, realtimeResult] = await Promise.all([
      includeDetails ? eodhdGet(fundamentalsPath) : eodhdGet(fundamentalsPath, { filter: 'General' }),
      eodhdGet(`/real-time/${encodeURIComponent(normalizedSymbol)}`)
        .then((payload) => ({ payload, failed: false }))
        .catch(() => ({ payload: null, failed: true })),
    ]);
    const fundamentals = pickRecord(fundamentalsPayload);
    const general = includeDetails ? pickRecord(fundamentals?.General) : fundamentals;
    const realtime = pickRecord(realtimeResult.payload);
    if (!general) return null;

    const highlights = includeDetails ? pickRecord(fundamentals?.Highlights) || {} : {};
    const technicals = includeDetails ? pickRecord(fundamentals?.Technicals) || {} : {};
    const etfData = includeDetails ? pickRecord(fundamentals?.ETF_Data) || {} : {};

    const realtimePrice = parseFiniteNumber(realtime?.close);
    const hasRealtimePrice = typeof realtimePrice === 'number' && realtimePrice > 0;
    const fallback = hasRealtimePrice ? null : await fetchRecentEodClose(normalizedSymbol, { now });
    const rawPrice = hasRealtimePrice ? realtimePrice : fallback?.price;
    if (!(typeof rawPrice === 'number' && rawPrice > 0) || !normalizeCurrency(general.CurrencyCode)) return null;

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

    const normalized = typeof rawPrice === 'number' ? normalizeQuoteUnit(rawPrice, general.CurrencyCode) : null;
    const type = firstText(general.Type);
    const typeText = String(type || '').toLowerCase();
    const isEtf = typeText.includes('etf');

    return {
      symbol: normalizedSymbol,
      name: firstText(general.Name),
      price: normalized?.px ?? null,
      currency: normalizeCurrency(normalized?.ccy),
      exchange: firstText(general.Exchange),
      exchangeShortName: firstText(general.Exchange),
      isin: normalizeIsin(general.ISIN || etfData.ISIN),
      marketCap: parseFiniteNumber(highlights.MarketCapitalization),
      beta: parseFiniteNumber(technicals.Beta),
      lastDividend: parseFiniteNumber(highlights.DividendShare),
      range: build52WeekRange(technicals),
      sector: firstText(general.Sector),
      industry: firstText(general.Industry),
      country: firstText(etfData.Domicile, general.CountryName, general.CountryISO),
      description: firstText(general.Description),
      website: firstText(etfData.ETF_URL, etfData.Company_URL, general.WebURL),
      issuerName: firstText(etfData.Company_Name),
      totalAssets: parseFiniteNumber(etfData.TotalAssets),
      dividendYield: isEtf ? parseFiniteNumber(etfData.Yield) : fractionToPercent(highlights.DividendYield),
      earningsPerShare: parseFiniteNumber(highlights.EarningsShare),
      peRatio: parseFiniteNumber(highlights.PERatio),
      profitMarginPct: fractionToPercent(highlights.ProfitMargin),
      returnOnEquityPct: fractionToPercent(highlights.ReturnOnEquityTTM),
      movingAverage50: parseFiniteNumber(technicals['50DayMA']),
      movingAverage200: parseFiniteNumber(technicals['200DayMA']),
      dividendFrequency: firstText(etfData.Dividend_Paying_Frequency),
      inceptionDate: firstText(etfData.Inception_Date),
      domicile: firstText(etfData.Domicile),
      benchmarkIndex: firstText(etfData.Index_Name),
      ongoingChargePct: parseFiniteNumber(etfData.Ongoing_Charge),
      holdingsCount: parseFiniteNumber(etfData.Holdings_Count),
      fundCategory: firstText(general.Category),
      type,
      isEtf,
      isFund: isEtf || typeText.includes('fund'),
      priceSource: fallback?.source || 'eodhd_realtime',
      priceAsOf: fallback?.asOf || null,
      priceFallbackUsed: Boolean(fallback),
      general,
      realtime,
    };
  } catch {
    return null;
  }
}

function buildMissingFields({ symbol, profile }) {
  const missing = [];

  if (!symbol) missing.push('symbol');
  if (!profile) missing.push('profile');
  if (!profile?.name) missing.push('name');
  if (!(typeof profile?.price === 'number' && profile.price > 0)) missing.push('price');
  if (!normalizeCurrency(profile?.currency)) missing.push('currency');

  return missing;
}

function pickClassificationSource({ hasEtfData = false } = {}) {
  if (hasEtfData) return 'eodhd';
  return 'provider_inferred';
}

function classifyProviderAsset({ isin, symbol, profile, etfMetadata }) {
  const etfInfo = etfMetadata?.info || null;
  const etfHoldings = Array.isArray(etfMetadata?.holdings) ? etfMetadata.holdings : [];
  const firstHolding = etfHoldings.find((row) => row && typeof row === 'object') || null;
  const sectorNames = Array.isArray(etfMetadata?.sectorWeightings)
    ? etfMetadata.sectorWeightings
        .map((row) => firstText(row?.sector, row?.name, row?.label, row?.industry))
        .filter(Boolean)
        .slice(0, 8)
    : [];
  const text = [
    isin,
    symbol,
    profile?.name,
    profile?.sector,
    profile?.industry,
    profile?.description,
    profile?.type,
    profile?.isEtf ? 'etf' : '',
    profile?.isFund ? 'fund' : '',
    etfInfo?.name,
    etfInfo?.assetClass,
    etfInfo?.category,
    etfInfo?.family,
    etfInfo?.description,
    firstHolding?.assetClass,
    firstHolding?.sector,
    ...sectorNames,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (!text.trim()) {
    return {
      assetClass: null,
      categoryId: null,
      classificationSource: 'unknown',
      classificationConfidence: 'low',
    };
  }

  const isPlainCompanyProfile = profile?.sector && profile?.isEtf !== true && profile?.isFund !== true && !etfInfo;
  if (isPlainCompanyProfile) {
    return {
      assetClass: 'equity',
      categoryId: 'PROVIDER_FALLBACK_SINGLE_STOCK',
      classificationSource: 'provider_inferred',
      classificationConfidence: 'high',
    };
  }

  const strongCashCue = /\bovernight\b|\bmoney market\b|\bmonetary\b|\bt-bill\b|\btbill\b|\btreasury bill\b/.test(text);
  const looseCashCue = /\bcash\b/.test(text);
  const bondCue =
    /\bbond\b|\bbonds\b|\baggregate\b|\btreasury\b|\bgovernment\b|\bgov\b|\bcorporate\b|\bcredit\b|\bfixed income\b|\binflation-linked\b|\binflation linked\b|\bhigh yield\b|\bduration\b/.test(
      text
    );

  const cryptoEtpCue = /\bbitcoin\b|\bbtc\b|\bethereum\b|\bcrypto\b|\bcryptocurrency\b/.test(text);

  if (cryptoEtpCue) {
    return {
      assetClass: 'alternatives',
      categoryId: 'ALT_CRYPTO_ETP_SAT',
      classificationSource: pickClassificationSource({ hasEtfData: Boolean(etfInfo) }),
      classificationConfidence: /\bbitcoin\b|\bbtc\b|\bethereum\b/.test(text) ? 'high' : 'medium',
    };
  }

  if (strongCashCue) {
    return {
      assetClass: 'cash',
      categoryId: 'PROVIDER_FALLBACK_CASH',
      classificationSource: 'provider_inferred',
      classificationConfidence: 'medium',
    };
  }

  if (bondCue) {
    return {
      assetClass: 'bonds',
      categoryId: 'PROVIDER_FALLBACK_BONDS',
      classificationSource: pickClassificationSource({ hasEtfData: Boolean(etfInfo) }),
      classificationConfidence: 'medium',
    };
  }

  if (
    /\bgold\b|\bsilver\b|\bplatinum\b|\bpalladium\b|\bcommodity\b|\bcommodities\b|\betc\b|\bprecious metals\b/.test(text)
  ) {
    return {
      assetClass: 'commodities',
      categoryId: text.includes('gold') ? 'PROVIDER_FALLBACK_GOLD' : 'PROVIDER_FALLBACK_COMMODITIES',
      classificationSource: pickClassificationSource({ hasEtfData: Boolean(etfInfo) }),
      classificationConfidence: text.includes('gold') ? 'high' : 'medium',
    };
  }

  if (
    profile?.sector ||
    /\bequity\b|\bequities\b|\bstock\b|\bstocks\b|\bshares\b|\betf\b|\bucits\b|\bmsci\b|\bftse\b|\ball-world\b|\ball world\b|\bacwi\b|\bworld\b|\bemerging\b|\breit\b|\bdividend\b|\bgrowth\b|\bvalue\b/.test(
      text
    )
  ) {
    return {
      assetClass: 'equity',
      categoryId: 'PROVIDER_FALLBACK_EQUITY',
      classificationSource: pickClassificationSource({ hasEtfData: Boolean(etfInfo) }),
      classificationConfidence: profile?.sector ? 'high' : 'medium',
    };
  }

  if (looseCashCue) {
    return {
      assetClass: 'cash',
      categoryId: 'PROVIDER_FALLBACK_CASH',
      classificationSource: 'provider_inferred',
      classificationConfidence: 'low',
    };
  }

  return {
    assetClass: null,
    categoryId: null,
    classificationSource: 'unknown',
    classificationConfidence: 'low',
  };
}

function shouldFetchFundDetails({ profile, symbol }) {
  const text = [symbol, profile?.name, profile?.type, profile?.description].filter(Boolean).join(' ').toLowerCase();

  return Boolean(profile?.isEtf || profile?.isFund || /\betf\b|\bfund\b|\bucits\b|\betc\b|\btrust\b/.test(text));
}

function resolveProviderStatus({ verified, coreMissing }) {
  if (verified) return 'verified';
  if (coreMissing.length) return 'unavailable';
  return 'partial';
}

async function resolveProviderMarketDataMap(isins, options = {}) {
  const normalizedIsins = [...new Set((Array.isArray(isins) ? isins : []).map(normalizeIsin).filter(Boolean))];
  const concurrency = Number.isInteger(options.concurrency) && options.concurrency > 0 ? options.concurrency : 5;
  const validateHistory = options.validateHistory === true;
  const includeFundDetails = options.includeFundDetails === true || validateHistory;
  const requireClassification = options.requireClassification === true;
  const symbolHintsByIsin = options.symbolHintsByIsin || buildSymbolHintsByIsin(options.holdings);
  const symbolByIsin = await isinListToSymbolMap(normalizedIsins, {
    concurrency,
    db: options.db,
    symbolHintsByIsin,
  });
  const profileCache = new Map();
  const historyCache = new Map();
  const etfMetadataCache = new Map();
  const entries = [];

  await asyncPool(concurrency, normalizedIsins, async (isin) => {
    const symbol = normalizeSymbol(symbolByIsin[isin]) || null;
    if (symbol && !profileCache.has(symbol)) {
      profileCache.set(symbol, fetchSecurityProfile(symbol, { isin, traceId: options.traceId }));
    }

    const profile = symbol ? await profileCache.get(symbol) : null;
    let etfMetadata = null;
    if (includeFundDetails && symbol && shouldFetchFundDetails({ profile, symbol })) {
      if (!etfMetadataCache.has(symbol)) {
        etfMetadataCache.set(symbol, fetchEtfMetadata(symbol));
      }
      etfMetadata = await etfMetadataCache.get(symbol);
    }

    let history = null;
    if (validateHistory && symbol) {
      if (!historyCache.has(symbol)) {
        historyCache.set(symbol, fetchHistoricalAvailability(symbol));
      }
      history = await historyCache.get(symbol);
    }

    const classification = classifyProviderAsset({ isin, symbol, profile, etfMetadata });
    const missing = buildMissingFields({ symbol, profile });
    if (validateHistory && !history?.available) missing.push('history');
    if (requireClassification && !classification.assetClass) missing.push('assetClass');
    const coreMissing = missing.filter((field) => ['symbol', 'profile', 'name', 'price', 'currency'].includes(field));
    const verified = missing.length === 0;
    const providerStatus = resolveProviderStatus({ verified, coreMissing });

    entries.push([
      isin,
      {
        isin,
        provider: 'eodhd',
        providerStatus,
        symbol,
        name: profile?.name || null,
        price: typeof profile?.price === 'number' ? profile.price : null,
        priceSource: profile?.priceSource || null,
        priceAsOf: profile?.priceAsOf || null,
        priceFallbackUsed: profile?.priceFallbackUsed === true,
        currency: normalizeCurrency(profile?.currency),
        // EOD prices use the provider's original unit (for example GBp),
        // whereas the snapshot price/currency above are already normalized.
        quoteCurrency: firstText(profile?.general?.CurrencyCode, profile?.currency),
        exchange: profile?.exchange || null,
        exchangeShortName: profile?.exchangeShortName || null,
        marketCap: typeof profile?.marketCap === 'number' ? profile.marketCap : null,
        sector: profile?.sector || null,
        industry: profile?.industry || null,
        country: profile?.country || null,
        description: profile?.description || null,
        type: profile?.type || null,
        isEtf: profile?.isEtf ?? null,
        isFund: profile?.isFund ?? null,
        assetClass: classification.assetClass,
        categoryId: classification.categoryId,
        classificationSource: classification.classificationSource,
        classificationConfidence: classification.classificationConfidence,
        historicalAvailable: validateHistory ? Boolean(history?.available) : null,
        historyPoints: validateHistory ? Number(history?.points || 0) : null,
        historySource: validateHistory ? history?.source || null : null,
        historyEarliestDate: validateHistory ? history?.earliestDate || null : null,
        historyLatestDate: validateHistory ? history?.latestDate || null : null,
        historyError: validateHistory ? history?.error || null : null,
        etf: etfMetadata
          ? {
              hasInfo: Boolean(etfMetadata.info),
              holdingsCount: Array.isArray(etfMetadata.holdings) ? etfMetadata.holdings.length : 0,
              sectorWeightingsCount: Array.isArray(etfMetadata.sectorWeightings) ? etfMetadata.sectorWeightings.length : 0,
              regionWeightingsCount: Array.isArray(etfMetadata.regionWeightings) ? etfMetadata.regionWeightings.length : 0,
            }
          : null,
        missing,
      },
    ]);
  });

  return new Map(entries);
}

async function loadMongoAssetTaxonomy(db, isins, options = {}) {
  const normalizedIsins = [...new Set((Array.isArray(isins) ? isins : []).map(normalizeIsin).filter(Boolean))];
  if (!db || !normalizedIsins.length) {
    return { membershipByIsin: new Map(), categoryById: new Map() };
  }

  const setId = options.setId || DEFAULT_UNIVERSE_SET_ID;
  const taxonomyId = options.taxonomyId || DEFAULT_UNIVERSE_TAXONOMY_ID;
  const taxonomyDoc = await findUniverseTaxonomy(db, taxonomyId, { projection: { categories: 1 } });
  const categories = Array.isArray(taxonomyDoc?.categories) ? taxonomyDoc.categories : [];
  const classicUniverseMembershipFilter = buildClassicUniverseMembershipFilterFromCategories(categories);
  const memberships = await db
    .collection('universe_memberships')
    .find(
      {
        isin: { $in: normalizedIsins },
        setId,
        taxonomyId,
        ...classicUniverseMembershipFilter,
      },
      { projection: { isin: 1, categoryId: 1, setId: 1, taxonomyId: 1 } }
    )
    .toArray();

  const membershipByIsin = new Map(
    memberships.map((row) => [normalizeIsin(row?.isin), row]).filter(([isin]) => Boolean(isin))
  );
  const categoryById = new Map(
    categories
      .map((row) => [typeof row?.id === 'string' ? row.id.trim() : '', row])
      .filter(([categoryId]) => Boolean(categoryId))
  );

  return { membershipByIsin, categoryById };
}

async function resolvePortfolioAssetMap(isins, options = {}) {
  const normalizedIsins = [...new Set((Array.isArray(isins) ? isins : []).map(normalizeIsin).filter(Boolean))];
  const providerMap = await resolveProviderMarketDataMap(normalizedIsins, options);
  const includeTaxonomy = options.includeTaxonomy !== false;
  const taxonomy = includeTaxonomy
    ? await loadMongoAssetTaxonomy(options.db, normalizedIsins, {
        setId: options.setId,
        taxonomyId: options.taxonomyId,
      })
    : { membershipByIsin: new Map(), categoryById: new Map() };
  const entries = [];

  normalizedIsins.forEach((isin) => {
    const providerRow = providerMap.get(isin) || { isin, missing: ['symbol', 'profile'] };
    const membership = taxonomy.membershipByIsin.get(isin) || null;
    const taxonomyCategoryId = typeof membership?.categoryId === 'string' ? membership.categoryId.trim() : '';
    const category = taxonomyCategoryId ? taxonomy.categoryById.get(taxonomyCategoryId) || null : null;
    const taxonomyAssetClass = firstText(category?.assetClass);
    const external = !membership;

    if (external && options.logExternal !== false) {
      logger.info(
        '[asset-resolver] ISIN not found in Mongo universe; using providers trace=%s isin=%s symbol=%s status=%s missing=%s',
        options.traceId || 'n/a',
        isin,
        providerRow.symbol || 'n/a',
        providerRow.providerStatus || 'unknown',
        Array.isArray(providerRow.missing) ? providerRow.missing.join(',') : 'n/a'
      );
    }

    const assetClass = taxonomyAssetClass || providerRow.assetClass || null;
    const classificationSource = taxonomyAssetClass ? 'mongo_taxonomy' : providerRow.classificationSource || 'unknown';
    const classificationConfidence = taxonomyAssetClass ? 'high' : providerRow.classificationConfidence || 'low';
    const categoryId = taxonomyCategoryId || providerRow.categoryId || null;
    const source = taxonomyAssetClass ? 'mongo_taxonomy' : providerRow.classificationSource || providerRow.provider || null;

    entries.push([
      isin,
      {
        ...providerRow,
        isin,
        inUniverse: Boolean(membership),
        categoryId,
        assetClass,
        classificationSource,
        classificationConfidence,
        source,
        investmentFactors:
          category?.investmentFactors && typeof category.investmentFactors === 'object' ? category.investmentFactors : null,
        macroExposure: category?.macroExposure && typeof category.macroExposure === 'object' ? category.macroExposure : null,
        mongo: membership
          ? {
              setId: membership.setId || options.setId || DEFAULT_UNIVERSE_SET_ID,
              taxonomyId: membership.taxonomyId || options.taxonomyId || DEFAULT_UNIVERSE_TAXONOMY_ID,
              categoryId: taxonomyCategoryId || null,
            }
          : null,
      },
    ]);
  });

  return new Map(entries);
}

async function resolveIsinMarketDataMap(isins, options = {}) {
  return resolveProviderMarketDataMap(isins, options);
}

async function resolveIsinMarketData(isin, options = {}) {
  const map = await resolveIsinMarketDataMap([isin], options);
  return map.get(normalizeIsin(isin)) || null;
}

async function resolvePortfolioAsset(isin, options = {}) {
  const map = await resolvePortfolioAssetMap([isin], options);
  return map.get(normalizeIsin(isin)) || null;
}

module.exports = {
  classifyProviderAsset,
  fetchSecurityProfile,
  fetchHistoricalAvailability,
  normalizeCurrency,
  normalizeIsin,
  resolvePortfolioAsset,
  resolvePortfolioAssetMap,
  resolveIsinMarketData,
  resolveIsinMarketDataMap,
};
