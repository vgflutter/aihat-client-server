/* eslint-disable no-use-before-define, no-restricted-syntax, no-await-in-loop, no-nested-ternary */
const logger = require('../../../config/logger');
const { getInternalErrorDetails, internalErrorBody } = require('../../../utils/internalErrorBody');
const { buildPortfolioDiagnosisEvidence } = require('../../../services/portfolioDiagnosisEvidence.service');
const { buildPortfolioFxEvidence } = require('../../../services/portfolioDiagnosisFx.service');
const { buildImportedPortfolioDiagnostics } = require('../../../services/portfolioImport.service');
const {
  findUniverseTaxonomy,
  resolveClassicUniverseMembershipFilter,
} = require('../../../services/universeTaxonomy.service');
const {
  fallbackInvestmentFactorsForCategory,
  fallbackMacroExposureForCategory,
  fetchLiquiditySnapshot,
  getRegionWeightsLookthrough,
  getSectorWeightsLookthrough,
  normalizeWeights01,
} = require('../../../services/portfolioAnalytics.service');
const {
  getRequiredHoldingPriceCurrency,
  getRequiredPortfolioBaseCurrencyFromDoc,
} = require('../../../services/portfolioProposalExecution.service');
const { computePortfolioVolatility } = require('../../../utils/portfolioVolatility');
const { resolvePortfolioAssetMap } = require('../../../utils/marketDataResolver');

const DEFAULT_UNIVERSE_SET_ID = 'universe_set_default_v1';
const DEFAULT_UNIVERSE_TAXONOMY_ID = 'universe_taxonomy_v2_1';

const DEFAULT_PORTFOLIO_AI_TIMEOUT_MS = readPositiveMsEnv('PORTFOLIO_AI_TIMEOUT_MS', 320_000);
const REBALANCE_AI_TIMEOUT_MS = readPositiveMsEnv('REBALANCE_AI_TIMEOUT_MS', DEFAULT_PORTFOLIO_AI_TIMEOUT_MS);
const CREATE_PORTFOLIO_AI_TIMEOUT_MS = readPositiveMsEnv('CREATE_PORTFOLIO_AI_TIMEOUT_MS', DEFAULT_PORTFOLIO_AI_TIMEOUT_MS);
const GUIDED_ADAPT_AI_TIMEOUT_MS = readPositiveMsEnv('GUIDED_ADAPT_AI_TIMEOUT_MS', DEFAULT_PORTFOLIO_AI_TIMEOUT_MS);

function handleApiError(res, error, endpoint) {
  if (error?.provider === 'openai') {
    logger.error(`${endpoint} AI provider error: %j`, {
      provider: error.provider,
      providerCode: error.providerCode,
      providerType: error.providerType,
      status: error.status,
      message: error.providerMessage || error.message,
    });

    return res.status(503).json({
      error: 'AI_PROVIDER_UNAVAILABLE',
      message: 'Servizio AI temporaneamente non disponibile. Riprova tra poco.',
      provider: error.provider,
      providerCode: error.providerCode || null,
      providerType: error.providerType || null,
    });
  }

  if (
    error?.code === 'PORTFOLIO_BASE_CURRENCY_REQUIRED' ||
    error?.code === 'HOLDING_PRICE_CURRENCY_REQUIRED' ||
    error?.code === 'IMPORT_BASE_CURRENCY_REQUIRED'
  ) {
    return res.status(422).json({
      error: error.code,
      message: error.message,
    });
  }

  const details = getInternalErrorDetails(error);
  logger.error(`${endpoint} API Error: %s`, details);

  return res.status(500).json(internalErrorBody(`${endpoint} API Error`, error));
}

function readPositiveMsEnv(name, fallbackMs) {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallbackMs;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return fallbackMs;
  return Math.max(5_000, Math.floor(value));
}

function isAiProviderError(error) {
  if (!error || typeof error !== 'object') return false;
  const provider = typeof error.provider === 'string' ? error.provider.toLowerCase() : '';
  return provider === 'openai';
}

function isAiProviderTimeoutError(error) {
  if (!isAiProviderError(error)) return false;
  return (
    error.isTimeout === true ||
    error.code === 'ECONNABORTED' ||
    error.code === 'ETIMEDOUT' ||
    error.code === 'AI_REQUEST_TIMEOUT' ||
    /timeout|timed out|aborted/i.test(String(error.providerMessage || error.message || ''))
  );
}

function normalizeRiskProfileResultForLLM(result) {
  if (!result || typeof result !== 'object') return null;

  return {
    description_en: result.description_en,
    profile: result.profile,
    profileSummary: result.profileSummary,
    portfolioPromptText: result.portfolioPromptText,
    constructionPolicy:
      result.constructionPolicy && typeof result.constructionPolicy === 'object' ? result.constructionPolicy : undefined,
    error: result.error ?? null,
  };
}

function toInvestorDefaultsForLLM(inv) {
  const slim = {
    riskProfile: normalizeRiskProfileResultForLLM(inv?.result),
  };

  return JSON.parse(JSON.stringify(slim));
}

function normalizeEmail(req) {
  const email = req.auth?.email || req.auth?.sub;
  if (!email) return null;
  return String(email).trim().toLowerCase();
}

function getPortfolioSelectionFromRequest(req) {
  return {
    queryPortfolioId: req.query?.portfolioId,
    bodyPortfolioId: req.body?.portfolioId,
  };
}

function daysSinceDate(value) {
  if (!value) return null;
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return null;
  const deltaMs = Date.now() - dt.getTime();
  if (!Number.isFinite(deltaMs) || deltaMs < 0) return 0;
  return Math.floor(deltaMs / (24 * 60 * 60 * 1000));
}

function hoursSinceDate(value) {
  if (!value) return null;
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return null;
  const deltaMs = Date.now() - dt.getTime();
  if (!Number.isFinite(deltaMs) || deltaMs < 0) return 0;
  return deltaMs / (60 * 60 * 1000);
}

async function loadInvestorDefaults(db, emailNorm) {
  const riskDoc = await db.collection('risk_profiles').findOne({ email: emailNorm });

  return riskDoc;
}

async function loadUserContentLocale(db, emailNorm) {
  const user = await db
    .collection('users')
    .findOne({ email: emailNorm }, { projection: { 'preferences.contentLocale': 1 } });

  const raw =
    typeof user?.preferences?.contentLocale === 'string' ? user.preferences.contentLocale.trim().toLowerCase() : '';
  const base = raw.split(/[-_]/)[0];
  return base === 'en' ? 'en' : 'it';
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

function isFxRelatedWeakness(message) {
  const text = String(message || '')
    .trim()
    .toLowerCase();
  if (!text) return false;
  return text.includes('esposizione valutaria') || text.includes('valuta base');
}

function inferImportedRiskFromAllocation(assetAllocation) {
  const equities = Number(assetAllocation?.equities || 0);
  const bonds = Number(assetAllocation?.bonds || 0);
  const cash = Number(assetAllocation?.cash || 0);

  if (equities >= 75 && bonds + cash <= 20) return 'aggressive';
  if (equities <= 45 && bonds + cash >= 35) return 'conservative';
  return 'balanced';
}

function titleCaseWord(value) {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  if (!raw) return '';
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function inferLegacyDistributionLabel(name) {
  const text = String(name || '').toLowerCase();
  if (!text) return 'N/A';
  if (/\bacc\b|accum/.test(text)) return 'Accumulation';
  if (/\bdist\b|distrib/.test(text)) return 'Distribution';
  return 'N/A';
}

function mapAssetClassToLegacyType(assetClass) {
  const x = typeof assetClass === 'string' ? assetClass.trim().toLowerCase() : '';
  if (x === 'equity') return 'ETF';
  if (x === 'bonds' || x === 'bond') return 'ETF';
  if (x === 'cash') return 'ETF';
  if (x === 'commodities' || x === 'commodity') return 'ETC';
  return 'N/A';
}

function mapProviderAssetToLegacyType(asset) {
  const assetClass = typeof asset?.assetClass === 'string' ? asset.assetClass.trim().toLowerCase() : '';
  const typeText = [asset?.type, asset?.name, asset?.symbol].filter(Boolean).join(' ').toLowerCase();
  const isEtf = asset?.isEtf === true || /\betf\b|\bucits\b/.test(typeText);
  const isFund = asset?.isFund === true || /\bfund\b/.test(typeText);
  const isEtc = /\betc\b|exchange traded commodity|physical gold|physical silver|physical platinum|physical palladium/.test(
    typeText
  );

  if (assetClass === 'commodities' || assetClass === 'commodity') {
    if (isEtc) return 'ETC';
    return isEtf || isFund ? 'Commodity ETF' : 'Commodity';
  }
  if (assetClass === 'cash') return isEtf || isFund ? 'Money Market Fund' : 'Cash';
  if (assetClass === 'bonds' || assetClass === 'bond') return isEtf || isFund ? 'Bond ETF' : 'Bond';
  if (assetClass === 'equity') return isEtf || isFund ? 'Equity ETF' : 'Stock';
  return mapAssetClassToLegacyType(assetClass);
}

function volatilityToLegacyRisk(volatilityPct) {
  if (typeof volatilityPct !== 'number' || !Number.isFinite(volatilityPct)) return 'N/A';
  if (volatilityPct >= 20) return 'Alto';
  if (volatilityPct >= 10) return 'Medio';
  return 'Basso';
}

function mapLiquidityBucketToLegacy(bucket) {
  if (bucket === 'High Liquidity') return 'High';
  if (bucket === 'Medium Liquidity') return 'Medium';
  if (bucket === 'Low Liquidity') return 'Low';
  return 'N/A';
}

function rowsToWeightMap(rows, keyField) {
  const out = {};
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const key = typeof row?.[keyField] === 'string' ? row[keyField].trim() : '';
    const weight = Number(row?.weight);
    if (!key || !Number.isFinite(weight) || weight <= 0) return;
    out[key] = Number(weight.toFixed(4));
  });
  return out;
}

function normalizeSavedPortfolioAmount(doc) {
  const amountFromInput =
    typeof doc?.portfolioInput?.amount === 'number' && Number.isFinite(doc.portfolioInput.amount)
      ? doc.portfolioInput.amount
      : null;

  if (typeof amountFromInput === 'number') return Number(amountFromInput.toFixed(2));

  const totalFromCalc = Array.isArray(doc?.result?.holdings)
    ? doc.result.holdings.reduce((sum, row) => {
        const targetBase = Number(row?.calc?.targetBase);
        return Number.isFinite(targetBase) ? sum + targetBase : sum;
      }, 0)
    : 0;

  return totalFromCalc > 0 ? Number(totalFromCalc.toFixed(2)) : 0;
}

function readSavedHoldingWeight(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function buildSymbolVolatilityMap(assetsBySymbol) {
  const result = new Map();
  Object.entries(assetsBySymbol && typeof assetsBySymbol === 'object' ? assetsBySymbol : {}).forEach(([symbol, row]) => {
    const annualized = row?.volAnnualized;
    if (typeof annualized === 'number' && Number.isFinite(annualized) && annualized >= 0) {
      result.set(symbol, Number((annualized * 100).toFixed(2)));
    }
  });
  return result;
}

function formatPctOrNull(value, decimals = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Number(value.toFixed(decimals));
}

async function buildSavedPortfolioAnalysisContext({ db, doc, investorDefaults, emailNorm, macroText, contentLocale }) {
  if (!doc?.result || !Array.isArray(doc?.result?.holdings) || doc.result.holdings.length === 0) {
    throw new Error('No saved portfolio holdings available.');
  }

  const baseCurrency = getRequiredPortfolioBaseCurrencyFromDoc(doc);
  const totalAmount = normalizeSavedPortfolioAmount(doc);
  const sourceRisk = investorDefaults?.result?.profile?.code || null;

  const rawHoldings = Array.isArray(doc?.result?.holdings) ? doc.result.holdings : [];
  const initialHoldings = rawHoldings.map((holding) => ({
    isin: typeof holding?.isin === 'string' ? holding.isin.trim().toUpperCase() : null,
    symbol:
      typeof holding?.symbol === 'string' && holding.symbol.trim()
        ? holding.symbol.trim().toUpperCase()
        : typeof holding?.ticker === 'string' && holding.ticker.trim()
        ? holding.ticker.trim().toUpperCase()
        : null,
    name: typeof holding?.name === 'string' ? holding.name.trim() : null,
    // Keep the saved vector on one common scale. Converting each row independently
    // would misread a valid 0.65% position as 65% when the other rows use percentages.
    weight: readSavedHoldingWeight(holding?.weight ?? holding?.allocation ?? holding?.weightPct),
    priceCcy: getRequiredHoldingPriceCurrency(holding),
    assetClass: typeof holding?.assetClass === 'string' ? holding.assetClass.trim() : null,
    categoryId: typeof holding?.categoryId === 'string' ? holding.categoryId.trim() : null,
    productType: typeof holding?.productType === 'string' ? holding.productType.trim() : null,
    securityType: typeof holding?.securityType === 'string' ? holding.securityType.trim() : null,
    sourceProductType: typeof holding?.sourceProductType === 'string' ? holding.sourceProductType.trim() : null,
    documentSection: typeof holding?.documentSection === 'string' ? holding.documentSection.trim() : null,
    classificationSource: typeof holding?.classificationSource === 'string' ? holding.classificationSource.trim() : null,
    classificationConfidence:
      typeof holding?.classificationConfidence === 'string' ? holding.classificationConfidence.trim() : null,
  }));

  const resolvableIsins = initialHoldings.filter((row) => row.isin).map((row) => row.isin);
  const assetByIsin = resolvableIsins.length
    ? await resolvePortfolioAssetMap(resolvableIsins, {
        db,
        holdings: initialHoldings,
        validateHistory: false,
        includeFundDetails: true,
        logExternal: false,
        traceId: 'saved-portfolio-analysis',
      })
    : new Map();
  const universeAssetRows = resolvableIsins.length
    ? await db
        .collection('universe_assets')
        .find(
          {
            $or: [{ _id: { $in: resolvableIsins } }, { isin: { $in: resolvableIsins } }],
          },
          {
            projection: {
              _id: 1,
              isin: 1,
              quoteCurrency: 1,
              hedged: 1,
              hedgeTo: 1,
              k: 1,
              type: 1,
            },
          }
        )
        .toArray()
    : [];
  const universeAssetByIsin = new Map();
  universeAssetRows.forEach((row) => {
    const isin =
      (typeof row?.isin === 'string' && row.isin.trim().toUpperCase()) ||
      (typeof row?._id === 'string' && row._id.trim().toUpperCase()) ||
      null;
    if (isin) universeAssetByIsin.set(isin, row);
  });

  const normalizedHoldings = normalizeWeights01(
    initialHoldings
      .map((holding) => ({
        ...holding,
        symbol: holding.symbol || (holding.isin ? assetByIsin.get(holding.isin)?.symbol || null : null),
        providerAsset: holding.isin ? assetByIsin.get(holding.isin) || null : null,
      }))
      .filter((holding) => holding.isin),
    (holding) => holding.weight
  ).map((row) => ({
    ...row.item,
    weight: row.weight,
    amount: totalAmount > 0 ? Number((row.weight * totalAmount).toFixed(2)) : 0,
  }));

  if (!normalizedHoldings.length) {
    throw new Error('No valid saved portfolio holdings available.');
  }

  const taxonomyDoc =
    (await findUniverseTaxonomy(db, DEFAULT_UNIVERSE_TAXONOMY_ID, {
      projection: { categories: 1, investmentFactorsModel: 1, macroeconomicExposureModel: 1 },
    })) || {};
  const categoryRows = Array.isArray(taxonomyDoc?.categories) ? taxonomyDoc.categories : [];
  const categoryById = new Map(categoryRows.map((row) => [typeof row?.id === 'string' ? row.id.trim() : '', row]));

  const memberships = await db
    .collection('universe_memberships')
    .find(
      {
        isin: { $in: normalizedHoldings.map((holding) => holding.isin) },
        setId: DEFAULT_UNIVERSE_SET_ID,
        taxonomyId: DEFAULT_UNIVERSE_TAXONOMY_ID,
        ...(await resolveClassicUniverseMembershipFilter(db)),
      },
      { projection: { isin: 1, categoryId: 1 } }
    )
    .toArray();

  const membershipByIsin = new Map(
    memberships.map((row) => [typeof row?.isin === 'string' ? row.isin.trim().toUpperCase() : '', row])
  );

  const enrichedHoldings = normalizedHoldings.map((holding) => {
    const membership = membershipByIsin.get(holding.isin) || null;
    const providerAsset = holding.providerAsset || assetByIsin.get(holding.isin) || null;
    const universeAsset = universeAssetByIsin.get(holding.isin) || null;
    const explicitProductType =
      [holding.productType, holding.securityType, holding.sourceProductType]
        .find((value) => typeof value === 'string' && value.trim())
        ?.trim()
        .toLowerCase() || null;
    const normalizedDocumentSection =
      typeof holding.documentSection === 'string' ? holding.documentSection.trim().toLowerCase() : '';
    const hasExplicitStructuredProduct =
      ['certificate', 'certificates', 'structured note', 'structured product', 'structured security'].includes(
        explicitProductType
      ) || normalizedDocumentSection === 'certificati';
    const hasVerifiedDocumentClassification =
      holding.classificationConfidence === 'high' &&
      ['bank_document_verified', 'bank_document', 'document_section'].includes(holding.classificationSource);
    const categoryId =
      (hasExplicitStructuredProduct &&
        ((typeof holding?.categoryId === 'string' && holding.categoryId.trim()) || 'DOCUMENT_STRUCTURED_CERTIFICATE')) ||
      (hasVerifiedDocumentClassification && typeof holding?.categoryId === 'string' && holding.categoryId.trim()) ||
      (typeof membership?.categoryId === 'string' && membership.categoryId.trim()) ||
      (typeof providerAsset?.categoryId === 'string' && providerAsset.categoryId.trim()) ||
      null;
    const category = categoryId ? categoryById.get(categoryId) || null : null;
    const assetClass =
      (hasExplicitStructuredProduct && 'structured_products') ||
      (hasVerifiedDocumentClassification && typeof holding.assetClass === 'string' && holding.assetClass.trim()) ||
      (typeof category?.assetClass === 'string' && category.assetClass.trim()) ||
      providerAsset?.assetClass ||
      holding.assetClass ||
      null;

    return {
      isin: holding.isin,
      symbol: holding.symbol,
      name: holding.name || providerAsset?.name || holding.isin,
      weight: holding.weight,
      amount: holding.amount,
      priceCcy: holding.priceCcy,
      quoteCurrency:
        (typeof universeAsset?.quoteCurrency === 'string' && universeAsset.quoteCurrency.trim().toUpperCase()) ||
        (typeof providerAsset?.currency === 'string' && providerAsset.currency.trim().toUpperCase()) ||
        holding.priceCcy,
      hedged: universeAsset?.hedged === true,
      hedgeTo:
        universeAsset?.hedged === true && typeof universeAsset?.hedgeTo === 'string' && universeAsset.hedgeTo.trim()
          ? universeAsset.hedgeTo.trim().toUpperCase()
          : null,
      categoryId,
      assetClass,
      productType: hasExplicitStructuredProduct ? explicitProductType : universeAsset?.type || providerAsset?.type || null,
      securityType: hasExplicitStructuredProduct ? holding.securityType || explicitProductType : null,
      type: hasExplicitStructuredProduct ? explicitProductType : providerAsset?.type || null,
      documentSection: hasExplicitStructuredProduct ? holding.documentSection || null : null,
      classificationSource: hasExplicitStructuredProduct
        ? holding.classificationSource || 'document_section'
        : holding.classificationSource || providerAsset?.classificationSource || (category ? 'taxonomy' : null),
      classificationConfidence: hasExplicitStructuredProduct
        ? 'high'
        : holding.classificationConfidence || providerAsset?.classificationConfidence || (category ? 'high' : null),
      k: universeAsset?.k || providerAsset?.k || null,
      durationBucket:
        (typeof category?.durationBucket === 'string' && category.durationBucket.trim()) ||
        (typeof providerAsset?.durationBucket === 'string' && providerAsset.durationBucket.trim()) ||
        null,
      durationYears:
        providerAsset?.durationYears != null &&
        providerAsset.durationYears !== '' &&
        Number.isFinite(Number(providerAsset.durationYears))
          ? Number(providerAsset.durationYears)
          : null,
      effectiveDuration:
        providerAsset?.effectiveDuration != null &&
        providerAsset.effectiveDuration !== '' &&
        Number.isFinite(Number(providerAsset.effectiveDuration))
          ? Number(providerAsset.effectiveDuration)
          : null,
      modifiedDuration:
        providerAsset?.modifiedDuration != null &&
        providerAsset.modifiedDuration !== '' &&
        Number.isFinite(Number(providerAsset.modifiedDuration))
          ? Number(providerAsset.modifiedDuration)
          : null,
      isEtf: providerAsset?.isEtf === true,
      isFund: providerAsset?.isFund === true,
      investmentFactors: hasExplicitStructuredProduct
        ? null
        : (category?.investmentFactors && typeof category.investmentFactors === 'object'
            ? category.investmentFactors
            : null) ||
          (providerAsset?.investmentFactors && typeof providerAsset.investmentFactors === 'object'
            ? providerAsset.investmentFactors
            : null) ||
          fallbackInvestmentFactorsForCategory(category || { assetClass }),
      macroExposure: hasExplicitStructuredProduct
        ? null
        : category?.macroExposure && typeof category.macroExposure === 'object'
        ? category.macroExposure
        : fallbackMacroExposureForCategory(category || { assetClass }),
    };
  });

  const diagnostics = buildImportedPortfolioDiagnostics({
    baseCurrency,
    enrichedHoldings,
    invalidRows: [],
    macro: macroText,
  });
  const fxRiskEvidence = buildPortfolioFxEvidence({
    holdings: enrichedHoldings,
    baseCurrency,
  });

  let symbolVolatilityMap = new Map();
  const volatilityInput = normalizedHoldings
    .filter((holding) => holding.symbol)
    .map((holding) => ({ symbol: holding.symbol, weight: holding.weight }));
  let volatility = null;
  if (volatilityInput.length >= 1) {
    try {
      volatility = await computePortfolioVolatility({
        holdings: volatilityInput,
        periodLength: 252,
        annualizationDays: 252,
        baseCurrency,
        minAssets: 1,
      });
      symbolVolatilityMap = buildSymbolVolatilityMap(volatility?.assetsBySymbol);
    } catch (error) {
      logger.warn('saved-portfolio analysis volatility skipped: %s', error?.message || String(error));
    }
  }

  const sectorBySymbol = new Map();
  const liquidityBySymbol = new Map();
  const regionTotals = new Map();
  const sectorTotals = new Map();
  const liquidityTotals = new Map();
  const geographySymbols = new Set();
  const sectorLookthroughCache = new Map();
  const geoLookthroughCache = new Map();

  await Promise.all(
    normalizedHoldings.map(async (holding) => {
      if (!holding.symbol) return;

      try {
        const sectorData = await getSectorWeightsLookthrough(holding.symbol, sectorLookthroughCache);
        const sectorRows = (sectorData?.rows || []).filter((row) => row?.sector && Number(row.weightPct) > 0);
        if (sectorRows.length) sectorBySymbol.set(holding.symbol, sectorRows);

        (sectorData?.rows || []).forEach((row) => {
          const contribPct = holding.weight * Number(row?.weightPct || 0);
          if (row?.sector && Number.isFinite(contribPct) && contribPct > 0) {
            sectorTotals.set(row.sector, (sectorTotals.get(row.sector) || 0) + contribPct);
          }
        });
      } catch (error) {
        logger.warn('saved-portfolio analysis sector skipped for %s: %s', holding.symbol, error?.message || String(error));
      }

      try {
        const geoData = await getRegionWeightsLookthrough(holding.symbol, geoLookthroughCache);
        let hasGeographyRows = false;
        (geoData?.rows || []).forEach((row) => {
          const contribPct = holding.weight * Number(row?.weightPct || 0);
          if (!Number.isFinite(contribPct) || contribPct <= 0 || !row?.region) return;
          hasGeographyRows = true;
          regionTotals.set(row.region, (regionTotals.get(row.region) || 0) + contribPct);
        });
        if (hasGeographyRows) geographySymbols.add(holding.symbol);
      } catch (error) {
        logger.warn(
          'saved-portfolio analysis geography skipped for %s: %s',
          holding.symbol,
          error?.message || String(error)
        );
      }

      try {
        const liquidity = await fetchLiquiditySnapshot(holding.symbol);
        if (liquidity?.bucket) {
          liquidityBySymbol.set(holding.symbol, liquidity);
          liquidityTotals.set(liquidity.bucket, (liquidityTotals.get(liquidity.bucket) || 0) + holding.weight * 100);
        }
      } catch (error) {
        logger.warn(
          'saved-portfolio analysis liquidity skipped for %s: %s',
          holding.symbol,
          error?.message || String(error)
        );
      }
    })
  );

  const legacyAssets = normalizedHoldings.map((holding) => {
    const volatilityPct = holding.symbol ? symbolVolatilityMap.get(holding.symbol) ?? null : null;
    const liquidity = holding.symbol ? liquidityBySymbol.get(holding.symbol) || null : null;
    const enriched = enrichedHoldings.find((row) => row.isin === holding.isin) || null;
    const assetClass = enriched?.assetClass || null;

    return {
      isin: holding.isin,
      nome: holding.name || holding.isin,
      importo: holding.amount,
      tipologia: mapProviderAssetToLegacyType(enriched || { assetClass }),
      sector_exposure: holding.symbol ? sectorBySymbol.get(holding.symbol) || [] : [],
      sector_exposure_source: 'provider_lookthrough_weights_within_instrument',
      quote_currency: holding.priceCcy || baseCurrency,
      distribuzione: inferLegacyDistributionLabel(holding.name),
      hedge: enriched?.hedged === true && enriched?.hedgeTo ? `Hedged to ${enriched.hedgeTo}` : 'N/A',
      risk: volatilityToLegacyRisk(volatilityPct),
      volatility: volatilityPct,
      aum: null,
      liquidity: mapLiquidityBucketToLegacy(liquidity?.bucket),
      detail: null,
    };
  });

  const riskAllocationTotals = new Map();
  legacyAssets.forEach((asset) => {
    const bucket = asset.risk || 'N/A';
    if (bucket === 'N/A') return;
    riskAllocationTotals.set(bucket, (riskAllocationTotals.get(bucket) || 0) + Number(asset.importo || 0));
  });
  const totalRiskAmount = Array.from(riskAllocationTotals.values()).reduce((sum, value) => sum + value, 0);
  const riskAllocation = {};
  Array.from(riskAllocationTotals.entries()).forEach(([bucket, amount]) => {
    if (!(totalRiskAmount > 0)) return;
    const key = bucket === 'Alto' ? 'High Risk' : bucket === 'Medio' ? 'Medium Risk' : 'Low Risk';
    riskAllocation[key] = Number(((amount / totalRiskAmount) * 100).toFixed(4));
  });

  const currentAllocation =
    doc?.result?.asset_allocation && typeof doc.result.asset_allocation === 'object'
      ? doc.result.asset_allocation
      : diagnostics?.metrics?.assetAllocation || {};
  const cryptoPct = enrichedHoldings.reduce(
    (sum, holding) => (holding.categoryId === 'ALT_CRYPTO_ETP_SAT' ? sum + Number(holding.weight || 0) * 100 : sum),
    0
  );

  const highVolatilityAssets = {};
  normalizedHoldings.forEach((holding) => {
    const volPct = holding.symbol ? symbolVolatilityMap.get(holding.symbol) ?? null : null;
    if (typeof volPct === 'number' && Number.isFinite(volPct) && volPct > 20) {
      highVolatilityAssets[holding.isin] = volPct;
    }
  });

  const holdingsWithSymbol = normalizedHoldings.filter((holding) => holding.symbol).length;
  const holdingsWithTaxonomyCategory = enrichedHoldings.filter((holding) => holding.categoryId).length;
  const holdingsWithInvestmentFactors = enrichedHoldings.filter(
    (holding) => holding.investmentFactors && Object.keys(holding.investmentFactors).length > 0
  ).length;
  const holdingsWithMacroExposure = enrichedHoldings.filter(
    (holding) => holding.macroExposure && Object.keys(holding.macroExposure).length > 0
  ).length;
  const diagnosisEvidence = buildPortfolioDiagnosisEvidence({
    holdings: enrichedHoldings,
    volatilitySymbols: new Set(symbolVolatilityMap.keys()),
    sectorSymbols: new Set(sectorBySymbol.keys()),
    geographySymbols,
    liquiditySymbols: new Set(liquidityBySymbol.keys()),
  });
  const dataQuality = {
    total_holdings: normalizedHoldings.length,
    holdings_with_symbol: holdingsWithSymbol,
    holdings_with_taxonomy_category: holdingsWithTaxonomyCategory,
    holdings_with_real_volatility: symbolVolatilityMap.size,
    holdings_with_sector_lookthrough: sectorBySymbol.size,
    holdings_with_geography_lookthrough: geographySymbols.size,
    holdings_with_liquidity_snapshot: liquidityBySymbol.size,
    holdings_with_investment_factors: holdingsWithInvestmentFactors,
    holdings_with_macro_exposure: holdingsWithMacroExposure,
    explicit_fx_hedge_evidence_coverage_pct: fxRiskEvidence.explicit_hedge_evidence_coverage_pct,
    underlying_currency_lookthrough_coverage_pct: fxRiskEvidence.underlying_currency_lookthrough_coverage_pct,
    coverage_by_weight: {
      volatility_pct: diagnosisEvidence.volatility_coverage_weight_pct,
      sector_lookthrough_pct: diagnosisEvidence.sector_lookthrough_coverage_weight_pct,
      geography_lookthrough_pct: diagnosisEvidence.geography_lookthrough_coverage_weight_pct,
      liquidity_pct: diagnosisEvidence.liquidity_coverage_weight_pct,
      standard_asset_classification_pct: diagnosisEvidence.classified_standard_asset_classes_weight_pct,
    },
    notes: [
      'Volatility figures come from historical close-to-close returns when a tradable symbol is available.',
      'Quote currency is descriptive metadata and is not treated as the economic currency exposure of an unhedged instrument.',
      'No duration, yield, credit-spread, coupon, maturity or issuer-fundamental fields were injected unless explicitly present.',
      'Null, N/A or empty sections indicate unavailable data and must not be backfilled with assumptions.',
    ],
  };

  const investmentAllocation = {
    asset_class: {
      Equities: Number(Number(currentAllocation?.equities || 0).toFixed(4)),
      Bonds: Number(Number(currentAllocation?.bonds || 0).toFixed(4)),
      Commodities: Number(Math.max(0, Number(currentAllocation?.commodities || 0) - cryptoPct).toFixed(4)),
      Crypto: Number(cryptoPct.toFixed(4)),
      Cash: Number(Number(currentAllocation?.cash || 0).toFixed(4)),
      'Structured products': Number(Number(currentAllocation?.structured_products || 0).toFixed(4)),
    },
    geography: rowsToWeightMap(
      Array.from(regionTotals.entries())
        .map(([region, weight]) => ({ region, weight: Number(weight.toFixed(4)) }))
        .sort((a, b) => b.weight - a.weight),
      'region'
    ),
    sectors: rowsToWeightMap(
      Array.from(sectorTotals.entries())
        .map(([sector, weight]) => ({ sector, weight: Number(weight.toFixed(4)) }))
        .sort((a, b) => b.weight - a.weight),
      'sector'
    ),
    currency_exposure: rowsToWeightMap(diagnostics?.metrics?.currencyExposure, 'key'),
    quote_currency_distribution: fxRiskEvidence.quote_currency_distribution,
    fx_risk_evidence: fxRiskEvidence,
    diagnosis_evidence: diagnosisEvidence,
    risk_allocation: riskAllocation,
    macro_exposure: rowsToWeightMap(diagnostics?.metrics?.macroExposure, 'label'),
    liquidity_analysis: rowsToWeightMap(
      Array.from(liquidityTotals.entries())
        .map(([bucket, weight]) => ({ bucket, weight: Number(weight.toFixed(4)) }))
        .sort((a, b) => b.weight - a.weight),
      'bucket'
    ),
    investment_factors: rowsToWeightMap(diagnostics?.metrics?.investmentFactors, 'label'),
    high_volatility_assets: {
      threshold: 20,
      assets: highVolatilityAssets,
    },
    portfolio_volatility: {
      weighted_volatility: formatPctOrNull(volatility?.weightedMeanVolAnnualized * 100),
      diagonal_portfolio_volatility: formatPctOrNull(volatility?.portfolioVolAnnualizedDiag * 100),
      coverage: {
        total_holdings: normalizedHoldings.length,
        holdings_with_real_volatility: symbolVolatilityMap.size,
      },
    },
    data_quality: dataQuality,
    portfolio_description:
      (typeof doc?.result?.summary_en === 'string' && doc.result.summary_en.trim()) || diagnostics?.summary || '',
  };

  const investorProfileEvidence = {
    available: Boolean(investorDefaults?.result?.profile?.code || investorDefaults?.result?.profile?.label),
    label: investorDefaults?.result?.profile?.label || titleCaseWord(investorDefaults?.result?.profile?.code) || null,
    source: investorDefaults?.result?.profile ? 'saved_investor_profile' : 'unavailable',
  };
  const legacyPortfolio = {
    client: emailNorm,
    client_risk_profile: investorProfileEvidence.available ? investorProfileEvidence.label || 'N/A' : 'N/A',
    description: investmentAllocation.portfolio_description,
    currencyPreference: baseCurrency,
    analysis_data_quality: dataQuality,
    assets: legacyAssets,
  };

  return {
    baseCurrency,
    totalAmount,
    sourceRisk,
    normalizedHoldings,
    enrichedHoldings,
    diagnostics,
    volatility,
    dataQuality,
    diagnosisEvidence,
    investorProfileEvidence,
    legacyPortfolio,
    investmentAllocation,
    contentLocale: contentLocale === 'en' ? 'en' : 'it',
    macroText: typeof macroText === 'string' && macroText.trim() ? macroText.trim() : null,
  };
}

module.exports = {
  DEFAULT_UNIVERSE_SET_ID,
  DEFAULT_UNIVERSE_TAXONOMY_ID,
  DEFAULT_PORTFOLIO_AI_TIMEOUT_MS,
  REBALANCE_AI_TIMEOUT_MS,
  CREATE_PORTFOLIO_AI_TIMEOUT_MS,
  GUIDED_ADAPT_AI_TIMEOUT_MS,
  resolveClassicUniverseMembershipFilter,
  handleApiError,
  readPositiveMsEnv,
  isAiProviderError,
  isAiProviderTimeoutError,
  toInvestorDefaultsForLLM,
  normalizeEmail,
  getPortfolioSelectionFromRequest,
  daysSinceDate,
  hoursSinceDate,
  loadInvestorDefaults,
  loadUserContentLocale,
  normalizeRiskProfileValue,
  readSavedHoldingWeight,
  buildSymbolVolatilityMap,
  isFxRelatedWeakness,
  inferImportedRiskFromAllocation,
  buildSavedPortfolioAnalysisContext,
};
