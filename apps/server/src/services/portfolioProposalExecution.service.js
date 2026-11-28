/* eslint-disable global-require, no-await-in-loop, no-nested-ternary */
const {
  normalizeQuoteUnit: defaultNormalizeQuoteUnit,
  symbolToSnapshot: defaultSymbolToSnapshot,
} = require('../utils/marketSnapshot');
const { getFxRate: defaultGetFxRate } = require('../utils/walletPerformance');
const { getCategoryConstructionMeta } = require('./categoryConstructionMeta.service');
const {
  allocationSum,
  getPortfolioInputQualityIssue,
  sanitizePortfolioInput,
} = require('./portfolioInputNormalization.service');

let defaultResolvePortfolioAssetMap = null;

function getDefaultResolvePortfolioAssetMap() {
  if (!defaultResolvePortfolioAssetMap) {
    ({ resolvePortfolioAssetMap: defaultResolvePortfolioAssetMap } = require('../utils/marketDataResolver'));
  }
  return defaultResolvePortfolioAssetMap;
}

function createPortfolioBaseCurrencyRequiredError() {
  const error = new Error('A valid portfolioInput.baseCurrency is required for portfolio analytics.');
  error.code = 'PORTFOLIO_BASE_CURRENCY_REQUIRED';
  return error;
}

/**
 * Legge la base currency obbligatoria dal portfolio salvato.
 * Mantiene invariato code/message dell'errore storico.
 */
function getRequiredPortfolioBaseCurrencyFromDoc(doc) {
  const baseCurrency =
    typeof doc?.portfolioInput?.baseCurrency === 'string' ? doc.portfolioInput.baseCurrency.trim().toUpperCase() : '';

  if (!/^[A-Z]{3}$/.test(baseCurrency)) {
    throw createPortfolioBaseCurrencyRequiredError();
  }

  return baseCurrency;
}

/**
 * Legge la currency prezzo obbligatoria da una holding arricchita.
 * Non risolve market data e non modifica la holding.
 */
function getRequiredHoldingPriceCurrency(holding) {
  const priceCcy =
    typeof holding?.calc?.priceCcy === 'string' && holding.calc.priceCcy.trim()
      ? holding.calc.priceCcy.trim().toUpperCase()
      : typeof holding?.m?.ccy === 'string' && holding.m.ccy.trim()
      ? holding.m.ccy.trim().toUpperCase()
      : '';

  if (!/^[A-Z]{3}$/.test(priceCcy)) {
    const isin = typeof holding?.isin === 'string' && holding.isin.trim() ? holding.isin.trim().toUpperCase() : 'unknown';
    const error = new Error(`A valid price currency is required for holding ${isin}.`);
    error.code = 'HOLDING_PRICE_CURRENCY_REQUIRED';
    throw error;
  }

  return priceCcy;
}

function roundMoney(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Number(amount.toFixed(2)) : null;
}

function roundAmountUp(value, step = 50) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Number((Math.ceil(amount / step) * step).toFixed(2));
}

/**
 * Proposal holdings use percentage points (0-100), including values such as 1 or 0.5.
 * The generic normalizeWeight helper also accepts 0-1 ratios, so it cannot safely
 * disambiguate a valid 1% holding at this boundary.
 */
function normalizeProposalWeightPct(value) {
  const weightPct = Number(value);
  if (!Number.isFinite(weightPct) || weightPct < 0) return null;
  return weightPct / 100;
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isRetryableAiProviderError(error) {
  if (!error || typeof error !== 'object') return false;
  const provider = typeof error.provider === 'string' ? error.provider.toLowerCase() : '';
  const code = typeof error.code === 'string' ? error.code.toUpperCase() : '';
  const status = Number(error.status ?? error.statusCode ?? error.response?.status ?? error.cause?.status);
  const retryableStatus = [429, 500, 502, 503, 504, 520].includes(status);
  if (error.validationIssue || (Number.isFinite(status) && !retryableStatus)) return false;
  return (
    provider === 'openai' &&
    (error.isTimeout === true ||
      code === 'ECONNABORTED' ||
      code === 'ETIMEDOUT' ||
      code === 'AI_REQUEST_TIMEOUT' ||
      retryableStatus ||
      /timeout|timed out|aborted/i.test(String(error.providerMessage || error.message || '')))
  );
}

/**
 * Risolve simboli mancanti per holdings salvate usando asset map provider/taxonomy.
 * Non salva Mongo e non modifica il documento originale se non trova nuove informazioni.
 */
async function withResolvedHoldingSymbols(
  db,
  doc,
  { traceId = null, validateHistory = false, resolvePortfolioAssetMap = null } = {}
) {
  const holdings = Array.isArray(doc?.result?.holdings) ? doc.result.holdings : [];
  if (!doc || !holdings.length) return doc;

  const missingSymbolIsins = holdings
    .filter((holding) => {
      const symbol =
        typeof holding?.symbol === 'string' && holding.symbol.trim()
          ? holding.symbol.trim()
          : typeof holding?.ticker === 'string' && holding.ticker.trim()
          ? holding.ticker.trim()
          : '';
      return !symbol && typeof holding?.isin === 'string' && holding.isin.trim();
    })
    .map((holding) => holding.isin.trim().toUpperCase());

  if (!missingSymbolIsins.length) return doc;

  const resolveAssetMap = resolvePortfolioAssetMap || getDefaultResolvePortfolioAssetMap();
  const assetByIsin = await resolveAssetMap(missingSymbolIsins, {
    db,
    validateHistory,
    includeFundDetails: validateHistory,
    logExternal: false,
    traceId: traceId || 'saved-portfolio-read',
  });

  let changed = false;
  const resolvedHoldings = holdings.map((holding) => {
    const isin = typeof holding?.isin === 'string' && holding.isin.trim() ? holding.isin.trim().toUpperCase() : '';
    const asset = isin ? assetByIsin.get(isin) || null : null;
    if (!asset?.symbol) return holding;

    changed = true;
    return {
      ...holding,
      symbol: asset.symbol,
      name: asset.name || holding.name,
      assetClass: holding.assetClass || asset.assetClass || null,
      categoryId: holding.categoryId || asset.categoryId || null,
      classificationSource: holding.classificationSource || asset.classificationSource || null,
      classificationConfidence: holding.classificationConfidence || asset.classificationConfidence || null,
      marketData: {
        ...(holding.marketData && typeof holding.marketData === 'object' ? holding.marketData : {}),
        source: asset.source || asset.classificationSource || asset.provider || null,
        provider: asset.provider || null,
        providerStatus: asset.providerStatus || null,
        inUniverse: asset.inUniverse === true,
        historicalAvailable: typeof asset.historicalAvailable === 'boolean' ? asset.historicalAvailable : null,
        historyPoints: typeof asset.historyPoints === 'number' ? asset.historyPoints : null,
        historySource: asset.historySource || null,
        historyLatestDate: asset.historyLatestDate || null,
        missing: Array.isArray(asset.missing) ? asset.missing : [],
      },
    };
  });

  if (!changed) return doc;

  return {
    ...doc,
    result: {
      ...doc.result,
      holdings: resolvedHoldings,
    },
  };
}

/**
 * Risolve simboli mancanti su una lista holdings usata per analisi runtime.
 * Mantiene lo stesso fallback: se non serve risoluzione torna l'array originale.
 */
async function resolveHoldingsSymbolsForAnalysis(
  db,
  holdingsRaw,
  { traceId = null, validateHistory = false, resolvePortfolioAssetMap = null } = {}
) {
  const holdings = Array.isArray(holdingsRaw) ? holdingsRaw : [];
  if (!holdings.length) return holdings;

  const needsSymbolResolution = holdings.some((holding) => {
    const symbol =
      typeof holding?.symbol === 'string' && holding.symbol.trim()
        ? holding.symbol.trim()
        : typeof holding?.ticker === 'string' && holding.ticker.trim()
        ? holding.ticker.trim()
        : '';
    return !symbol && typeof holding?.isin === 'string' && holding.isin.trim();
  });

  if (!needsSymbolResolution) return holdings;

  const doc = await withResolvedHoldingSymbols(
    db,
    {
      result: { holdings },
    },
    {
      traceId: traceId || 'analysis-holdings',
      validateHistory,
      resolvePortfolioAssetMap,
    }
  );

  return Array.isArray(doc?.result?.holdings) ? doc.result.holdings : holdings;
}

/**
 * Evidenzia holdings arricchite ma ancora incomplete per esecuzione/analisi.
 * Non chiama provider e non modifica le holdings.
 */
function getIncompleteEnrichedHoldings(holdings) {
  if (!Array.isArray(holdings)) return [];

  return holdings
    .map((holding) => {
      const isin = typeof holding?.isin === 'string' ? holding.isin.trim().toUpperCase() : '';
      const symbol = typeof holding?.symbol === 'string' ? holding.symbol.trim() : '';
      const price = Number(holding?.m?.px);
      const priceCcy = typeof holding?.m?.ccy === 'string' ? holding.m.ccy.trim().toUpperCase() : '';
      const qty = Number(holding?.qty);
      const calc = holding?.calc && typeof holding.calc === 'object' ? holding.calc : null;
      const targetBase = Number(calc?.targetBase);
      const fxRate = Number(calc?.fxRate);
      const marketData = holding?.marketData && typeof holding.marketData === 'object' ? holding.marketData : null;
      const assetClass =
        typeof holding?.assetClass === 'string' && holding.assetClass.trim() ? holding.assetClass.trim() : '';

      const missing = [];
      if (!isin) missing.push('isin');
      if (!symbol) missing.push('symbol');
      if (!assetClass) missing.push('assetClass');
      if (!Number.isFinite(price) || price <= 0) missing.push('price');
      if (!priceCcy) missing.push('currency');
      if (!Number.isFinite(qty) || qty <= 0) missing.push('qty');
      if (!calc) missing.push('calc');
      if (!Number.isFinite(targetBase) || targetBase <= 0) missing.push('targetBase');
      if (!Number.isFinite(fxRate) || fxRate <= 0) missing.push('fxRate');
      if (marketData && marketData.historicalAvailable === false) missing.push('history');

      return missing.length ? { isin: isin || null, name: holding?.name || null, missing } : null;
    })
    .filter(Boolean);
}

/**
 * Costruisce market data locale da una holding gia salvata o arricchita.
 * Non chiama provider e preserva i metadati di classificazione esistenti.
 */
function buildLocalMarketDataFromHolding(holding, { normalizeQuoteUnit = defaultNormalizeQuoteUnit } = {}) {
  const isin = typeof holding?.isin === 'string' && holding.isin.trim() ? holding.isin.trim().toUpperCase() : '';
  if (!isin) return null;

  const symbol =
    typeof holding?.symbol === 'string' && holding.symbol.trim()
      ? holding.symbol.trim().toUpperCase()
      : typeof holding?.ticker === 'string' && holding.ticker.trim()
      ? holding.ticker.trim().toUpperCase()
      : null;
  const rawPrice =
    Number(holding?.m?.px) ||
    Number(holding?.calc?.price) ||
    Number(holding?.price) ||
    Number(holding?.providerPrice) ||
    NaN;
  const rawCurrency =
    (typeof holding?.m?.ccy === 'string' && holding.m.ccy.trim()) ||
    (typeof holding?.calc?.priceCcy === 'string' && holding.calc.priceCcy.trim()) ||
    (typeof holding?.priceCcy === 'string' && holding.priceCcy.trim()) ||
    (typeof holding?.currency === 'string' && holding.currency.trim()) ||
    null;
  const normalized = normalizeQuoteUnit(rawPrice, rawCurrency);

  if (!symbol || !(typeof normalized?.px === 'number' && normalized.px > 0) || !normalized?.ccy) {
    return null;
  }

  const marketData = holding?.marketData && typeof holding.marketData === 'object' ? holding.marketData : {};

  return {
    isin,
    symbol,
    name: typeof holding?.name === 'string' && holding.name.trim() ? holding.name.trim() : null,
    price: normalized.px,
    currency: normalized.ccy,
    exchange:
      typeof holding?.exchange === 'string' && holding.exchange.trim()
        ? holding.exchange.trim()
        : typeof holding?.m?.ex === 'string' && holding.m.ex.trim()
        ? holding.m.ex.trim()
        : null,
    assetClass: typeof holding?.assetClass === 'string' && holding.assetClass.trim() ? holding.assetClass.trim() : null,
    categoryId: typeof holding?.categoryId === 'string' && holding.categoryId.trim() ? holding.categoryId.trim() : null,
    classificationSource:
      typeof holding?.classificationSource === 'string' && holding.classificationSource.trim()
        ? holding.classificationSource.trim()
        : 'saved_portfolio',
    classificationConfidence:
      typeof holding?.classificationConfidence === 'string' && holding.classificationConfidence.trim()
        ? holding.classificationConfidence.trim()
        : 'high',
    source: typeof marketData.source === 'string' && marketData.source.trim() ? marketData.source.trim() : 'saved_portfolio',
    provider: typeof marketData.provider === 'string' && marketData.provider.trim() ? marketData.provider.trim() : null,
    providerStatus:
      typeof marketData.providerStatus === 'string' && marketData.providerStatus.trim()
        ? marketData.providerStatus.trim()
        : 'verified',
    priceSource:
      typeof marketData.priceSource === 'string' && marketData.priceSource.trim() ? marketData.priceSource.trim() : null,
    priceAsOf: typeof marketData.priceAsOf === 'string' && marketData.priceAsOf.trim() ? marketData.priceAsOf.trim() : null,
    fetchedAt: typeof marketData.fetchedAt === 'string' && marketData.fetchedAt.trim() ? marketData.fetchedAt.trim() : null,
    priceFallbackUsed: marketData.priceFallbackUsed === true,
    inUniverse: typeof marketData.inUniverse === 'boolean' ? marketData.inUniverse : null,
    historicalAvailable: typeof marketData.historicalAvailable === 'boolean' ? marketData.historicalAvailable : null,
    historyPoints: typeof marketData.historyPoints === 'number' ? marketData.historyPoints : null,
    historySource:
      typeof marketData.historySource === 'string' && marketData.historySource.trim()
        ? marketData.historySource.trim()
        : null,
    historyLatestDate:
      typeof marketData.historyLatestDate === 'string' && marketData.historyLatestDate.trim()
        ? marketData.historyLatestDate.trim()
        : null,
    missing: Array.isArray(marketData.missing) ? marketData.missing : [],
  };
}

function isCompleteMarketDataForEnrichment(marketData) {
  return Boolean(
    marketData?.symbol &&
      typeof marketData?.price === 'number' &&
      marketData.price > 0 &&
      typeof marketData?.currency === 'string' &&
      marketData.currency.trim()
  );
}

/**
 * Unisce market data locali e provider preservando fallback e campi storici.
 * Il provider vince su prezzo/currency quando completo, il locale copre i buchi.
 */
function mergeMarketDataForEnrichment(localMarketData, providerMarketData) {
  if (!localMarketData) return providerMarketData || null;
  if (!providerMarketData) return localMarketData;

  const hasProviderPrice = typeof providerMarketData.price === 'number' && providerMarketData.price > 0;
  const mergedPrice = hasProviderPrice ? providerMarketData.price : localMarketData.price;
  const mergedCurrency = providerMarketData.currency || localMarketData.currency;
  const mergedAssetClass = providerMarketData.assetClass || localMarketData.assetClass;
  const mergedCategoryId = providerMarketData.categoryId || localMarketData.categoryId;
  const localHistoryAvailable = localMarketData.historicalAvailable === true;
  const providerHistoryAvailable = providerMarketData.historicalAvailable === true;
  const providerHistoryUnavailable = providerMarketData.historicalAvailable === false;
  const historicalAvailable =
    localHistoryAvailable || providerHistoryAvailable
      ? true
      : providerHistoryUnavailable
      ? false
      : localMarketData.historicalAvailable;
  const localHistoryPoints =
    typeof localMarketData.historyPoints === 'number' && Number.isFinite(localMarketData.historyPoints)
      ? localMarketData.historyPoints
      : null;
  const providerHistoryPoints =
    typeof providerMarketData.historyPoints === 'number' && Number.isFinite(providerMarketData.historyPoints)
      ? providerMarketData.historyPoints
      : null;
  const historyPoints =
    localHistoryPoints !== null && providerHistoryPoints !== null
      ? Math.max(localHistoryPoints, providerHistoryPoints)
      : providerHistoryPoints !== null
      ? providerHistoryPoints
      : localHistoryPoints;
  const rawMissing = Array.isArray(providerMarketData.missing)
    ? providerMarketData.missing
    : Array.isArray(localMarketData.missing)
    ? localMarketData.missing
    : [];
  const fulfilledMissing = new Set();
  if (providerMarketData.symbol || localMarketData.symbol) fulfilledMissing.add('symbol');
  if (typeof mergedPrice === 'number' && mergedPrice > 0) fulfilledMissing.add('price');
  if (mergedCurrency) fulfilledMissing.add('currency');
  if (mergedAssetClass) fulfilledMissing.add('assetClass');
  if (mergedCategoryId) fulfilledMissing.add('categoryId');
  if (historicalAvailable === true) fulfilledMissing.add('history');
  const missing = rawMissing.filter((item) => {
    const key = typeof item === 'string' ? item.trim() : '';
    return key && !fulfilledMissing.has(key);
  });

  return {
    ...providerMarketData,
    symbol: providerMarketData.symbol || localMarketData.symbol,
    name: providerMarketData.name || localMarketData.name,
    price: mergedPrice,
    currency: mergedCurrency,
    exchange: providerMarketData.exchange || localMarketData.exchange,
    assetClass: mergedAssetClass,
    categoryId: mergedCategoryId,
    classificationSource: providerMarketData.classificationSource || localMarketData.classificationSource,
    classificationConfidence: providerMarketData.classificationConfidence || localMarketData.classificationConfidence,
    source: providerMarketData.source || localMarketData.source,
    providerStatus: providerMarketData.providerStatus || localMarketData.providerStatus,
    priceSource: hasProviderPrice
      ? providerMarketData.priceSource || localMarketData.priceSource
      : localMarketData.priceSource,
    priceAsOf: hasProviderPrice ? providerMarketData.priceAsOf || localMarketData.priceAsOf : localMarketData.priceAsOf,
    fetchedAt: providerMarketData.fetchedAt || localMarketData.fetchedAt || null,
    priceFallbackUsed: hasProviderPrice
      ? providerMarketData.priceFallbackUsed === true
      : localMarketData.priceFallbackUsed === true,
    inUniverse:
      typeof providerMarketData.inUniverse === 'boolean' ? providerMarketData.inUniverse : localMarketData.inUniverse,
    historicalAvailable,
    historyPoints,
    historySource: providerMarketData.historySource || localMarketData.historySource,
    historyLatestDate: providerMarketData.historyLatestDate || localMarketData.historyLatestDate,
    missing,
  };
}

/**
 * Riusa FX gia calcolato sulla holding quando base/price currency combaciano.
 * Se non e riusabile torna null e lascia al chiamante il fallback provider FX.
 */
function getReusableHoldingFx(holding, baseCurrency, priceCcy) {
  const calc = holding?.calc && typeof holding.calc === 'object' ? holding.calc : null;
  const fxRate = Number(calc?.fxRate);
  const calcBaseCcy = typeof calc?.baseCcy === 'string' && calc.baseCcy.trim() ? calc.baseCcy.trim().toUpperCase() : null;
  const calcPriceCcy =
    typeof calc?.priceCcy === 'string' && calc.priceCcy.trim() ? calc.priceCcy.trim().toUpperCase() : null;

  if (
    !calc ||
    !Number.isFinite(fxRate) ||
    fxRate <= 0 ||
    !baseCurrency ||
    !priceCcy ||
    calcBaseCcy !== baseCurrency ||
    calcPriceCcy !== priceCcy
  ) {
    return null;
  }

  return {
    rate: fxRate,
    pair: typeof calc.fxPair === 'string' && calc.fxPair.trim() ? calc.fxPair.trim() : `${baseCurrency}_${priceCcy}`,
    asOf:
      typeof calc.fxAsOf === 'string' && calc.fxAsOf.trim()
        ? calc.fxAsOf.trim()
        : typeof holding?.m?.asOf === 'string' && holding.m.asOf.trim()
        ? holding.m.asOf.trim()
        : new Date().toISOString(),
  };
}

/**
 * Arricchisce holdings proposte con prezzo, FX, quantita e metadati esecutivi.
 * Usato da create/import/rebalance. Non chiama AI, non salva portfolio e non applica proposalPolicy.
 */
async function enrichProposalHoldings(
  proposal,
  {
    baseCurrency,
    budgetBase,
    useFallbackSymbol = false,
    useHoldingTargetBase = false,
    db = null,
    traceId = null,
    resolvePortfolioAssetMap = null,
    symbolToSnapshot = defaultSymbolToSnapshot,
    normalizeQuoteUnit = defaultNormalizeQuoteUnit,
    getFxRate = defaultGetFxRate,
  } = {}
) {
  const parsed = JSON.parse(JSON.stringify(proposal || {}));
  const rawHoldings = Array.isArray(parsed?.holdings) ? parsed.holdings : [];
  const isins = rawHoldings.map((holding) => (typeof holding?.isin === 'string' ? holding.isin : null)).filter(Boolean);
  const localMarketDataByIsin = new Map();
  rawHoldings.forEach((holding) => {
    const localMarketData = buildLocalMarketDataFromHolding(holding, { normalizeQuoteUnit });
    if (localMarketData?.isin) {
      localMarketDataByIsin.set(localMarketData.isin, localMarketData);
    }
  });
  const providerIsins = isins
    .map((isin) => (typeof isin === 'string' ? isin.trim().toUpperCase() : ''))
    .filter((isin) => isin && !isCompleteMarketDataForEnrichment(localMarketDataByIsin.get(isin)));
  const providerMarketDataByIsin = providerIsins.length
    ? await (resolvePortfolioAssetMap || getDefaultResolvePortfolioAssetMap())(providerIsins, {
        db,
        validateHistory: true,
        includeFundDetails: true,
        concurrency: 5,
        traceId,
      })
    : new Map();
  const fxCache = {};
  const normalizedBaseCurrency =
    typeof baseCurrency === 'string' && baseCurrency.trim() ? baseCurrency.trim().toUpperCase() : null;
  const normalizedBudgetBase = Number(budgetBase);

  parsed.holdings = await Promise.all(
    rawHoldings.map(async (h) => {
      const isin = typeof h?.isin === 'string' ? h.isin.trim().toUpperCase() : '';
      const marketData = isin
        ? mergeMarketDataForEnrichment(localMarketDataByIsin.get(isin) || null, providerMarketDataByIsin.get(isin) || null)
        : null;
      const fallbackSymbol =
        useFallbackSymbol && typeof h?.symbol === 'string' && h.symbol.trim() ? h.symbol.trim().toUpperCase() : null;
      const symbol = marketData?.symbol || fallbackSymbol || null;
      const marketPrice = Number(marketData?.price);
      const marketCurrency =
        typeof marketData?.currency === 'string' && marketData.currency.trim()
          ? marketData.currency.trim().toUpperCase()
          : null;
      const snap0 =
        Number.isFinite(marketPrice) && marketPrice > 0 && marketCurrency
          ? { px: marketPrice, ccy: marketCurrency, ex: marketData?.exchange || null }
          : symbol
          ? await symbolToSnapshot(symbol, { isin, traceId })
          : null;
      const { px: price, ccy: priceCcy } = normalizeQuoteUnit(snap0?.px, snap0?.ccy);
      const weight = normalizeProposalWeightPct(h.weight ?? h.allocation ?? h.weightPct);
      const holdingTargetBase = Number(h?.amountBase);

      let qty = null;
      let calc = null;

      if (price && priceCcy && weight != null && normalizedBaseCurrency && normalizedBudgetBase) {
        const fx =
          getReusableHoldingFx(h, normalizedBaseCurrency, priceCcy) ||
          (await getFxRate(normalizedBaseCurrency, priceCcy, fxCache));
        const targetBase =
          useHoldingTargetBase && Number.isFinite(holdingTargetBase) && holdingTargetBase > 0
            ? holdingTargetBase
            : normalizedBudgetBase * weight;
        const targetInstr = targetBase * fx.rate;

        qty = Math.floor(targetInstr / price);
        const cashLeftInstr = targetInstr - qty * price;

        calc = {
          baseCcy: normalizedBaseCurrency,
          priceCcy,
          targetBase,
          targetInstr,
          qty,
          price,
          fxPair: fx.pair,
          fxRate: fx.rate,
          fxAsOf: fx.asOf,
          cashLeftInstr,
        };
      }

      const asOf = new Date().toISOString();
      const snap = snap0 ? { ...snap0, px: price, ccy: priceCcy } : null;
      const marketDataMeta = marketData
        ? {
            source: marketData.source || marketData.classificationSource || marketData.provider || null,
            provider: marketData.provider || null,
            providerStatus: marketData.providerStatus || null,
            priceSource: marketData.priceSource || null,
            priceAsOf: marketData.priceAsOf || null,
            fetchedAt: marketData.fetchedAt || asOf,
            priceFallbackUsed: marketData.priceFallbackUsed === true,
            inUniverse: marketData.inUniverse === true,
            historicalAvailable: typeof marketData.historicalAvailable === 'boolean' ? marketData.historicalAvailable : null,
            historyPoints: typeof marketData.historyPoints === 'number' ? marketData.historyPoints : null,
            historySource: marketData.historySource || null,
            historyLatestDate: marketData.historyLatestDate || null,
            missing: Array.isArray(marketData.missing) ? marketData.missing : [],
          }
        : null;

      // An analyzed document certificate is more specific than a provider's inferred stock bucket.
      // Keep authoritative catalog classification and every operational quote/FX field provider-owned.
      const preserveDocumentCertificate =
        h.assetClass === 'structured_products' &&
        h.categoryId === 'DOCUMENT_STRUCTURED_CERTIFICATE' &&
        h.classificationSource === 'document_section' &&
        h.classificationConfidence === 'high' &&
        (h.productType === 'certificate' || h.securityType === 'certificate') &&
        marketData?.classificationSource === 'provider_inferred' &&
        marketData?.inUniverse !== true;
      const classification = preserveDocumentCertificate ? h : marketData;

      return {
        ...h,
        symbol,
        name: marketData?.name || h.name,
        assetClass: classification?.assetClass || h.assetClass || null,
        categoryId: classification?.categoryId || h.categoryId || null,
        classificationSource: classification?.classificationSource || h.classificationSource || null,
        classificationConfidence: classification?.classificationConfidence || h.classificationConfidence || null,
        ...(marketDataMeta ? { marketData: marketDataMeta } : {}),
        qty,
        calc,
        m: { ...(snap ?? {}), asOf },
      };
    })
  );

  return parsed;
}

/**
 * Trova holdings non acquistabili in quote intere dato il budget.
 * Usato da create/import/rebalance. Non chiama provider e non salva portfolio.
 */
function getWholeShareAmountIssueHoldings(holdings, context = {}) {
  if (!Array.isArray(holdings)) return [];

  const currentAmount = Number(context.currentAmount);
  const fallbackBaseCurrency =
    typeof context.baseCurrency === 'string' && context.baseCurrency.trim()
      ? context.baseCurrency.trim().toUpperCase()
      : null;

  return holdings
    .map((holding) => {
      const isin = typeof holding?.isin === 'string' ? holding.isin.trim().toUpperCase() : '';
      const symbol = typeof holding?.symbol === 'string' ? holding.symbol.trim() : '';
      const calc = holding?.calc && typeof holding.calc === 'object' ? holding.calc : null;
      const price = Number(holding?.m?.px ?? calc?.price);
      const priceCcy =
        typeof holding?.m?.ccy === 'string' && holding.m.ccy.trim()
          ? holding.m.ccy.trim().toUpperCase()
          : typeof calc?.priceCcy === 'string' && calc.priceCcy.trim()
          ? calc.priceCcy.trim().toUpperCase()
          : '';
      const qty = Number(holding?.qty);
      const targetBase = Number(calc?.targetBase);
      const targetInstr = Number(calc?.targetInstr);
      const fxRate = Number(calc?.fxRate);
      const weight = normalizeProposalWeightPct(holding?.weight ?? holding?.allocation ?? holding?.weightPct);
      const baseCurrency =
        typeof calc?.baseCcy === 'string' && calc.baseCcy.trim() ? calc.baseCcy.trim().toUpperCase() : fallbackBaseCurrency;
      const requiredBaseAmount =
        Number.isFinite(price) &&
        price > 0 &&
        Number.isFinite(fxRate) &&
        fxRate > 0 &&
        typeof weight === 'number' &&
        weight > 0
          ? price / (weight * fxRate)
          : null;
      const minimumPositionAmount =
        Number.isFinite(price) && price > 0 && Number.isFinite(fxRate) && fxRate > 0 ? price / fxRate : null;

      const hasCompletePricing =
        isin &&
        symbol &&
        Number.isFinite(price) &&
        price > 0 &&
        priceCcy &&
        calc &&
        Number.isFinite(targetBase) &&
        targetBase > 0 &&
        Number.isFinite(targetInstr) &&
        targetInstr > 0 &&
        Number.isFinite(fxRate) &&
        fxRate > 0;

      if (!hasCompletePricing || !Number.isFinite(qty) || qty > 0) return null;

      return {
        isin,
        name: holding?.name || null,
        symbol,
        price,
        currency: priceCcy,
        targetBase,
        baseCurrency,
        currentAmount: Number.isFinite(currentAmount) ? roundMoney(currentAmount) : null,
        weight: typeof weight === 'number' ? roundMoney(weight * 100) : null,
        requiredBaseAmount: roundMoney(requiredBaseAmount),
        minimumPositionAmount: roundMoney(minimumPositionAmount),
      };
    })
    .filter(Boolean);
}

const WHOLE_SHARE_EXECUTION_THRESHOLDS = Object.freeze({
  maxTotalResidualPct: 2,
  maxHoldingAbsoluteDriftPct: 0.5,
});

const EXECUTION_ALLOCATION_KEYS = Object.freeze(['equities', 'bonds', 'commodities', 'cash', 'structured_products']);

function getExecutionAllocationBucket(holding) {
  const categoryId = String(holding?.categoryId || holding?.cat || '')
    .trim()
    .toUpperCase();
  const categoryAssetClass = getCategoryConstructionMeta(categoryId)?.assetClass;
  if (categoryAssetClass === 'cash') return 'cash';
  if (categoryAssetClass === 'equity') return 'equities';
  if (categoryAssetClass === 'bonds') return 'bonds';
  if (categoryAssetClass === 'commodities') return 'commodities';
  if (categoryId.startsWith('CASH_')) return 'cash';
  if (categoryId.startsWith('EQ_')) return 'equities';
  if (categoryId.startsWith('BD_')) return 'bonds';
  if (categoryId.startsWith('CM_')) return 'commodities';

  const assetClass = String(holding?.assetClass || holding?.ac || '')
    .trim()
    .toLowerCase();
  if (assetClass === 'structured_products') return 'structured_products';
  if (['cash', 'money_market'].includes(assetClass)) return 'cash';
  if (['equity', 'equities', 'stock', 'stocks'].includes(assetClass)) return 'equities';
  if (['bond', 'bonds', 'fixed_income'].includes(assetClass)) return 'bonds';
  if (['commodity', 'commodities', 'gold'].includes(assetClass)) return 'commodities';

  const kind = String(holding?.kind || holding?.k || '')
    .trim()
    .toUpperCase();
  if (kind.startsWith('ETF_MM') || kind === 'CASH') return 'cash';
  if (kind.startsWith('ETF_EQ') || kind === 'STOCK') return 'equities';
  if (kind.startsWith('ETF_BD') || kind === 'BOND') return 'bonds';
  if (kind.startsWith('ETF_CM') || kind === 'ETC') return 'commodities';
  return null;
}

function roundPct(value) {
  if (value === null || value === undefined || value === '') return null;
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? Number(numberValue.toFixed(4)) : null;
}

function getProposalAllocationSnapshot(proposal) {
  const allocation = proposal?.asset_allocation;
  if (!allocation || typeof allocation !== 'object') return null;

  const snapshot = {};
  let hasValue = false;
  EXECUTION_ALLOCATION_KEYS.forEach((key) => {
    const value = Number(allocation[key]);
    if (!Number.isFinite(value)) return;
    snapshot[key] = roundPct(value);
    hasValue = true;
  });
  return hasValue ? snapshot : null;
}

function getAllocationChanges(referenceAllocation, candidateAllocation) {
  if (!referenceAllocation || !candidateAllocation) return [];
  return EXECUTION_ALLOCATION_KEYS.flatMap((key) => {
    const before = Number(referenceAllocation[key] ?? 0);
    const after = Number(candidateAllocation[key] ?? 0);
    if (!Number.isFinite(before) || !Number.isFinite(after) || Math.abs(before - after) < 0.0001) return [];
    return [{ key, before: roundPct(before), after: roundPct(after) }];
  });
}

/**
 * Descrive l'allocazione realmente acquistabile senza confonderla con i pesi target.
 * Non modifica quantita, pesi o narrativa della proposta.
 */
function buildWholeShareExecutionSummary(proposal, { capitalBase = null, baseCurrency = null } = {}) {
  const capital = Number(capitalBase);
  const targetAllocation = getProposalAllocationSnapshot(proposal);
  const holdings = Array.isArray(proposal?.holdings) ? proposal.holdings : [];
  const rows = holdings.map((holding) => {
    const calc = holding?.calc && typeof holding.calc === 'object' ? holding.calc : {};
    const targetWeightPct = Number(holding?.weight);
    const targetAmountBase = Number(calc.targetBase);
    const quantity = Number(holding?.qty ?? calc.qty);
    const unitPrice = Number(calc.price ?? holding?.m?.px);
    const fxRate = Number(calc.fxRate);
    const investedAmountBase =
      Number.isFinite(quantity) && quantity >= 0 && unitPrice > 0 && fxRate > 0 ? (quantity * unitPrice) / fxRate : null;
    const realizedWeightPct =
      Number.isFinite(investedAmountBase) && capital > 0 ? (investedAmountBase / capital) * 100 : null;
    const residualCashBase =
      Number.isFinite(targetAmountBase) && Number.isFinite(investedAmountBase)
        ? targetAmountBase - investedAmountBase
        : null;
    const weightDriftPct =
      Number.isFinite(targetWeightPct) && Number.isFinite(realizedWeightPct) ? realizedWeightPct - targetWeightPct : null;

    return {
      isin: typeof holding?.isin === 'string' ? holding.isin.trim().toUpperCase() : null,
      allocationBucket: getExecutionAllocationBucket(holding),
      _targetAmountBase: Number.isFinite(targetAmountBase) ? targetAmountBase : null,
      _investedAmountBase: Number.isFinite(investedAmountBase) ? investedAmountBase : null,
      targetWeightPct: roundPct(targetWeightPct),
      realizedWeightPct: roundPct(realizedWeightPct),
      weightDriftPct: roundPct(weightDriftPct),
      targetAmountBase: roundMoney(targetAmountBase),
      investedAmountBase: Number.isFinite(investedAmountBase) ? roundMoney(investedAmountBase) : null,
      residualCashBase: Number.isFinite(residualCashBase) ? roundMoney(residualCashBase) : null,
      quantity: Number.isFinite(quantity) ? quantity : null,
      unitPrice: roundMoney(unitPrice),
      priceCurrency: calc.priceCcy || holding?.m?.ccy || null,
    };
  });
  const investedAmountBase = rows.reduce(
    (sum, row) => sum + (Number.isFinite(row._investedAmountBase) ? row._investedAmountBase : 0),
    0
  );
  const targetAmountBase = rows.reduce(
    (sum, row) => sum + (Number.isFinite(row._targetAmountBase) ? row._targetAmountBase : 0),
    0
  );
  const targetWeightPct = rows.reduce(
    (sum, row) => sum + (Number.isFinite(row.targetWeightPct) ? row.targetWeightPct : 0),
    0
  );
  const realizedWeightPct = rows.reduce(
    (sum, row) => sum + (Number.isFinite(row.realizedWeightPct) ? row.realizedWeightPct : 0),
    0
  );
  const complete =
    capital > 0 &&
    rows.length > 0 &&
    rows.every(
      (row) =>
        Number.isFinite(row.targetWeightPct) &&
        Number.isFinite(row.realizedWeightPct) &&
        Number.isFinite(row.investedAmountBase)
    );
  const executionResidualCashBase = complete ? capital - investedAmountBase : null;
  const executionResidualCashPct =
    complete && Number.isFinite(executionResidualCashBase) ? (executionResidualCashBase / capital) * 100 : null;
  const targetCashWeightPct = Number(targetAllocation?.cash);
  const investedCashWeightPct = rows.reduce(
    (sum, row) =>
      sum + (row.allocationBucket === 'cash' && Number.isFinite(row.realizedWeightPct) ? row.realizedWeightPct : 0),
    0
  );
  const positiveResidualCashPct = Number.isFinite(executionResidualCashPct) ? Math.max(0, executionResidualCashPct) : 0;
  const cashTargetShortfallPct = Number.isFinite(targetCashWeightPct)
    ? Math.max(0, targetCashWeightPct - investedCashWeightPct)
    : 0;
  const residualContributionPct = Math.min(positiveResidualCashPct, cashTargetShortfallPct);
  const realizedCashLikeWeightPct = investedCashWeightPct + residualContributionPct;
  const unallocatedResidualCashPct = Math.max(0, positiveResidualCashPct - residualContributionPct);
  const cashExecution = Number.isFinite(targetCashWeightPct)
    ? {
        targetWeightPct: roundPct(targetCashWeightPct),
        investedWeightPct: roundPct(investedCashWeightPct),
        residualContributionPct: roundPct(residualContributionPct),
        realizedWeightPct: roundPct(realizedCashLikeWeightPct),
        driftPct: roundPct(realizedCashLikeWeightPct - targetCashWeightPct),
        unallocatedResidualPct: roundPct(unallocatedResidualCashPct),
      }
    : null;

  return {
    version: 1,
    complete,
    baseCurrency: typeof baseCurrency === 'string' && baseCurrency.trim() ? baseCurrency.trim().toUpperCase() : null,
    capitalBase: capital > 0 ? roundMoney(capital) : null,
    targetAmountBase: complete ? roundMoney(targetAmountBase) : null,
    targetWeightPct: complete ? roundPct(targetWeightPct) : null,
    investedAmountBase: complete ? roundMoney(investedAmountBase) : null,
    realizedWeightPct: complete ? roundPct(realizedWeightPct) : null,
    executionResidualCashBase: roundMoney(executionResidualCashBase),
    executionResidualCashPct: roundPct(executionResidualCashPct),
    cashExecution,
    holdings: rows.map(({ _targetAmountBase, _investedAmountBase, ...row }) => row),
  };
}

function getWholeShareExecutionDriftIssues(execution, thresholds = WHOLE_SHARE_EXECUTION_THRESHOLDS) {
  if (!execution || typeof execution !== 'object') return [];
  const issues = [];
  const capitalBase = Number(execution.capitalBase);
  const targetAmountBase = Number(execution.targetAmountBase);
  const targetWeightPct = Number(execution.targetWeightPct);
  const investedAmountBase = Number(execution.investedAmountBase);
  const realizedWeightPct = Number(execution.realizedWeightPct);
  const moneyTolerance = 0.01;
  const pctTolerance = 0.01;

  if (
    (Number.isFinite(capitalBase) && Number.isFinite(targetAmountBase) && targetAmountBase > capitalBase + moneyTolerance) ||
    (Number.isFinite(targetWeightPct) && targetWeightPct > 100 + pctTolerance)
  ) {
    issues.push({
      issueType: 'execution_target_over_budget',
      severity: 'blocking',
      capitalBase: execution.capitalBase,
      targetAmountBase: execution.targetAmountBase,
      targetWeightPct: execution.targetWeightPct,
    });
  }

  if (
    (Number.isFinite(capitalBase) &&
      Number.isFinite(investedAmountBase) &&
      investedAmountBase > capitalBase + moneyTolerance) ||
    (Number.isFinite(realizedWeightPct) && realizedWeightPct > 100 + pctTolerance)
  ) {
    issues.push({
      issueType: 'execution_over_budget',
      severity: 'blocking',
      capitalBase: execution.capitalBase,
      investedAmountBase: execution.investedAmountBase,
      realizedWeightPct: execution.realizedWeightPct,
      executionResidualCashBase: execution.executionResidualCashBase,
    });
  }

  const rawResidualPct = Number(execution.executionResidualCashPct);
  const economicResidualPct = Number(execution.cashExecution?.unallocatedResidualPct);
  const residualPct = Number.isFinite(economicResidualPct) ? economicResidualPct : rawResidualPct;
  if (Number.isFinite(residualPct) && residualPct > thresholds.maxTotalResidualPct) {
    issues.push({
      issueType: 'execution_residual',
      executionResidualCashBase: execution.executionResidualCashBase,
      executionResidualCashPct: residualPct,
      rawExecutionResidualCashPct: Number.isFinite(rawResidualPct) ? rawResidualPct : null,
      maxTotalResidualPct: thresholds.maxTotalResidualPct,
    });
  }

  (Array.isArray(execution.holdings) ? execution.holdings : []).forEach((holding) => {
    const driftPct = Number(holding?.weightDriftPct);
    if (!Number.isFinite(driftPct) || Math.abs(driftPct) <= thresholds.maxHoldingAbsoluteDriftPct) return;
    const cashClassDriftPct = Number(execution.cashExecution?.driftPct);
    if (
      holding?.allocationBucket === 'cash' &&
      Number.isFinite(cashClassDriftPct) &&
      Math.abs(cashClassDriftPct) <= thresholds.maxHoldingAbsoluteDriftPct
    )
      return;
    issues.push({
      issueType: 'holding_weight_drift',
      ...holding,
      maxHoldingAbsoluteDriftPct: thresholds.maxHoldingAbsoluteDriftPct,
    });
  });
  return issues;
}

/**
 * Costruisce il payload di errore quando una proposta non e eseguibile
 * con quote intere dato il budget disponibile.
 * Usato da create/import/rebalance.
 * Non salva portfolio e non applica proposalPolicy.
 */
function buildWholeShareAmountIssuePayload(holdings, context = {}) {
  const holdingRows = Array.isArray(holdings) ? holdings : [];
  const requiredAmounts = holdingRows
    .map((holding) => Number(holding?.requiredBaseAmount))
    .filter((value) => Number.isFinite(value) && value > 0);
  const requiredMinimumAmount = requiredAmounts.length ? Math.max(...requiredAmounts) : null;
  const suggestedMinimumAmount = roundAmountUp(requiredMinimumAmount);
  const baseCurrency =
    typeof context.baseCurrency === 'string' && context.baseCurrency.trim()
      ? context.baseCurrency.trim().toUpperCase()
      : holdingRows.find((holding) => typeof holding?.baseCurrency === 'string' && holding.baseCurrency)?.baseCurrency ||
        null;
  const currentAmount = roundMoney(context.currentAmount);

  return {
    error: 'PORTFOLIO_AMOUNT_TOO_LOW_FOR_WHOLE_SHARES',
    message:
      'Portfolio was not saved because the current amount is too low to buy whole shares for one or more selected instruments.',
    currentAmount,
    baseCurrency,
    requiredMinimumAmount: roundMoney(requiredMinimumAmount),
    suggestedMinimumAmount,
    holdings: holdingRows,
  };
}

function normalizeProposalRetryIssues(value) {
  return (Array.isArray(value) ? value : [])
    .filter((issue) => issue && typeof issue === 'object' && issue.retryable !== false)
    .map((issue) => ({
      ...issue,
      code: typeof issue.code === 'string' && issue.code.trim() ? issue.code.trim() : 'PORTFOLIO_PROPOSAL_REVIEW_FAILED',
      severity: issue.severity === 'hard' ? 'hard' : 'soft',
      retryKind: typeof issue.retryKind === 'string' && issue.retryKind.trim() ? issue.retryKind.trim() : 'proposal_review',
    }));
}

function buildProposalRetryAudit({
  maxAttempts,
  attempted = false,
  kind = null,
  triggerIssues = [],
  outcome = 'not_needed',
  originalProposalRetained = false,
  unresolvedIssues = [],
} = {}) {
  const issueCodes = (issues) =>
    Array.from(
      new Set(
        (Array.isArray(issues) ? issues : [])
          .map((issue) => (typeof issue?.code === 'string' ? issue.code.trim() : ''))
          .filter(Boolean)
      )
    );

  return {
    version: 1,
    maxProposalAttempts: Number(maxAttempts) || 2,
    attempted: attempted === true,
    kind: kind || null,
    triggerIssueCodes: issueCodes(triggerIssues),
    outcome,
    originalProposalRetained: originalProposalRetained === true,
    unresolvedIssueCodes: issueCodes(unresolvedIssues),
  };
}

/**
 * Invoca l'AI e coordina un solo retry condiviso tra validation,
 * eseguibilita e review strutturate della proposta.
 * Usato da create/import/rebalance.
 * Non salva portfolio e non applica proposalPolicy.
 */
async function generatePortfolioProposalWithWholeShareRetry({
  prompt,
  system,
  baseCurrency,
  budgetBase,
  useFallbackSymbol = false,
  normalizeProposal = null,
  maxAttempts = 2,
  db = null,
  traceId = null,
  aiTimeoutMs = null,
  aiService,
  safeJsonParse,
  buildWholeShareRetryPrompt,
  buildValidationRetryPrompt = null,
  evaluateProposalRetryIssues = null,
  buildProposalReviewRetryPrompt = null,
  onAiResponse = null,
  enrichmentOptions = null,
  enrichProposalHoldings: enrichProposalHoldingsFn = enrichProposalHoldings,
  getWholeShareAmountIssueHoldings: getWholeShareAmountIssueHoldingsFn = getWholeShareAmountIssueHoldings,
  executionQualityMode = 'observe',
  aiProviderMaxAttempts = 2,
  aiProviderRetryBackoffMs = 400,
}) {
  let currentPrompt = prompt;
  let lastProposal = null;
  let lastEnrichedProposal = null;
  let lastWholeShareIssues = [];
  let lastExecution = null;
  let lastExecutionIssues = [];
  let aiProviderRetryCount = 0;
  let currentRetryKind = 'initial';
  let operationalRetryReference = null;
  let proposalReviewRetryReference = null;
  let retryTriggerIssues = [];
  let lastProposalReviewIssues = [];
  const proposalAttemptLimit = Math.min(Math.max(Math.trunc(Number(maxAttempts)) || 2, 1), 2);
  const attempts = [];
  const retainProposalReference = (reference, outcome, unresolvedIssues = null) => {
    if (!reference) return null;
    return {
      accepted: true,
      proposal: reference.proposal,
      enrichedProposal: reference.enrichedProposal,
      wholeShareIssues: reference.wholeShareIssues,
      execution: reference.execution,
      executionIssues: reference.executionIssues,
      proposalReviewIssues: reference.proposalReviewIssues || [],
      retryUsed: true,
      retryReason: currentRetryKind,
      executionRetryRejected: false,
      executionRetryRejection: null,
      proposalRetryAudit: buildProposalRetryAudit({
        maxAttempts: proposalAttemptLimit,
        attempted: true,
        kind: currentRetryKind,
        triggerIssues: retryTriggerIssues,
        outcome,
        originalProposalRetained: true,
        unresolvedIssues: unresolvedIssues || reference.proposalReviewIssues || [],
      }),
      attempts,
      aiProviderRetryCount,
    };
  };
  const retainProposalBeforeReviewRetry = (outcome, unresolvedIssues = null) =>
    retainProposalReference(proposalReviewRetryReference, outcome, unresolvedIssues);

  for (let attempt = 0; attempt < proposalAttemptLimit; attempt += 1) {
    let aiResponse;
    for (let providerAttempt = 0; providerAttempt < aiProviderMaxAttempts; providerAttempt += 1) {
      try {
        aiResponse = await aiService.invokeAI(undefined, currentPrompt, system, { timeoutMs: aiTimeoutMs });
        break;
      } catch (error) {
        const canRetry = providerAttempt + 1 < aiProviderMaxAttempts && isRetryableAiProviderError(error);
        if (!canRetry) {
          const retainedProposal = retainProposalBeforeReviewRetry('retry_provider_error_original_retained');
          if (retainedProposal) return retainedProposal;
          error.aiProviderRetryCount = aiProviderRetryCount;
          throw error;
        }
        aiProviderRetryCount += 1;
        await sleep(aiProviderRetryBackoffMs * (providerAttempt + 1));
      }
    }
    if (typeof onAiResponse === 'function') {
      onAiResponse(aiResponse, {
        attempt: attempt + 1,
        retry: attempt > 0,
        retryKind: currentRetryKind,
        prompt: currentPrompt,
      });
    }
    const proposal = safeJsonParse(aiResponse);
    if (!proposal) {
      const retainedProposal = retainProposalBeforeReviewRetry('retry_invalid_json_original_retained');
      if (retainedProposal) return retainedProposal;
      throw new Error('AI response is not a valid JSON.');
    }

    if (typeof normalizeProposal === 'function') {
      try {
        normalizeProposal(proposal);
      } catch (error) {
        lastProposal = proposal;
        attempts.push({
          attempt: attempt + 1,
          retryKind: currentRetryKind,
          accepted: false,
          proposal,
          validationIssue: error?.validationIssue || null,
        });
        const retainedProposal = retainProposalBeforeReviewRetry('retry_invalid_original_retained');
        if (retainedProposal) return retainedProposal;
        if (attempt + 1 >= proposalAttemptLimit || typeof buildValidationRetryPrompt !== 'function') {
          error.proposalRetryAudit = buildProposalRetryAudit({
            maxAttempts: proposalAttemptLimit,
            attempted: attempt > 0,
            kind: attempt > 0 ? currentRetryKind : null,
            triggerIssues: retryTriggerIssues,
            outcome: attempt > 0 ? 'retry_exhausted' : 'not_attempted',
            unresolvedIssues: [error?.validationIssue || error],
          });
          error.proposalAttempts = attempts;
          throw error;
        }

        const retryPrompt = buildValidationRetryPrompt(prompt, error?.validationIssue || error, {
          baseCurrency,
          currentAmount: budgetBase,
          proposal,
        });
        if (!retryPrompt) throw error;

        currentPrompt = retryPrompt;
        currentRetryKind = 'validation';
        retryTriggerIssues = [error?.validationIssue || error];
        continue;
      }
    }

    const proposalReviewMayChangeAllocation =
      retryTriggerIssues.length > 0 && retryTriggerIssues.every((issue) => issue?.allowAssetAllocationChange === true);
    if (
      currentRetryKind !== 'initial' &&
      currentRetryKind !== 'validation' &&
      operationalRetryReference &&
      !proposalReviewMayChangeAllocation
    ) {
      const candidateAllocation = getProposalAllocationSnapshot(proposal);
      const allocationChanges = getAllocationChanges(operationalRetryReference.assetAllocation, candidateAllocation);
      if (allocationChanges.length) {
        attempts.push({
          attempt: attempt + 1,
          retryKind: currentRetryKind,
          accepted: false,
          proposal,
          rejectionCode: 'EXECUTION_RETRY_CHANGED_ASSET_ALLOCATION',
          allocationChanges,
        });
        const retainedProposal = retainProposalBeforeReviewRetry('retry_changed_allocation_original_retained');
        if (retainedProposal) return retainedProposal;
        return {
          accepted: false,
          proposal: operationalRetryReference.proposal,
          enrichedProposal: operationalRetryReference.enrichedProposal,
          wholeShareIssues: operationalRetryReference.wholeShareIssues,
          execution: operationalRetryReference.execution,
          executionIssues: operationalRetryReference.executionIssues,
          retryUsed: true,
          retryReason: currentRetryKind,
          executionRetryRejected: true,
          executionRetryRejection: {
            code: 'EXECUTION_RETRY_CHANGED_ASSET_ALLOCATION',
            allocationChanges,
          },
          proposalReviewIssues: lastProposalReviewIssues,
          proposalRetryAudit: buildProposalRetryAudit({
            maxAttempts: proposalAttemptLimit,
            attempted: true,
            kind: currentRetryKind,
            triggerIssues: retryTriggerIssues,
            outcome: 'retry_rejected_changed_allocation',
          }),
          attempts,
          aiProviderRetryCount,
        };
      }
    }

    const enrichedProposal = await enrichProposalHoldingsFn(proposal, {
      ...(enrichmentOptions && typeof enrichmentOptions === 'object' ? enrichmentOptions : {}),
      baseCurrency,
      budgetBase,
      useFallbackSymbol,
      db,
      traceId,
    });
    const wholeShareIssues = getWholeShareAmountIssueHoldingsFn(enrichedProposal.holdings, {
      baseCurrency,
      currentAmount: budgetBase,
    });
    const execution = buildWholeShareExecutionSummary(enrichedProposal, {
      capitalBase: budgetBase,
      baseCurrency,
    });
    const executionIssues = getWholeShareExecutionDriftIssues(execution);
    enrichedProposal.execution = execution;

    lastProposal = proposal;
    lastEnrichedProposal = enrichedProposal;
    lastWholeShareIssues = wholeShareIssues;
    lastExecution = execution;
    lastExecutionIssues = executionIssues;

    const proposalReviewIssues = normalizeProposalRetryIssues(
      typeof evaluateProposalRetryIssues === 'function'
        ? await evaluateProposalRetryIssues({
            proposal,
            enrichedProposal,
            attempt: attempt + 1,
            retryKind: currentRetryKind,
          })
        : []
    );
    lastProposalReviewIssues = proposalReviewIssues;

    const blockingExecutionIssues = executionIssues.filter((issue) => issue?.severity === 'blocking');
    const onlyNonBlockingHoldingDrift =
      !wholeShareIssues.length &&
      executionIssues.length > 0 &&
      executionIssues.every((issue) => issue?.issueType === 'holding_weight_drift' && issue?.severity !== 'blocking');
    const retryExecutionIssues =
      executionQualityMode === 'retry' && !onlyNonBlockingHoldingDrift ? executionIssues : blockingExecutionIssues;
    const technicallyAccepted = !wholeShareIssues.length && !retryExecutionIssues.length;
    const mayRetryProposalReview =
      technicallyAccepted &&
      proposalReviewIssues.length > 0 &&
      attempt + 1 < proposalAttemptLimit &&
      typeof buildProposalReviewRetryPrompt === 'function';
    const proposalReviewRetryPrompt = mayRetryProposalReview
      ? buildProposalReviewRetryPrompt(prompt, proposalReviewIssues, {
          baseCurrency,
          currentAmount: budgetBase,
          proposal,
        })
      : null;
    const canRetryProposalReview = typeof proposalReviewRetryPrompt === 'string' && proposalReviewRetryPrompt.trim();
    const accepted = technicallyAccepted && !canRetryProposalReview;

    attempts.push({
      attempt: attempt + 1,
      retryKind: currentRetryKind,
      accepted,
      technicallyAccepted,
      proposal,
      execution,
      wholeShareIssues,
      executionIssues,
      proposalReviewIssues,
    });

    if (technicallyAccepted && proposalReviewRetryReference && proposalReviewIssues.length) {
      return retainProposalBeforeReviewRetry('retry_unresolved_original_retained', proposalReviewIssues);
    }

    if (canRetryProposalReview) {
      currentRetryKind = proposalReviewIssues[0]?.retryKind || 'proposal_review';
      retryTriggerIssues = proposalReviewIssues;
      operationalRetryReference = {
        proposal,
        enrichedProposal,
        wholeShareIssues,
        execution,
        executionIssues,
        assetAllocation: getProposalAllocationSnapshot(proposal),
      };
      proposalReviewRetryReference = {
        ...operationalRetryReference,
        proposalReviewIssues,
      };
      currentPrompt = proposalReviewRetryPrompt;
      continue;
    }

    if (technicallyAccepted) {
      const retryAttempted = attempt > 0;
      const unresolvedAfterDifferentRetry = retryAttempted && proposalReviewIssues.length > 0;
      return {
        accepted: true,
        proposal,
        enrichedProposal,
        wholeShareIssues: [],
        execution,
        executionIssues,
        proposalReviewIssues,
        retryUsed: retryAttempted,
        retryReason: retryAttempted ? currentRetryKind : null,
        executionRetryRejected: false,
        executionRetryRejection: null,
        proposalRetryAudit: buildProposalRetryAudit({
          maxAttempts: proposalAttemptLimit,
          attempted: retryAttempted,
          kind: retryAttempted ? currentRetryKind : null,
          triggerIssues: retryTriggerIssues,
          outcome: retryAttempted
            ? unresolvedAfterDifferentRetry
              ? 'accepted_with_unresolved_soft_issues'
              : 'resolved'
            : proposalReviewIssues.length
            ? 'review_issue_not_retryable'
            : 'not_needed',
          unresolvedIssues: proposalReviewIssues,
        }),
        attempts,
        aiProviderRetryCount,
      };
    }

    if (attempt + 1 >= proposalAttemptLimit) {
      const retainedProposal = retainProposalBeforeReviewRetry('retry_execution_invalid_original_retained');
      if (retainedProposal) return retainedProposal;
      break;
    }

    currentRetryKind = wholeShareIssues.length ? 'whole_share_feasibility' : 'execution_quality';
    const operationalIssues = [
      ...wholeShareIssues.map((issue) => ({
        ...issue,
        code: 'PORTFOLIO_WHOLE_SHARE_FEASIBILITY',
        severity: 'hard',
      })),
      ...retryExecutionIssues.map((issue) => ({
        ...issue,
        code: `PORTFOLIO_${String(issue?.issueType || 'EXECUTION_QUALITY').toUpperCase()}`,
        severity: 'hard',
      })),
    ];
    retryTriggerIssues = [...operationalIssues, ...proposalReviewIssues];
    operationalRetryReference = {
      proposal,
      enrichedProposal,
      wholeShareIssues,
      execution,
      executionIssues,
      assetAllocation: getProposalAllocationSnapshot(proposal),
    };
    currentPrompt = buildWholeShareRetryPrompt(prompt, wholeShareIssues.length ? wholeShareIssues : retryExecutionIssues, {
      baseCurrency,
      currentAmount: budgetBase,
      execution,
      targetAssetAllocation: getProposalAllocationSnapshot(proposal),
    });
    if (proposalReviewIssues.length && typeof buildProposalReviewRetryPrompt === 'function') {
      currentPrompt =
        buildProposalReviewRetryPrompt(currentPrompt, proposalReviewIssues, {
          baseCurrency,
          currentAmount: budgetBase,
          proposal,
        }) || currentPrompt;
    }
  }

  return {
    accepted: false,
    proposal: lastProposal,
    enrichedProposal: lastEnrichedProposal,
    wholeShareIssues: lastWholeShareIssues,
    execution: lastExecution,
    executionIssues: lastExecutionIssues,
    proposalReviewIssues: lastProposalReviewIssues,
    retryUsed: attempts.length > 1,
    retryReason: currentRetryKind === 'initial' ? null : currentRetryKind,
    executionRetryRejected: true,
    executionRetryRejection: {
      code: 'PORTFOLIO_EXECUTION_RETRY_EXHAUSTED',
      executionIssues: lastExecutionIssues,
      wholeShareIssues: lastWholeShareIssues,
    },
    proposalRetryAudit: buildProposalRetryAudit({
      maxAttempts: proposalAttemptLimit,
      attempted: attempts.length > 1,
      kind: currentRetryKind === 'initial' ? null : currentRetryKind,
      triggerIssues: retryTriggerIssues,
      outcome: attempts.length > 1 ? 'retry_exhausted' : 'not_attempted',
      unresolvedIssues: lastProposalReviewIssues,
    }),
    attempts,
    aiProviderRetryCount,
  };
}

module.exports = {
  allocationSum,
  buildLocalMarketDataFromHolding,
  buildWholeShareAmountIssuePayload,
  buildWholeShareExecutionSummary,
  createPortfolioBaseCurrencyRequiredError,
  enrichProposalHoldings,
  generatePortfolioProposalWithWholeShareRetry,
  getIncompleteEnrichedHoldings,
  getPortfolioInputQualityIssue,
  getRequiredHoldingPriceCurrency,
  getRequiredPortfolioBaseCurrencyFromDoc,
  getReusableHoldingFx,
  getWholeShareAmountIssueHoldings,
  getWholeShareExecutionDriftIssues,
  isCompleteMarketDataForEnrichment,
  isRetryableAiProviderError,
  mergeMarketDataForEnrichment,
  normalizeProposalWeightPct,
  roundAmountUp,
  roundMoney,
  resolveHoldingsSymbolsForAnalysis,
  sanitizePortfolioInput,
  WHOLE_SHARE_EXECUTION_THRESHOLDS,
  withResolvedHoldingSymbols,
};
