/* eslint-disable no-await-in-loop, no-nested-ternary, no-restricted-syntax */
const { getFxRate: defaultGetFxRate } = require('../utils/walletPerformance');
const { normalizePortfolioIsin: normalizeImportedIsin } = require('../utils/portfolioIsin');
const { normalizeWeights01 } = require('./portfolioAnalytics.service');
const {
  inferImportedFallbackClassification,
  mapCategoryAssetClassToAllocationKey,
  normalizeImportedName,
} = require('./portfolioImport.service');
const {
  normalizeAdjustmentConstraintAmounts,
  normalizeAdjustmentRequest,
} = require('./portfolioRebalanceAdjustment.service');
const {
  assertValidGeneratedPortfolioProposal,
  buildPortfolioProposalValidationErrorPayload,
} = require('./portfolioProposalValidation.service');
const { findUniverseTaxonomy } = require('./universeTaxonomy.service');
const { addDeterministicPortfolioWarnings } = require('./portfolioDeterministicWarnings.service');

function toIntegerPercents(values) {
  const sanitized = (Array.isArray(values) ? values : []).map((value) => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  });
  const total = sanitized.reduce((acc, n) => acc + n, 0);
  if (!(total > 0)) return sanitized.map(() => 0);

  const scaled = sanitized.map((n) => (n / total) * 100);
  const base = scaled.map((n) => Math.floor(n));
  let remainder = 100 - base.reduce((acc, n) => acc + n, 0);

  const ranked = scaled.map((n, i) => ({ i, frac: n - Math.floor(n) })).sort((a, b) => b.frac - a.frac);

  for (let k = 0; k < ranked.length && remainder > 0; k += 1) {
    base[ranked[k].i] += 1;
    remainder -= 1;
  }

  return base;
}

function getDirectAdaptationRequestIssue(adjustmentRequest) {
  const request =
    adjustmentRequest && typeof adjustmentRequest === 'object' ? adjustmentRequest : normalizeAdjustmentRequest(null);
  const objectives = Array.isArray(request.objectives) ? request.objectives : [];
  const preferenceTags = Array.isArray(request.preferenceTags) ? request.preferenceTags : [];
  const note = typeof request.note === 'string' ? request.note.trim() : '';
  const constraints = Array.isArray(request.isinConstraints) ? request.isinConstraints : [];
  const invalidConstraints = Array.isArray(request.invalidIsinConstraints) ? request.invalidIsinConstraints : [];

  if (objectives.length || preferenceTags.length || note) {
    return {
      status: 400,
      payload: {
        error: 'DIRECT_ADAPTATION_REQUIRES_INSTRUMENT_CHANGES_ONLY',
        message: 'Direct adaptation only supports instrument additions, removals and budget changes.',
      },
    };
  }

  if (invalidConstraints.length) {
    return {
      status: 400,
      payload: {
        error: 'DIRECT_ADAPTATION_INVALID_ISIN',
        message: 'One or more ISIN constraints are invalid.',
        invalidIsinConstraints: invalidConstraints,
      },
    };
  }

  if (!constraints.length) {
    return {
      status: 400,
      payload: {
        error: 'DIRECT_ADAPTATION_EMPTY',
        message: 'Provide at least one instrument change.',
      },
    };
  }

  return null;
}

function assetClassToAllocationBucket(assetClass, categoryId) {
  const category = typeof categoryId === 'string' ? categoryId.trim().toUpperCase() : '';
  if (category === 'ALT_CRYPTO_ETP_SAT') return 'commodities';
  const normalized = typeof assetClass === 'string' ? assetClass.trim().toLowerCase() : '';
  if (normalized === 'equity' || normalized === 'equities' || normalized === 'stock' || normalized === 'stocks') {
    return 'equities';
  }
  if (normalized === 'bond' || normalized === 'bonds' || normalized === 'fixed_income') return 'bonds';
  if (normalized === 'commodity' || normalized === 'commodities' || normalized === 'gold') return 'commodities';
  if (normalized === 'cash' || normalized === 'money_market') return 'cash';
  return null;
}

function allocationBucketToValidationKind(bucket) {
  if (bucket === 'equities') return 'ETF_EQ';
  if (bucket === 'bonds') return 'ETF_BD';
  if (bucket === 'commodities') return 'ETF_CM';
  if (bucket === 'cash') return 'ETF_MM';
  return null;
}

function categoryIdToAllocationBucket(categoryId) {
  const normalized = typeof categoryId === 'string' ? categoryId.trim().toUpperCase() : '';
  if (normalized === 'ALT_CRYPTO_ETP_SAT') return 'commodities';
  if (normalized.startsWith('EQ_')) return 'equities';
  if (normalized.startsWith('BD_')) return 'bonds';
  if (normalized.startsWith('CM_')) return 'commodities';
  if (normalized.startsWith('CASH_')) return 'cash';
  return null;
}

function buildRebalanceApplyValidationUniverse(proposal) {
  return (Array.isArray(proposal?.holdings) ? proposal.holdings : []).map((holding) => {
    const isin = normalizeImportedIsin(holding?.isin);
    const assetBucket =
      assetClassToAllocationBucket(holding?.assetClass || holding?.ac, holding?.categoryId) ||
      categoryIdToAllocationBucket(holding?.categoryId);
    const kind =
      (typeof holding?.k === 'string' && holding.k.trim()) ||
      (typeof holding?.kind === 'string' && holding.kind.trim()) ||
      allocationBucketToValidationKind(assetBucket) ||
      '';

    return {
      i: isin,
      isin,
      k: kind,
      l: normalizeImportedName(holding?.name) || isin,
      ac: assetBucket ? assetBucket.replace(/ies$/, 'y').replace(/s$/, '') : null,
      cat: holding?.categoryId || null,
      mw: holding?.mw,
    };
  });
}

function getDirectAdaptationCurrentRows(doc, totalAmount, { getHoldingTargetBaseAmount } = {}) {
  const holdings = Array.isArray(doc?.result?.holdings) ? doc.result.holdings : [];
  return holdings
    .map((holding) => {
      const isin = normalizeImportedIsin(holding?.isin);
      const amountBase = getHoldingTargetBaseAmount(holding, totalAmount);
      if (!isin || !(amountBase > 0)) return null;
      const name = normalizeImportedName(holding?.name) || normalizeImportedName(holding?.label) || isin;
      const symbol =
        typeof holding?.symbol === 'string' && holding.symbol.trim()
          ? holding.symbol.trim().toUpperCase()
          : typeof holding?.ticker === 'string' && holding.ticker.trim()
          ? holding.ticker.trim().toUpperCase()
          : null;

      return {
        isin,
        name,
        symbol,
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
            : null,
        classificationConfidence:
          typeof holding?.classificationConfidence === 'string' && holding.classificationConfidence.trim()
            ? holding.classificationConfidence.trim()
            : null,
        price:
          typeof holding?.price === 'number' && Number.isFinite(holding.price) && holding.price > 0 ? holding.price : null,
        providerPrice:
          typeof holding?.providerPrice === 'number' && Number.isFinite(holding.providerPrice) && holding.providerPrice > 0
            ? holding.providerPrice
            : null,
        currency:
          typeof holding?.currency === 'string' && holding.currency.trim() ? holding.currency.trim().toUpperCase() : null,
        priceCcy:
          typeof holding?.priceCcy === 'string' && holding.priceCcy.trim() ? holding.priceCcy.trim().toUpperCase() : null,
        providerCurrency:
          typeof holding?.providerCurrency === 'string' && holding.providerCurrency.trim()
            ? holding.providerCurrency.trim().toUpperCase()
            : null,
        marketData: holding?.marketData && typeof holding.marketData === 'object' ? { ...holding.marketData } : null,
        calc: holding?.calc && typeof holding.calc === 'object' ? { ...holding.calc } : null,
        m: holding?.m && typeof holding.m === 'object' ? { ...holding.m } : null,
        qty: typeof holding?.qty === 'number' && Number.isFinite(holding.qty) ? holding.qty : null,
        amountBase,
      };
    })
    .filter(Boolean);
}

/**
 * Applica keep/exclude/add ai rows correnti per la proposta direct.
 */
function buildDirectAdaptationRows({ currentRows, adjustmentRequest }) {
  const rowsByIsin = new Map(
    currentRows.map((row) => [
      row.isin,
      {
        ...row,
      },
    ])
  );
  const issues = [];

  for (const item of adjustmentRequest.isinConstraints || []) {
    const isin = normalizeImportedIsin(item?.isin);
    if (!isin) continue;
    const amountBase = Number(item?.amountBase ?? item?.amount);
    const hasAmountBase = Number.isFinite(amountBase) && amountBase > 0;

    if (item.action === 'exclude') {
      rowsByIsin.delete(isin);
      continue;
    }

    if (item.action === 'keep') {
      const existing = rowsByIsin.get(isin);
      if (!existing) {
        issues.push({
          error: 'DIRECT_ADAPTATION_KEEP_ISIN_NOT_IN_PORTFOLIO',
          isin,
        });
        continue;
      }
      if (hasAmountBase) {
        rowsByIsin.set(isin, {
          ...existing,
          amountBase: Number(amountBase.toFixed(2)),
          name: normalizeImportedName(item?.name) || item?.universeLabel || existing.name || isin,
        });
      }
      continue;
    }

    if (item.action === 'add') {
      if (!hasAmountBase) {
        issues.push({
          error: 'DIRECT_ADAPTATION_ADD_AMOUNT_REQUIRED',
          isin,
        });
        continue;
      }
      const existing = rowsByIsin.get(isin);
      rowsByIsin.set(isin, {
        ...(existing || {}),
        isin,
        name:
          normalizeImportedName(item?.providerName) ||
          normalizeImportedName(item?.name) ||
          normalizeImportedName(item?.universeLabel) ||
          existing?.name ||
          isin,
        symbol:
          (typeof item?.symbol === 'string' && item.symbol.trim() ? item.symbol.trim().toUpperCase() : null) ||
          existing?.symbol ||
          null,
        providerSector:
          (typeof item?.providerSector === 'string' && item.providerSector.trim() ? item.providerSector.trim() : null) ||
          existing?.providerSector ||
          null,
        assetClass:
          (typeof item?.assetClass === 'string' && item.assetClass.trim() ? item.assetClass.trim() : null) ||
          existing?.assetClass ||
          null,
        categoryId:
          (typeof item?.categoryId === 'string' && item.categoryId.trim() ? item.categoryId.trim() : null) ||
          existing?.categoryId ||
          null,
        classificationSource:
          (typeof item?.classificationSource === 'string' && item.classificationSource.trim()
            ? item.classificationSource.trim()
            : null) ||
          existing?.classificationSource ||
          null,
        classificationConfidence:
          (typeof item?.classificationConfidence === 'string' && item.classificationConfidence.trim()
            ? item.classificationConfidence.trim()
            : null) ||
          existing?.classificationConfidence ||
          null,
        amountBase: Number(amountBase.toFixed(2)),
      });
    }
  }

  return {
    rows: Array.from(rowsByIsin.values()).filter((row) => row.amountBase > 0),
    issues,
  };
}

/**
 * Verifica i dati provider per gli ISIN in add direct.
 */
async function verifyDirectAdaptationProviderData(
  db,
  adjustmentRequest,
  { traceId = null, resolvePortfolioAssetMap = null, getDefaultResolvePortfolioAssetMap = null } = {}
) {
  const request =
    adjustmentRequest && typeof adjustmentRequest === 'object' ? adjustmentRequest : normalizeAdjustmentRequest(null);
  const constraints = Array.isArray(request.isinConstraints) ? request.isinConstraints : [];
  const additions = constraints.filter((item) => item?.action === 'add');
  if (!additions.length) {
    return { request, issues: [] };
  }

  const resolvePortfolioAssetMapFn = resolvePortfolioAssetMap || getDefaultResolvePortfolioAssetMap();
  const marketDataByIsin = await resolvePortfolioAssetMapFn(additions.map((item) => item.isin).filter(Boolean), {
    db,
    validateHistory: true,
    includeFundDetails: true,
    traceId,
  });
  const issues = [];

  for (const item of additions) {
    const isin = normalizeImportedIsin(item?.isin);
    const marketData = isin ? marketDataByIsin.get(isin) : null;
    const missing = Array.isArray(marketData?.missing) ? [...marketData.missing] : ['symbol', 'profile'];
    if (!marketData?.assetClass && !missing.includes('assetClass')) missing.push('assetClass');

    if (missing.length) {
      issues.push({
        isin,
        symbol: marketData?.symbol || null,
        name: item?.name || item?.universeLabel || null,
        missing,
      });
      continue;
    }
  }

  return {
    request: {
      ...request,
      isinConstraints: constraints.map((item) => {
        const isin = normalizeImportedIsin(item?.isin);
        const marketData = isin ? marketDataByIsin.get(isin) : null;
        if (!marketData || marketData.providerStatus !== 'verified' || item?.action !== 'add') return item;
        return {
          ...item,
          symbol: marketData.symbol,
          providerName: marketData.name,
          name: marketData.name,
          providerStatus: 'verified',
          providerPrice: marketData.price,
          providerCurrency: marketData.currency,
          providerExchange: marketData.exchange,
          providerSector: marketData.sector,
          providerSource: marketData.source,
          assetClass: marketData.assetClass,
          categoryId: marketData.categoryId,
          classificationSource: marketData.classificationSource,
          classificationConfidence: marketData.classificationConfidence,
          historicalAvailable: marketData.historicalAvailable,
          historyPoints: marketData.historyPoints,
        };
      }),
    },
    issues,
  };
}

/**
 * Costruisce una proposta deterministica da rows direct.
 */
function buildDirectAdaptationProposal({ rows, contentLocale, assetAllocation = null }) {
  const totalAmount = rows.reduce((sum, row) => sum + Number(row.amountBase || 0), 0);
  if (!(totalAmount > 0)) return null;

  const holdings = normalizeWeights01(
    rows.map((row) => ({
      isin: row.isin,
      name: row.name || row.isin,
      ...(row.symbol ? { symbol: row.symbol } : {}),
      ...(row.exchange ? { exchange: row.exchange } : {}),
      ...(row.assetClass ? { assetClass: row.assetClass } : {}),
      ...(row.categoryId ? { categoryId: row.categoryId } : {}),
      ...(row.classificationSource ? { classificationSource: row.classificationSource } : {}),
      ...(row.classificationConfidence ? { classificationConfidence: row.classificationConfidence } : {}),
      ...(typeof row.price === 'number' && row.price > 0 ? { price: row.price } : {}),
      ...(typeof row.providerPrice === 'number' && row.providerPrice > 0 ? { providerPrice: row.providerPrice } : {}),
      ...(row.currency ? { currency: row.currency } : {}),
      ...(row.priceCcy ? { priceCcy: row.priceCcy } : {}),
      ...(row.providerCurrency ? { providerCurrency: row.providerCurrency } : {}),
      ...(row.marketData && typeof row.marketData === 'object' ? { marketData: row.marketData } : {}),
      ...(row.calc && typeof row.calc === 'object' ? { calc: row.calc } : {}),
      ...(row.m && typeof row.m === 'object' ? { m: row.m } : {}),
      ...(typeof row.qty === 'number' && Number.isFinite(row.qty) ? { qty: row.qty } : {}),
      amountBase: Number(row.amountBase.toFixed(2)),
    })),
    (row) => row.amountBase
  ).map(({ item, weight }) => ({
    isin: item.isin,
    name: item.name,
    ...(item.symbol ? { symbol: item.symbol } : {}),
    ...(item.exchange ? { exchange: item.exchange } : {}),
    ...(item.assetClass ? { assetClass: item.assetClass } : {}),
    ...(item.categoryId ? { categoryId: item.categoryId } : {}),
    ...(item.classificationSource ? { classificationSource: item.classificationSource } : {}),
    ...(item.classificationConfidence ? { classificationConfidence: item.classificationConfidence } : {}),
    ...(typeof item.price === 'number' && item.price > 0 ? { price: item.price } : {}),
    ...(typeof item.providerPrice === 'number' && item.providerPrice > 0 ? { providerPrice: item.providerPrice } : {}),
    ...(item.currency ? { currency: item.currency } : {}),
    ...(item.priceCcy ? { priceCcy: item.priceCcy } : {}),
    ...(item.providerCurrency ? { providerCurrency: item.providerCurrency } : {}),
    ...(item.marketData && typeof item.marketData === 'object' ? { marketData: item.marketData } : {}),
    ...(item.calc && typeof item.calc === 'object' ? { calc: item.calc } : {}),
    ...(item.m && typeof item.m === 'object' ? { m: item.m } : {}),
    ...(typeof item.qty === 'number' && Number.isFinite(item.qty) ? { qty: item.qty } : {}),
    amountBase: item.amountBase,
    weight: Number((weight * 100).toFixed(8)),
  }));

  const allocationFromHoldings = { equities: 0, bonds: 0, commodities: 0, cash: 0 };
  const hasCompleteAllocationClassification = holdings.every((holding) => {
    const bucket =
      assetClassToAllocationBucket(holding?.assetClass, holding?.categoryId) ||
      categoryIdToAllocationBucket(holding?.categoryId);
    if (!bucket || allocationFromHoldings[bucket] == null) return false;
    allocationFromHoldings[bucket] += Number(holding.weight || 0);
    return true;
  });

  const it = contentLocale !== 'en';
  return {
    summary_en: it
      ? 'La composizione mostrata riflette le modifiche dirette applicate a strumenti e importi.'
      : 'The displayed composition reflects the direct changes applied to instruments and amounts.',
    strategy_en: it
      ? 'Hai modificato direttamente strumenti o importi. La composizione mostrata riflette le modifiche applicate; la motivazione strategica verrà rielaborata con la prossima proposta guidata da Unmatt.'
      : 'You directly changed instruments or amounts. The displayed composition reflects the applied changes; the strategic rationale will be updated with the next Unmatt-guided proposal.',
    manual_changes_pending_review: true,
    asset_allocation: hasCompleteAllocationClassification
      ? allocationFromHoldings
      : assetAllocation && typeof assetAllocation === 'object'
      ? assetAllocation
      : { equities: 0, bonds: 0, commodities: 0, cash: 0 },
    holdings,
    strengths: [],
    future_watchouts: [],
    warnings: [],
    error: null,
  };
}

/**
 * Calcola asset allocation per proposta direct usando provider/taxonomy.
 */
async function buildDirectAdaptationAssetAllocation({
  db,
  rows,
  resolvePortfolioAssetMap = null,
  resolveClassicUniverseMembershipFilter = null,
  getDefaultResolvePortfolioAssetMap = null,
  universeSetId,
  universeTaxonomyId,
} = {}) {
  const directRows = Array.isArray(rows) ? rows : [];
  const totalAmount = directRows.reduce((sum, row) => sum + Number(row?.amountBase || 0), 0);
  const totals = { equities: 0, bonds: 0, commodities: 0, cash: 0 };

  if (!(totalAmount > 0) || !directRows.length) return totals;

  const isins = directRows.map((row) => normalizeImportedIsin(row?.isin)).filter(Boolean);
  const resolvePortfolioAssetMapFn = resolvePortfolioAssetMap || getDefaultResolvePortfolioAssetMap();
  const assetDataByIsin = await resolvePortfolioAssetMapFn(isins, {
    db,
    validateHistory: false,
    includeFundDetails: true,
    logExternal: false,
  });
  const taxonomyDoc = (await findUniverseTaxonomy(db, universeTaxonomyId, { projection: { categories: 1 } })) || {};
  const categoryRows = Array.isArray(taxonomyDoc?.categories) ? taxonomyDoc.categories : [];
  const categoryById = new Map(categoryRows.map((row) => [typeof row?.id === 'string' ? row.id.trim() : '', row]));
  const membershipFilter =
    typeof resolveClassicUniverseMembershipFilter === 'function' ? await resolveClassicUniverseMembershipFilter(db) : {};
  const memberships = isins.length
    ? await db
        .collection('universe_memberships')
        .find(
          {
            isin: { $in: isins },
            setId: universeSetId,
            taxonomyId: universeTaxonomyId,
            ...membershipFilter,
          },
          { projection: { isin: 1, categoryId: 1 } }
        )
        .toArray()
    : [];
  const membershipByIsin = new Map(
    memberships.map((row) => [typeof row?.isin === 'string' ? row.isin.trim().toUpperCase() : '', row])
  );

  directRows.forEach((row) => {
    const isin = normalizeImportedIsin(row?.isin);
    const amountBase = Number(row?.amountBase || 0);
    if (!isin || !(amountBase > 0)) return;

    const membership = membershipByIsin.get(isin) || null;
    const assetData = assetDataByIsin.get(isin) || null;
    const categoryId =
      (typeof row?.categoryId === 'string' && row.categoryId.trim()) ||
      (typeof membership?.categoryId === 'string' && membership.categoryId.trim()) ||
      (typeof assetData?.categoryId === 'string' && assetData.categoryId.trim()) ||
      null;
    const category = categoryId ? categoryById.get(categoryId) || null : null;
    const fallbackClassification = inferImportedFallbackClassification({
      symbol: row?.symbol,
      profile: {
        name: row?.providerName || row?.name || assetData?.name,
        sector: row?.providerSector || assetData?.sector || null,
      },
      holdingName: row?.name || row?.providerName || isin,
    });
    const assetClass =
      (typeof row?.assetClass === 'string' && row.assetClass.trim()) ||
      (typeof category?.assetClass === 'string' && category.assetClass.trim()) ||
      assetData?.assetClass ||
      fallbackClassification?.assetClass ||
      null;
    const bucket = mapCategoryAssetClassToAllocationKey(assetClass, categoryId);

    if (!bucket) return;
    totals[bucket] += (amountBase / totalAmount) * 100;
  });

  const [equities, bonds, commodities, cash] = toIntegerPercents([
    totals.equities,
    totals.bonds,
    totals.commodities,
    totals.cash,
  ]);

  return { equities, bonds, commodities, cash };
}

/**
 * Costruisce una proposta direct-suggest deterministica per rebalance/adaptation.
 * Usato da POST /api/v1/portfolio/rebalance/direct-suggest.
 * Non chiama AI e non applica proposalPolicy.
 */
async function buildDirectRebalanceSuggestion(
  {
    db,
    doc,
    adjustmentRequestInput,
    contentLocale,
    baseCurrency,
    portfolioInput = null,
    traceId,
    resolvePortfolioAssetMap = null,
    resolveIsinMarketDataMap = null,
    resolveClassicUniverseMembershipFilter = null,
    getFxRate = defaultGetFxRate,
    universeSetId,
    universeTaxonomyId,
    createRebalanceApplyTokenPayload,
    enrichProposalHoldings,
    getWholeShareAmountIssueHoldings,
    getIncompleteEnrichedHoldings,
    buildWholeShareAmountIssuePayload,
  } = {},
  {
    getAdjustmentConstraintBudgetIssues,
    getDefaultResolvePortfolioAssetMap,
    getHoldingTargetBaseAmount,
    getPortfolioTotalAmountFromDoc,
    getUnchangedExecutionSummary,
    isExecutablePortfolioUnchanged,
    roundMoney,
    unchangedExecutionReason,
  } = {}
) {
  const rawAdjustmentRequest = normalizeAdjustmentRequest(adjustmentRequestInput);
  const directIssue = getDirectAdaptationRequestIssue(rawAdjustmentRequest);
  if (directIssue) {
    return {
      status: directIssue.status,
      body: {
        traceId,
        ...directIssue.payload,
      },
    };
  }

  const currentTotalAmount = getPortfolioTotalAmountFromDoc(doc);
  const currentRows = getDirectAdaptationCurrentRows(doc, currentTotalAmount, {
    getHoldingTargetBaseAmount,
  });
  if (!currentRows.length) {
    return {
      status: 400,
      body: { error: 'No valid holdings found for adaptation.', traceId },
    };
  }

  const normalizedAdjustmentRequest = await normalizeAdjustmentConstraintAmounts({
    adjustmentRequest: rawAdjustmentRequest,
    baseCurrency,
    getFxRate,
  });
  const providerVerification = await verifyDirectAdaptationProviderData(db, normalizedAdjustmentRequest, {
    traceId,
    resolvePortfolioAssetMap,
    getDefaultResolvePortfolioAssetMap,
  });
  if (providerVerification.issues.length) {
    return {
      status: 422,
      body: {
        traceId,
        error: 'DIRECT_ADAPTATION_PROVIDER_UNAVAILABLE',
        message: 'One or more requested ISINs cannot be added because provider data is incomplete.',
        holdings: providerVerification.issues,
      },
    };
  }
  const verifiedAdjustmentRequest = providerVerification.request;

  const constraintBudgetIssues = await getAdjustmentConstraintBudgetIssues({
    adjustmentRequest: verifiedAdjustmentRequest,
    baseCurrency,
    resolveIsinMarketDataMap,
    getFxRate,
  });
  if (constraintBudgetIssues.length) {
    return {
      status: 422,
      body: buildWholeShareAmountIssuePayload(constraintBudgetIssues, {
        baseCurrency,
        currentAmount: currentTotalAmount,
      }),
    };
  }

  const directRowsResult = buildDirectAdaptationRows({
    currentRows,
    adjustmentRequest: verifiedAdjustmentRequest,
  });
  if (directRowsResult.issues.length) {
    return {
      status: 422,
      body: {
        traceId,
        error: 'DIRECT_ADAPTATION_INVALID_CHANGES',
        message: 'One or more requested instrument changes cannot be applied directly.',
        issues: directRowsResult.issues,
      },
    };
  }

  const directRows = directRowsResult.rows;
  const nextTotalAmount = roundMoney(directRows.reduce((sum, row) => sum + Number(row.amountBase || 0), 0));
  if (!directRows.length || !(nextTotalAmount > 0)) {
    return {
      status: 422,
      body: {
        traceId,
        error: 'DIRECT_ADAPTATION_EMPTY_PORTFOLIO',
        message: 'The requested changes would leave the portfolio empty.',
      },
    };
  }

  const assetAllocation = await buildDirectAdaptationAssetAllocation({
    db,
    rows: directRows,
    resolvePortfolioAssetMap,
    resolveClassicUniverseMembershipFilter,
    getDefaultResolvePortfolioAssetMap,
    universeSetId,
    universeTaxonomyId,
  });
  let proposal = buildDirectAdaptationProposal({
    rows: directRows,
    contentLocale,
    assetAllocation,
  });
  if (!proposal) {
    return {
      status: 422,
      body: {
        traceId,
        error: 'DIRECT_ADAPTATION_EMPTY_PORTFOLIO',
        message: 'The requested changes would leave the portfolio empty.',
      },
    };
  }

  proposal = addDeterministicPortfolioWarnings(proposal, {
    portfolioInput:
      portfolioInput && typeof portfolioInput === 'object'
        ? portfolioInput
        : doc?.portfolioInput && typeof doc.portfolioInput === 'object'
        ? doc.portfolioInput
        : {},
    contentLocale,
  });

  const enrichedProposal = await enrichProposalHoldings(proposal, {
    baseCurrency,
    budgetBase: nextTotalAmount,
    useHoldingTargetBase: true,
    useFallbackSymbol: true,
    db,
    traceId,
  });
  const wholeShareAmountIssues = getWholeShareAmountIssueHoldings(enrichedProposal.holdings, {
    baseCurrency,
    currentAmount: nextTotalAmount,
  });
  if (wholeShareAmountIssues.length) {
    return {
      status: 422,
      body: buildWholeShareAmountIssuePayload(wholeShareAmountIssues, {
        baseCurrency,
        currentAmount: nextTotalAmount,
      }),
    };
  }

  const incompleteHoldings = getIncompleteEnrichedHoldings(enrichedProposal.holdings);
  if (incompleteHoldings.length) {
    return {
      status: 422,
      body: {
        traceId,
        error: 'PORTFOLIO_ENRICHMENT_INCOMPLETE',
        message: 'Portfolio was not saved because one or more selected instruments could not be fully priced and converted.',
        holdings: incompleteHoldings,
      },
    };
  }

  const directPortfolioInput = {
    ...(portfolioInput && typeof portfolioInput === 'object'
      ? portfolioInput
      : doc?.portfolioInput && typeof doc.portfolioInput === 'object'
      ? doc.portfolioInput
      : {}),
    amount: nextTotalAmount,
    baseCurrency,
  };
  const directValidationUniverse = buildRebalanceApplyValidationUniverse(enrichedProposal);
  try {
    assertValidGeneratedPortfolioProposal(enrichedProposal, {
      executableUniverse: directValidationUniverse,
      portfolioInput: directPortfolioInput,
      allowEnrichedHoldings: true,
      enforceHoldingCount: false,
      technicalOnly: true,
    });
  } catch (error) {
    if (error?.validationIssue) {
      return {
        status: 422,
        body: {
          traceId,
          ...buildPortfolioProposalValidationErrorPayload(error.validationIssue),
        },
      };
    }
    throw error;
  }

  const unchangedExecution = isExecutablePortfolioUnchanged({
    currentHoldings: currentRows,
    proposedHoldings: enrichedProposal.holdings,
    currentTotalAmount,
    proposedTotalAmount: nextTotalAmount,
  });

  const currentPortfolio = {
    baseCurrency,
    totalAmount: currentTotalAmount,
    holdings: currentRows.map((holding) => ({
      isin: holding.isin,
      symbol: holding.symbol || null,
      name: holding.name,
      weight: Number(((holding.amountBase / currentTotalAmount) * 100).toFixed(6)),
      amountBase: Number(holding.amountBase.toFixed(2)),
    })),
  };
  const proposedPortfolio = {
    baseCurrency,
    totalAmount: nextTotalAmount,
    holdings: enrichedProposal.holdings.map((holding) => ({
      isin: holding.isin,
      symbol: holding.symbol || null,
      name: holding.name,
      weight: Number(holding.weight),
      amountBase: Number(
        (Number(holding?.calc?.targetBase) || (Number(holding.weight || 0) / 100) * nextTotalAmount).toFixed(2)
      ),
    })),
  };

  if (unchangedExecution) {
    return {
      status: 200,
      rebalanceDraft: null,
      logContext: {
        currentTotalAmount,
        nextTotalAmount,
        changes: verifiedAdjustmentRequest.isinConstraints.length,
        holdings: enrichedProposal.holdings.length,
        noAction: true,
      },
      body: {
        traceId,
        applyToken: null,
        asOf: new Date().toISOString(),
        mode: 'adapt_direct',
        currentPortfolio,
        proposedPortfolio,
        diagnostics: {
          summary: getUnchangedExecutionSummary(contentLocale),
          weaknesses: [],
          mode: 'no_action',
          locale: contentLocale === 'en' ? 'en' : 'it',
          noAction: true,
          reason: unchangedExecutionReason,
        },
        adjustmentRequest: verifiedAdjustmentRequest,
        proposal: null,
        aiSnapshot: null,
      },
    };
  }

  const { applyToken, applyTokenHash, applyTokenExpiresAt } = createRebalanceApplyTokenPayload();
  const rebalanceDraft = {
    tokenHash: applyTokenHash,
    createdAt: new Date(),
    expiresAt: applyTokenExpiresAt,
    mode: 'adaptation',
    source: 'adaptation_direct',
    adjustmentRequest: verifiedAdjustmentRequest,
    portfolioInputOverride: {
      amount: nextTotalAmount,
      baseCurrency,
    },
    traceId,
    proposal: enrichedProposal,
  };

  return {
    status: 200,
    rebalanceDraft,
    logContext: {
      currentTotalAmount,
      nextTotalAmount,
      changes: verifiedAdjustmentRequest.isinConstraints.length,
      holdings: enrichedProposal.holdings.length,
    },
    body: {
      traceId,
      applyToken,
      asOf: new Date().toISOString(),
      mode: 'adapt_direct',
      currentPortfolio,
      proposedPortfolio,
      diagnostics: {
        summary:
          contentLocale === 'en'
            ? 'Direct instrument edits were checked against available market data.'
            : 'Le modifiche puntuali agli strumenti sono state verificate sui dati di mercato disponibili.',
        weaknesses: [],
        mode: 'adaptation',
        locale: contentLocale === 'en' ? 'en' : 'it',
        noAction: false,
      },
      adjustmentRequest: verifiedAdjustmentRequest,
      proposal: enrichedProposal,
      aiSnapshot: null,
    },
  };
}

module.exports = {
  buildDirectAdaptationAssetAllocation,
  buildDirectAdaptationProposal,
  buildDirectAdaptationRows,
  buildDirectRebalanceSuggestion,
  buildRebalanceApplyValidationUniverse,
  getDirectAdaptationCurrentRows,
  getDirectAdaptationRequestIssue,
  verifyDirectAdaptationProviderData,
};
