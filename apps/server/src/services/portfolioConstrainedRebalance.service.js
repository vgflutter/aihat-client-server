const { sanitizeErrorMessage } = require('../utils/portfolioAiLogger');
const {
  completePortfolioAudit,
  createPortfolioAuditContext,
  initializePortfolioAudit,
  writePersistedPortfolioAudit,
  writePortfolioAuditJson,
} = require('../utils/portfolioAuditExport');
const { normalizePortfolioIsin: normalizeImportedIsin } = require('../utils/portfolioIsin');
const { readPortfolioHoldingAmountBase: readSavedPortfolioAmount } = require('../utils/portfolioHoldingAmount');
const { getPromptUniverseCandidates } = require('./candidateUniverse.service');
const { normalizeWeights01 } = require('./portfolioAnalytics.service');
const { isExplicitStructuredInstrument } = require('./portfolioDiagnosisEvidence.service');
const {
  shapePromptUniverseForPortfolioConstruction: defaultShapePromptUniverseForPortfolioConstruction,
} = require('./portfolioConstructionUniverseShaper.service');
const { getConstructionLimits } = require('./portfolioConstructionPolicy.service');
const {
  applyPortfolioLiquidityPolicyToInvestorDefaults,
  applyPortfolioLiquidityPolicyToRiskProfile,
} = require('./portfolioLiquidityPolicy.service');
const {
  buildStructuredProductsExecutionGuard,
  getPortfolioTotalAmountFromDoc,
  readSavedPortfolioWeight,
} = require('./portfolioRebalance.service');

function candidateIsin(candidate) {
  return normalizeImportedIsin(candidate?.i || candidate?.isin);
}

function roundMoney(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Number(amount.toFixed(2)) : null;
}

function alternativeHoldingKey(holding) {
  return normalizeImportedIsin(holding?.isin) || null;
}

function getAlternativeCandidateName(candidate, fallback = '') {
  const value = candidate?.l || candidate?.label || candidate?.name || fallback;
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function sanitizeAlternativeHoldingName(value, holding = {}) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) return '';
  const explicitHedgeStatus = holding?.hedgeStatus || holding?.currencyHedge || holding?.hedgedToCurrency;
  if (explicitHedgeStatus) return name;
  return name
    .replace(/\b(?:unhedged|hedged|hdg|hgd)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function getAlternativeAllocationKey(value, kind = '') {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_');
  const normalizedKind = String(kind || '')
    .trim()
    .toUpperCase();
  const kindTokens = new Set(normalizedKind.split(/[^A-Z0-9]+/).filter(Boolean));
  if (normalized.includes('structured') || normalized.includes('certificate')) return 'structured_products';
  if (normalized.includes('real_estate') || normalized.includes('immobiliar') || normalized.includes('reit')) {
    return 'real_estate';
  }
  if (normalized.includes('multi_asset') || normalized.includes('multiasset')) return 'multi_asset';
  if (
    normalized.includes('equit') ||
    normalized === 'stock' ||
    normalizedKind.includes('EQUITY') ||
    kindTokens.has('EQ') ||
    kindTokens.has('STOCK')
  ) {
    return 'equities';
  }
  if (
    normalized.includes('bond') ||
    normalized.includes('fixed_income') ||
    normalizedKind.includes('BOND') ||
    kindTokens.has('BD')
  ) {
    return 'bonds';
  }
  if (normalized.includes('commodit') || normalizedKind === 'ETC' || kindTokens.has('CM') || kindTokens.has('COMMODITY')) {
    return 'commodities';
  }
  if (
    normalized.includes('cash') ||
    normalized.includes('monet') ||
    normalized.includes('money_market') ||
    normalizedKind.includes('CASH')
  ) {
    return 'cash';
  }
  return 'other';
}

function sanitizeConstrainedNarrative(value, contentLocale = 'it') {
  if (typeof value !== 'string') return '';
  const labels =
    contentLocale === 'en'
      ? { ETF_EQ: 'equity ETFs', ETF_BD: 'bond ETFs', ETF_CM: 'commodity instruments' }
      : { ETF_EQ: 'ETF azionari', ETF_BD: 'ETF obbligazionari', ETF_CM: 'strumenti su materie prime' };

  return Object.entries(labels).reduce((text, [code, label]) => text.split(code).join(label), value.trim());
}

function normalizeConstrainedCurrentHoldings(rawHoldings, totalAmount) {
  return normalizeWeights01(
    (Array.isArray(rawHoldings) ? rawHoldings : [])
      .map((holding) => {
        const amountBase = readSavedPortfolioAmount(holding);
        const explicitWeight = readSavedPortfolioWeight(holding?.weight ?? holding?.allocation ?? holding?.weightPct);
        const amountWeight =
          explicitWeight == null && Number.isFinite(amountBase) && Number.isFinite(totalAmount) && totalAmount > 0
            ? (amountBase / totalAmount) * 100
            : null;
        return { holding, weight: explicitWeight ?? amountWeight };
      })
      .filter((row) => alternativeHoldingKey(row.holding) && Number.isFinite(row.weight) && row.weight > 0),
    (row) => row.weight
  ).map((row) => {
    const { holding } = row.item;
    const productType = holding?.productType || holding?.securityType || holding?.sourceProductType || null;
    let assetClass = typeof holding?.assetClass === 'string' ? holding.assetClass : null;
    if (isExplicitStructuredInstrument({ ...holding, productType })) assetClass = 'structured_products';
    let symbol = null;
    if (typeof holding?.symbol === 'string' && holding.symbol.trim()) {
      symbol = holding.symbol.trim().toUpperCase();
    } else if (typeof holding?.ticker === 'string' && holding.ticker.trim()) {
      symbol = holding.ticker.trim().toUpperCase();
    }
    let priceCcy = null;
    if (typeof holding?.m?.ccy === 'string') {
      priceCcy = holding.m.ccy;
    } else if (typeof holding?.calc?.priceCcy === 'string') {
      priceCcy = holding.calc.priceCcy;
    }
    return {
      isin: alternativeHoldingKey(holding),
      symbol,
      name: sanitizeAlternativeHoldingName(
        typeof holding?.name === 'string' && holding.name.trim() ? holding.name.trim() : alternativeHoldingKey(holding),
        holding
      ),
      weight: Number((row.weight * 100).toFixed(6)),
      amountBase: readSavedPortfolioAmount(holding),
      assetClass,
      productType,
      documentSection: holding?.documentSection || null,
      categoryId: typeof holding?.categoryId === 'string' ? holding.categoryId : null,
      classificationSource: typeof holding?.classificationSource === 'string' ? holding.classificationSource : null,
      classificationConfidence:
        typeof holding?.classificationConfidence === 'string' ? holding.classificationConfidence : null,
      priceCcy,
    };
  });
}

function getConstrainedHoldingEligibilityIssue(holding) {
  const amountBase = readSavedPortfolioAmount({ amountBase: holding?.amountBase });
  if (!holding?.isin || amountBase === null) {
    return 'holding_value_unavailable';
  }
  const allocationKey = getAlternativeAllocationKey(
    holding.assetClass,
    holding.productType || holding.documentSection || holding.categoryId
  );
  if (allocationKey === 'other') return 'classification_unavailable';
  const confidence = String(holding.classificationConfidence || '')
    .trim()
    .toLowerCase();
  const source = String(holding.classificationSource || '')
    .trim()
    .toLowerCase();
  if (!['high', 'medium'].includes(confidence) || ['unmapped', 'inferred_fallback'].includes(source)) {
    return 'classification_unverified';
  }
  if (!holding.priceCcy) return 'price_currency_unavailable';
  return null;
}

function calculateConstrainedTurnover(currentHoldings, proposedHoldings, totalAmount) {
  const currentByIsin = new Map(currentHoldings.map((holding) => [holding.isin, Number(holding.weight || 0)]));
  const proposedByIsin = new Map(proposedHoldings.map((holding) => [holding.isin, Number(holding.weight || 0)]));
  const isins = new Set([...currentByIsin.keys(), ...proposedByIsin.keys()]);
  const oneWayPct =
    [...isins].reduce((sum, isin) => sum + Math.abs((proposedByIsin.get(isin) || 0) - (currentByIsin.get(isin) || 0)), 0) /
    2;
  return {
    one_way_pct: Number(oneWayPct.toFixed(6)),
    estimated_amount_base: roundMoney((Number(totalAmount || 0) * oneWayPct) / 100),
    methodology: 'half_sum_absolute_weight_changes',
    costs_taxes_and_market_movement_included: false,
  };
}

function buildConstrainedClientNarrative({ contentLocale, frozenHoldings, modifiableHoldings, proposedRows, turnover }) {
  const proposedIsins = new Set(proposedRows.map((holding) => holding.isin));
  const currentIsins = new Set(modifiableHoldings.map((holding) => holding.isin));
  const retained = modifiableHoldings.filter((holding) => proposedIsins.has(holding.isin)).length;
  const removed = modifiableHoldings.filter((holding) => !proposedIsins.has(holding.isin)).length;
  const introduced = proposedRows.filter((holding) => !currentIsins.has(holding.isin)).length;
  const pct = Number(turnover.one_way_pct.toFixed(2));
  if (contentLocale === 'en') {
    return {
      summary: `Illustrative scenario for the sleeve classified and treated as modifiable in this run. ${frozenHoldings.length} positions remain unchanged because their information is incomplete.`,
      strategy: `The scenario retains ${retained} existing positions, removes ${removed} and introduces ${introduced}. Estimated one-way turnover is ${pct}% of the portfolio, before costs, taxes, spreads and market movements. Overall suitability cannot be measured while frozen exposures remain incomplete.`,
    };
  }
  return {
    summary: `Scenario illustrativo sulla componente classificata e considerata modificabile in questa run. ${frozenHoldings.length} posizioni restano invariate perché le informazioni disponibili sono incomplete.`,
    strategy: `Lo scenario mantiene ${retained} posizioni esistenti, ne elimina ${removed} e ne introduce ${introduced}. Il turnover unidirezionale stimato è pari al ${pct}% del portafoglio, prima di costi, fiscalità, spread e movimenti di mercato. L'adeguatezza complessiva non è misurabile finché le esposizioni congelate restano incomplete.`,
  };
}

function validateConstrainedModelProposal(
  modelProposal,
  {
    allowedIsins,
    frozenIsins,
    allocationKeyByIsin,
    minimumSleeveCashPct = 0,
    categoryByIsin,
    requiredCategoryGroups = [],
  } = {}
) {
  if (!modelProposal || typeof modelProposal !== 'object' || Array.isArray(modelProposal)) {
    throw new Error('Constrained alternative is not a JSON object.');
  }
  for (const key of ['summary_en', 'strategy_en', 'holdings', 'strengths', 'future_watchouts', 'warnings', 'error']) {
    if (!Object.prototype.hasOwnProperty.call(modelProposal, key)) {
      throw new Error(`Constrained alternative is missing ${key}.`);
    }
  }
  if (typeof modelProposal.summary_en !== 'string' || typeof modelProposal.strategy_en !== 'string') {
    throw new Error('Constrained alternative narrative is invalid.');
  }
  if (modelProposal.error !== null) throw new Error('Constrained alternative model returned an error.');
  for (const key of ['strengths', 'future_watchouts', 'warnings']) {
    if (!Array.isArray(modelProposal[key]) || !modelProposal[key].every((item) => typeof item === 'string')) {
      throw new Error(`Constrained alternative ${key} must contain strings.`);
    }
  }
  if (!Array.isArray(modelProposal.holdings) || modelProposal.holdings.length === 0) {
    throw new Error('Constrained alternative must contain modifiable holdings.');
  }

  const seen = new Set();
  let weightSum = 0;
  let cashWeight = 0;
  const selectedCoreCategories = new Map();
  const selectedCategories = new Set();
  modelProposal.holdings.forEach((holding) => {
    const isin = alternativeHoldingKey(holding);
    const weight = Number(holding?.weight);
    if (!isin || !allowedIsins?.has(isin)) throw new Error(`Constrained alternative contains unavailable ISIN ${isin}.`);
    if (frozenIsins?.has(isin)) throw new Error(`Constrained alternative attempted to modify frozen ISIN ${isin}.`);
    if (seen.has(isin)) throw new Error(`Constrained alternative contains duplicate ISIN ${isin}.`);
    if (!Number.isFinite(weight) || weight <= 0) throw new Error(`Constrained alternative has invalid weight for ${isin}.`);
    seen.add(isin);
    weightSum += weight;
    if (allocationKeyByIsin?.get(isin) === 'cash') cashWeight += weight;
    const categoryId = categoryByIsin?.get(isin);
    if (categoryId) selectedCategories.add(categoryId);
    if (
      [
        'EQ_ALL_WORLD_CORE',
        'EQ_DEV_WORLD_CORE',
        'EQ_EM_CORE',
        'EQ_US_BROAD_OPT',
        'EQ_EUROPE_BROAD_OPT',
        'EQ_JAPAN_BROAD_OPT',
        'EQ_PACIFIC_EX_JAPAN_OPT',
      ].includes(categoryId)
    ) {
      selectedCoreCategories.set(categoryId, (selectedCoreCategories.get(categoryId) || 0) + 1);
    }
  });
  if (Math.abs(weightSum - 100) > 0.05) {
    throw new Error(`Constrained alternative sleeve weights must sum to 100, received ${weightSum}.`);
  }
  if (cashWeight + 0.01 < minimumSleeveCashPct) {
    throw new Error(
      `Constrained alternative must allocate at least ${minimumSleeveCashPct.toFixed(
        4
      )}% of the modifiable sleeve to direct cash.`
    );
  }
  if ([...selectedCoreCategories.values()].some((count) => count > 1)) {
    throw new Error('Constrained alternative contains duplicate equity-core building blocks.');
  }
  if (selectedCoreCategories.has('EQ_ALL_WORLD_CORE') && selectedCoreCategories.size > 1) {
    throw new Error('Constrained alternative mixes an all-world core with overlapping developed or emerging cores.');
  }
  const missingRequiredCategories = requiredCategoryGroups.filter((group) => {
    const alternatives = Array.isArray(group) ? group : [group];
    return !alternatives.some((categoryId) => selectedCategories.has(categoryId));
  });
  if (missingRequiredCategories.length) {
    throw new Error(
      `Constrained alternative misses required construction categories: ${missingRequiredCategories
        .map((group) => (Array.isArray(group) ? group.join('|') : group))
        .join(', ')}.`
    );
  }
}

function buildConstrainedAlternativeProposal({
  modelProposal,
  frozenHoldings,
  modifiableHoldings,
  incompleteByIsin,
  candidateUniverse,
  totalAmount,
  riskProfileResult,
  contentLocale = 'it',
  currentHoldings,
  frozenReasonByIsin,
}) {
  const candidateRows = getPromptUniverseCandidates(candidateUniverse);
  const candidateByIsin = new Map(
    candidateRows.map((candidate) => [candidateIsin(candidate), candidate]).filter(([isin]) => isin)
  );
  const currentByIsin = new Map(modifiableHoldings.map((holding) => [holding.isin, holding]));
  const frozenWeightPct = frozenHoldings.reduce((sum, holding) => sum + holding.weight, 0);
  const modifiableWeightPct = Math.max(0, 100 - frozenWeightPct);
  const modelWeightSum = modelProposal.holdings.reduce((sum, holding) => sum + Number(holding.weight || 0), 0);

  const proposedRows = modelProposal.holdings.map((holding) => {
    const isin = alternativeHoldingKey(holding);
    const current = currentByIsin.get(isin) || null;
    const candidate = candidateByIsin.get(isin) || null;
    return {
      isin,
      symbol: current?.symbol || candidate?.s || candidate?.symbol || null,
      name: sanitizeAlternativeHoldingName(
        current?.name || getAlternativeCandidateName(candidate, holding.name || isin),
        current || candidate || holding
      ),
      weight: Number(((Number(holding.weight) / modelWeightSum) * modifiableWeightPct).toFixed(6)),
      amountBase: roundMoney((totalAmount * (Number(holding.weight) / modelWeightSum) * modifiableWeightPct) / 100),
      assetClass: current?.assetClass || candidate?.ac || candidate?.assetClass || null,
      allocationKey: getAlternativeAllocationKey(
        current?.assetClass || candidate?.ac || candidate?.assetClass,
        candidate?.k || candidate?.kind
      ),
      constraint: current ? 'modifiable_existing' : 'modifiable_candidate',
    };
  });
  const frozenRows = frozenHoldings.map((holding) => ({
    ...holding,
    allocationKey: getAlternativeAllocationKey(holding.assetClass, holding.productType || holding.documentSection),
    constraint:
      frozenReasonByIsin?.get(holding.isin) === 'missing_contract_data'
        ? 'frozen_missing_contract_data'
        : 'frozen_insufficient_classification',
    frozenReason: frozenReasonByIsin?.get(holding.isin) || 'insufficient_information',
    missingFields: incompleteByIsin.get(holding.isin) || [],
  }));
  const holdings = [...frozenRows, ...proposedRows];
  const totalWeight = holdings.reduce((sum, holding) => sum + Number(holding.weight || 0), 0);
  if (holdings.length && Math.abs(totalWeight - 100) > 0.000001) {
    const last = holdings[holdings.length - 1];
    last.weight = Number((last.weight + (100 - totalWeight)).toFixed(6));
    last.amountBase = roundMoney((totalAmount * last.weight) / 100);
  }

  const allocation = holdings.reduce((acc, holding) => {
    const key = holding.allocationKey || 'other';
    acc[key] = Number(((acc[key] || 0) + holding.weight).toFixed(6));
    return acc;
  }, {});
  for (const key of ['equities', 'bonds', 'commodities', 'cash']) {
    if (!Object.prototype.hasOwnProperty.call(allocation, key)) allocation[key] = 0;
  }

  const constructionLimits = getConstructionLimits(riskProfileResult);
  const breaches = [];
  const maxEquityPct = Number(constructionLimits.maxEquityPct);
  const maxCommoditiesPct = Number(constructionLimits.maxCommoditiesPct);
  const minLiquidityPct = Number(riskProfileResult?.liquidityPolicy?.minLiquidityPct);
  if (Number.isFinite(maxEquityPct) && allocation.equities > maxEquityPct + 0.01) {
    breaches.push({ limit: 'max_equity_pct', required: maxEquityPct, resulting: allocation.equities });
  }
  if (Number.isFinite(maxCommoditiesPct) && allocation.commodities > maxCommoditiesPct + 0.01) {
    breaches.push({ limit: 'max_commodities_pct', required: maxCommoditiesPct, resulting: allocation.commodities });
  }
  if (Number.isFinite(minLiquidityPct) && allocation.cash + 0.01 < minLiquidityPct) {
    breaches.push({ limit: 'min_liquidity_pct', required: minLiquidityPct, resulting: allocation.cash });
  }
  proposedRows.forEach((holding) => {
    const candidate = candidateByIsin.get(holding.isin);
    const current = currentByIsin.get(holding.isin);
    if (!candidate && current && holding.weight > Number(current.weight || 0) + 0.01) {
      breaches.push({
        limit: 'grandfathered_holding_no_increase',
        required: Number(current.weight || 0),
        resulting: holding.weight,
        identifier: holding.isin,
      });
    }
    const candidateCap = Number(candidate?.cap);
    if (Number.isFinite(candidateCap) && candidateCap > 0 && holding.weight > candidateCap + 0.01) {
      breaches.push({
        limit: 'candidate_cap_pct',
        required: candidateCap,
        resulting: holding.weight,
        identifier: holding.isin,
      });
    }
  });
  const aggregateBudgets =
    candidateUniverse?.aggregateBudgets && typeof candidateUniverse.aggregateBudgets === 'object'
      ? candidateUniverse.aggregateBudgets
      : {};
  const aggregateWeights = new Map();
  proposedRows.forEach((holding) => {
    const candidate = candidateByIsin.get(holding.isin);
    const budgetGroup = typeof candidate?.budgetGroup === 'string' ? candidate.budgetGroup : null;
    if (!budgetGroup) return;
    aggregateWeights.set(budgetGroup, (aggregateWeights.get(budgetGroup) || 0) + Number(holding.weight || 0));
  });
  aggregateWeights.forEach((weight, budgetGroup) => {
    const budget = Number(aggregateBudgets[budgetGroup]);
    if (Number.isFinite(budget) && weight > budget + 0.01) {
      breaches.push({
        limit: 'aggregate_budget_pct',
        required: budget,
        resulting: Number(weight.toFixed(6)),
        identifier: budgetGroup,
      });
    }
  });

  const turnover = calculateConstrainedTurnover(
    currentHoldings || [...frozenHoldings, ...modifiableHoldings],
    holdings,
    totalAmount
  );
  const narrative = buildConstrainedClientNarrative({
    contentLocale,
    frozenHoldings,
    modifiableHoldings,
    proposedRows,
    turnover,
  });

  return {
    summary_en: narrative.summary,
    strategy_en: narrative.strategy,
    asset_allocation: allocation,
    holdings,
    strengths: modelProposal.strengths,
    future_watchouts: modelProposal.future_watchouts,
    warnings: modelProposal.warnings,
    error: null,
    constraints: {
      informational_only: true,
      frozen_weight_pct: Number(frozenWeightPct.toFixed(6)),
      modifiable_weight_pct: Number(modifiableWeightPct.toFixed(6)),
      frozen_holdings: frozenRows.map((holding) => ({
        isin: holding.isin,
        name: holding.name,
        weight: holding.weight,
        missing_fields: holding.missingFields,
        reason: holding.frozenReason,
      })),
      profile_alignment: 'not_measurable_subject_to_frozen_sleeve',
      residual_limit_breaches: breaches,
      turnover,
      classified_equity_weight_pct: Number((allocation.equities || 0).toFixed(6)),
      structured_products_weight_pct: Number((allocation.structured_products || 0).toFixed(6)),
      structured_products_economic_sensitivity: 'not_measurable',
    },
  };
}

async function buildConstrainedAlternativeSuggestion({
  app,
  db,
  emailNorm,
  doc,
  traceId,
  startedAtMs = Date.now(),
  logger = null,
  loadInvestorDefaults,
  loadUserContentLocale,
  getRequiredPortfolioBaseCurrencyFromDoc,
  normalizeRiskProfileValue,
  sanitizePortfolioInput,
  toInvestorDefaultsForLLM,
  mergeE2ERequestContext,
  getUniverseForLLM,
  getExecutableUniverseForPrompt,
  portfolioConstrainedRebalancePrompt,
  generatePortfolioProposalWithWholeShareRetry,
  isAiProviderError,
  shapePromptUniverseForPortfolioConstruction = defaultShapePromptUniverseForPortfolioConstruction,
  universeSetId,
  universeTaxonomyId,
  rebalanceAiTimeoutMs,
} = {}) {
  const portfolioId = String(doc._id);
  const portfolioAuditContext = createPortfolioAuditContext({
    flow: 'portfolio_rebalance_constrained',
    traceId,
    userEmail: emailNorm,
    portfolioId,
  });
  await initializePortfolioAudit(portfolioAuditContext, {
    policyMode: 'enabled',
    informationalOnly: true,
  });
  await writePortfolioAuditJson(portfolioAuditContext, 'input.json', {
    savedPortfolio: doc,
    informationalOnly: true,
  });
  const auditedServiceResult = async (result, { auditStatus = 'rejected', details = null } = {}) => {
    await writePortfolioAuditJson(portfolioAuditContext, 'response.json', result?.body || null);
    await writePersistedPortfolioAudit(portfolioAuditContext, db, { _id: doc._id, userEmail: emailNorm });
    await completePortfolioAudit(portfolioAuditContext, {
      status: auditStatus,
      httpStatus: Number(result?.status || 500),
      portfolioId,
      details: details || {
        error: result?.body?.error || result?.body?.code || null,
        message: result?.body?.message || null,
      },
    });
    return result;
  };

  const rawHoldings = Array.isArray(doc?.result?.holdings) ? doc.result.holdings : [];
  const structuredProductsGuard = buildStructuredProductsExecutionGuard(rawHoldings);
  if (!structuredProductsGuard.active) {
    return auditedServiceResult({
      status: 409,
      body: {
        traceId,
        error: 'CONSTRAINED_ALTERNATIVE_NOT_REQUIRED',
        message: 'The standard rebalance is not suspended by incomplete structured-product data.',
      },
    });
  }

  const baseCurrency = getRequiredPortfolioBaseCurrencyFromDoc(doc);
  const totalAmount = getPortfolioTotalAmountFromDoc(doc);
  const currentHoldings = normalizeConstrainedCurrentHoldings(rawHoldings, totalAmount);
  const incompleteByIsin = new Map(
    structuredProductsGuard.incompleteHoldings
      .map((holding) => [normalizeImportedIsin(holding.isin), holding.missingFields])
      .filter(([isin]) => isin)
  );
  const frozenReasonByIsin = new Map([...incompleteByIsin.keys()].map((isin) => [isin, 'missing_contract_data']));
  currentHoldings.forEach((holding) => {
    if (frozenReasonByIsin.has(holding.isin)) return;
    const issue = getConstrainedHoldingEligibilityIssue(holding);
    if (issue) frozenReasonByIsin.set(holding.isin, issue);
  });
  const frozenIsins = new Set(frozenReasonByIsin.keys());
  const frozenHoldings = currentHoldings.filter((holding) => frozenIsins.has(holding.isin));
  const modifiableHoldings = currentHoldings.filter((holding) => !frozenIsins.has(holding.isin));
  if (!frozenHoldings.length || !modifiableHoldings.length) {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: 'CONSTRAINED_ALTERNATIVE_UNAVAILABLE',
        message:
          'A constrained alternative requires identifiable frozen holdings and a non-empty modifiable portfolio sleeve.',
      },
    });
  }

  const frozenWeightPct = frozenHoldings.reduce((sum, holding) => sum + holding.weight, 0);
  const modifiableWeightPct = Math.max(0, 100 - frozenWeightPct);
  const modifiableAmount = Number(((totalAmount * modifiableWeightPct) / 100).toFixed(2));
  if (!Number.isFinite(modifiableAmount) || modifiableAmount <= 0) {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: 'CONSTRAINED_ALTERNATIVE_NO_MODIFIABLE_CAPITAL',
        message: 'No capital is available for the modifiable sleeve.',
      },
    });
  }

  const investorDefaultsRaw = await loadInvestorDefaults(db, emailNorm);
  const investorDefaults = investorDefaultsRaw && typeof investorDefaultsRaw === 'object' ? investorDefaultsRaw : {};
  const storedRiskProfileResult =
    investorDefaults?.result && typeof investorDefaults.result === 'object' ? investorDefaults.result : investorDefaults;
  const profileRisk =
    normalizeRiskProfileValue(investorDefaults?.result?.profile?.code) ||
    normalizeRiskProfileValue(doc?.portfolioInput?.risk) ||
    'balanced';
  const portfolioInput = sanitizePortfolioInput({
    ...(doc?.portfolioInput && typeof doc.portfolioInput === 'object' ? doc.portfolioInput : {}),
    baseCurrency,
    amount: totalAmount,
    risk: profileRisk,
  });
  const riskProfileResult = applyPortfolioLiquidityPolicyToRiskProfile(storedRiskProfileResult, portfolioInput);
  const contentLocale = await loadUserContentLocale(db, emailNorm);
  await writePortfolioAuditJson(portfolioAuditContext, 'risk-profile.json', {
    investorDefaults,
    riskProfileResult,
  });
  const universe = await getUniverseForLLM(
    app,
    db,
    {
      setId: universeSetId || 'universe_set_default_v1',
      taxonomyId: universeTaxonomyId,
      compact: true,
      includeMembershipMeta: true,
    },
    portfolioInput
  );
  const executableUniverseResult = await getExecutableUniverseForPrompt({
    app,
    universe,
    baseCurrency,
    amount: modifiableAmount,
    portfolioInput: { ...portfolioInput, amount: modifiableAmount },
    traceId,
    contextLabel: 'rebalance_constrained_alternative',
    logger,
  });
  if (executableUniverseResult.error) {
    return auditedServiceResult({
      status: executableUniverseResult.error.status,
      body: { traceId, ...executableUniverseResult.error.payload },
    });
  }
  const candidateUniverse = executableUniverseResult.universe;
  const constructionUniverseShape = shapePromptUniverseForPortfolioConstruction({
    flow: 'rebalance_suggest',
    promptUniverse: candidateUniverse,
    portfolioInput: { ...portfolioInput, amount: modifiableAmount },
    riskProfile: riskProfileResult,
    existingHoldings: modifiableHoldings,
    policyOptions: {
      portfolioAware: true,
      protectExistingHoldings: true,
      pruneNewCandidatesOnly: true,
    },
    mode: 'enabled',
  });
  const shapedCandidateUniverse = constructionUniverseShape.promptUniverse;
  const candidateRows = getPromptUniverseCandidates(shapedCandidateUniverse);
  await writePortfolioAuditJson(portfolioAuditContext, 'universe-shaping.json', {
    candidateCountBefore: getPromptUniverseCandidates(candidateUniverse).length,
    candidateCountAfter: candidateRows.length,
    review: constructionUniverseShape.review,
  });
  if (!candidateRows.length) {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: 'CONSTRAINED_ALTERNATIVE_CANDIDATE_UNIVERSE_EMPTY',
        message: 'No executable candidate is available for the modifiable sleeve.',
      },
    });
  }
  const candidateIsins = new Set(candidateRows.map(candidateIsin).filter(Boolean));
  const allowedIsins = new Set([...candidateIsins, ...modifiableHoldings.map((holding) => holding.isin)]);
  const allocationKeyByIsin = new Map();
  const categoryByIsin = new Map();
  modifiableHoldings.forEach((holding) => {
    allocationKeyByIsin.set(
      holding.isin,
      getAlternativeAllocationKey(holding.assetClass, holding.productType || holding.documentSection || holding.categoryId)
    );
    categoryByIsin.set(holding.isin, String(holding.categoryId || '').toUpperCase());
  });
  candidateRows.forEach((candidate) => {
    const isin = candidateIsin(candidate);
    allocationKeyByIsin.set(
      isin,
      getAlternativeAllocationKey(candidate?.ac || candidate?.assetClass, candidate?.k || candidate?.kind)
    );
    const categoryId = String(candidate?.cat || candidate?.categoryId || '')
      .trim()
      .toUpperCase();
    if (categoryId) categoryByIsin.set(isin, categoryId);
  });
  const minLiquidityPct = Number(riskProfileResult?.liquidityPolicy?.minLiquidityPct);
  const frozenCashPct = frozenHoldings
    .filter(
      (holding) =>
        getAlternativeAllocationKey(
          holding.assetClass,
          holding.productType || holding.documentSection || holding.categoryId
        ) === 'cash'
    )
    .reduce((sum, holding) => sum + holding.weight, 0);
  const minimumSleeveCashPct =
    Number.isFinite(minLiquidityPct) && minLiquidityPct > frozenCashPct && modifiableWeightPct > 0
      ? ((minLiquidityPct - frozenCashPct) / modifiableWeightPct) * 100
      : 0;
  if (minimumSleeveCashPct > 100 + 0.01) {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: 'CONSTRAINED_ALTERNATIVE_INVALID',
        message: 'The minimum cash requirement exceeds the available modifiable portfolio sleeve.',
        details: {
          reason: 'MINIMUM_CASH_EXCEEDS_MODIFIABLE_SLEEVE',
          minimumSleeveCashPct: Number(minimumSleeveCashPct.toFixed(6)),
          minimumLiquidityPct: minLiquidityPct,
          frozenCashPct,
          frozenWeightPct,
          modifiableWeightPct,
        },
      },
    });
  }
  const validationOptions = {
    allowedIsins,
    frozenIsins,
    allocationKeyByIsin,
    minimumSleeveCashPct,
    categoryByIsin,
    requiredCategoryGroups: Array.isArray(shapedCandidateUniverse?.architectureRequirements)
      ? shapedCandidateUniverse.architectureRequirements
      : [],
  };

  const promptInvestorDefaults = applyPortfolioLiquidityPolicyToInvestorDefaults(
    toInvestorDefaultsForLLM(investorDefaults),
    portfolioInput
  );
  const prompt = portfolioConstrainedRebalancePrompt({
    portfolioInput,
    investorDefaults: promptInvestorDefaults,
    frozenHoldings: frozenHoldings.map((holding) => ({
      isin: holding.isin,
      name: holding.name,
      weight: holding.weight,
      assetClass: holding.assetClass,
      missingFields: incompleteByIsin.get(holding.isin) || [],
    })),
    modifiableHoldings: modifiableHoldings.map((holding) => ({
      isin: holding.isin,
      name: holding.name,
      weight: holding.weight,
      assetClass: holding.assetClass,
      categoryId: holding.categoryId,
    })),
    candidateUniverse: candidateRows,
    frozenWeightPct: Number(frozenWeightPct.toFixed(6)),
    modifiableWeightPct: Number(modifiableWeightPct.toFixed(6)),
    equityArchitecture: shapedCandidateUniverse?.architecture || 'none',
    architectureRequirements: validationOptions.requiredCategoryGroups,
    aggregateBudgets: shapedCandidateUniverse?.aggregateBudgets || {},
    minimumSleeveCashPct: Number(minimumSleeveCashPct.toFixed(6)),
    contentLocale,
  });

  let generated;
  try {
    generated = await mergeE2ERequestContext({ aiPurpose: 'rebalance_constrained', portfolioAuditContext }, () =>
      generatePortfolioProposalWithWholeShareRetry({
        prompt,
        system: 'You are an expert in constrained portfolio design. Return only JSON and never modify frozen holdings.',
        baseCurrency,
        budgetBase: modifiableAmount,
        db,
        traceId,
        aiTimeoutMs: rebalanceAiTimeoutMs,
        maxAttempts: 2,
        normalizeProposal: (proposal) => {
          validateConstrainedModelProposal(proposal, validationOptions);
          return proposal;
        },
        enrichProposalHoldings: async (proposal) => proposal,
        getWholeShareAmountIssueHoldings: () => [],
      })
    );
  } catch (error) {
    logger?.info?.(
      '[%s] rebalance/constrained-alternative unavailable=%s',
      traceId,
      JSON.stringify({
        provider: error?.provider || null,
        message: sanitizeErrorMessage(error?.providerMessage || error?.message || String(error)),
        elapsedMs: Date.now() - startedAtMs,
      })
    );
    const providerUnavailable = typeof isAiProviderError === 'function' && isAiProviderError(error);
    return auditedServiceResult({
      status: providerUnavailable ? 503 : 422,
      body: {
        traceId,
        error: providerUnavailable ? 'CONSTRAINED_ALTERNATIVE_AI_UNAVAILABLE' : 'CONSTRAINED_ALTERNATIVE_INVALID',
        message: providerUnavailable
          ? 'The constrained alternative service is temporarily unavailable.'
          : 'The constrained alternative could not be validated safely.',
      },
    });
  }

  const modelProposal = generated?.proposal || generated?.enrichedProposal;
  try {
    validateConstrainedModelProposal(modelProposal, validationOptions);
  } catch (error) {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: 'CONSTRAINED_ALTERNATIVE_INVALID',
        message: sanitizeErrorMessage(error?.message || String(error)),
      },
    });
  }
  const proposal = buildConstrainedAlternativeProposal({
    modelProposal,
    frozenHoldings,
    modifiableHoldings,
    incompleteByIsin,
    candidateUniverse: shapedCandidateUniverse,
    totalAmount,
    riskProfileResult,
    contentLocale,
    currentHoldings,
    frozenReasonByIsin,
  });
  if (proposal.constraints.residual_limit_breaches.length > 0) {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: 'CONSTRAINED_ALTERNATIVE_HARD_LIMIT_VIOLATION',
        message: 'The constrained alternative violates a portfolio hard limit and cannot be exported.',
        violations: proposal.constraints.residual_limit_breaches,
      },
    });
  }

  const previewUpdate = await db.collection('portfolios').updateOne(
    { _id: doc._id, userEmail: emailNorm, updatedAt: doc.updatedAt },
    {
      $set: {
        constrainedAlternativePreview: {
          createdAt: new Date(),
          traceId,
          portfolioUpdatedAt: doc.updatedAt || null,
          portfolioId: String(doc._id),
          proposal,
        },
      },
    }
  );
  if (previewUpdate.matchedCount !== 1) {
    return auditedServiceResult({
      status: 409,
      body: {
        traceId,
        error: 'CONSTRAINED_ALTERNATIVE_PORTFOLIO_CHANGED',
        message: 'The portfolio changed while the constrained alternative was being generated.',
      },
    });
  }

  const response = {
    status: 200,
    body: {
      traceId,
      applyToken: null,
      asOf: new Date().toISOString(),
      currentPortfolio: { baseCurrency, totalAmount, holdings: currentHoldings },
      sourcePortfolio: {
        portfolioId: String(doc._id),
        portfolioUpdatedAt: doc.updatedAt || null,
      },
      diagnostics: {
        summary:
          contentLocale === 'en'
            ? `An informational alternative was prepared on ${Number(
                modifiableWeightPct.toFixed(2)
              )}% of portfolio weight while incomplete structured products remain unchanged.`
            : `È stata preparata una proposta alternativa informativa sul ${Number(
                modifiableWeightPct.toFixed(2)
              )}% del peso, mantenendo invariati i prodotti strutturati incompleti.`,
        weaknesses: modelProposal.future_watchouts,
        mode: 'constrained_alternative',
        locale: contentLocale === 'en' ? 'en' : 'it',
        noAction: false,
        executionBlocked: false,
        informationalOnly: true,
        originalExecutionBlocked: true,
        structuredProductsGuard,
        scenarioContext: {
          riskProfile: profileRisk,
          objective: portfolioInput?.objective || null,
          horizon: portfolioInput?.horizonBucket || portfolioInput?.horizon || null,
          incomeNeed: portfolioInput?.incomeNeed || null,
          esgPreferences: portfolioInput?.esgPreferences || null,
          externalWealthConsidered: false,
        },
      },
      mode: 'constrained_alternative',
      proposal,
      aiSnapshot: null,
    },
  };
  await writePortfolioAuditJson(portfolioAuditContext, 'final-proposal.json', proposal);
  await writePortfolioAuditJson(portfolioAuditContext, 'response.json', response.body);
  await writePersistedPortfolioAudit(portfolioAuditContext, db, { _id: doc._id, userEmail: emailNorm });
  await completePortfolioAudit(portfolioAuditContext, {
    status: 'proposal_ready',
    httpStatus: 200,
    portfolioId,
    details: {
      informationalOnly: true,
      candidateCount: candidateRows.length,
      frozenHoldingsCount: frozenHoldings.length,
      modifiableHoldingsCount: modifiableHoldings.length,
    },
  });
  return response;
}

module.exports = {
  buildConstrainedAlternativeProposal,
  buildConstrainedAlternativeSuggestion,
  getAlternativeAllocationKey,
  getConstrainedHoldingEligibilityIssue,
  normalizeConstrainedCurrentHoldings,
  sanitizeAlternativeHoldingName,
  sanitizeConstrainedNarrative,
  validateConstrainedModelProposal,
};
