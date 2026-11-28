/* eslint-disable no-await-in-loop, no-continue, no-nested-ternary, no-param-reassign, no-restricted-syntax */
const {
  buildAiReallocationContextEvidence,
  getAiReallocationContextIssue,
  getAiReallocationDraftIssue,
  buildPortfolioContextWriteFilter,
} = require('./portfolioAiReallocationPolicy.service');
const { getFxRate: defaultGetFxRate, normalizeWeight } = require('../utils/walletPerformance');
const { logPortfolioAiEvent, sanitizeErrorMessage } = require('../utils/portfolioAiLogger');
const { normalizePortfolioIsin: normalizeImportedIsin } = require('../utils/portfolioIsin');
const { readPortfolioHoldingAmountBase: readSavedPortfolioAmount } = require('../utils/portfolioHoldingAmount');
const {
  completePortfolioAudit,
  createPortfolioAuditContext,
  initializePortfolioAudit,
  writePersistedPortfolioAudit,
  writePortfolioAuditJson,
} = require('../utils/portfolioAuditExport');
const { AI_SNAPSHOT_SCHEMA_VERSION } = require('./portfolioAiSnapshot.service');
const { applyRebalanceDraft: applyRebalanceDraftService } = require('./portfolioRebalanceApply.service');
const {
  buildDirectAdaptationAssetAllocation: buildDirectAdaptationAssetAllocationService,
  buildDirectAdaptationProposal,
  buildDirectAdaptationRows,
  buildDirectRebalanceSuggestion: buildDirectRebalanceSuggestionService,
  buildRebalanceApplyValidationUniverse,
  getDirectAdaptationCurrentRows: getDirectAdaptationCurrentRowsService,
  getDirectAdaptationRequestIssue,
  verifyDirectAdaptationProviderData: verifyDirectAdaptationProviderDataService,
} = require('./portfolioRebalanceDirect.service');
const {
  fallbackInvestmentFactorsForCategory,
  fallbackMacroExposureForCategory,
  normalizeWeights01,
  parseFiniteNumber,
} = require('./portfolioAnalytics.service');
const {
  DEFAULT_GENERIC_WEAKNESS,
  buildImportedPortfolioDiagnostics,
  normalizeImportedCurrency,
} = require('./portfolioImport.service');
const {
  resolvePolicyMode: defaultResolvePolicyMode,
  shapePromptUniverseForPortfolioConstruction: defaultShapePromptUniverseForPortfolioConstruction,
} = require('./portfolioConstructionUniverseShaper.service');
const { finalizeCompactCandidateUniverseForPromptV1, getPromptUniverseCandidates } = require('./candidateUniverse.service');
const { getExplicitPreferenceTags, prepareExecutablePromptUniverse } = require('./portfolioCandidatePriority.service');
const {
  annotateAdjustmentRequestWithUniverse,
  filterUniverseForAdjustmentConstraints,
  getAdjustmentConstraintConflictIssue,
  getAdjustmentExcludedIsins,
  getGuidedAdaptationMaxEquityPct,
  getIsinFromUniverseRow,
  getProposalExcludedHoldings,
  normalizeAdjustmentConstraintAmounts,
  normalizeAdjustmentRequest,
} = require('./portfolioRebalanceAdjustment.service');
const {
  assertValidGeneratedPortfolioProposal,
  buildPortfolioProposalValidationErrorPayload,
  buildPortfolioValidationRetryPrompt,
} = require('./portfolioProposalValidation.service');
const { findUniverseTaxonomy } = require('./universeTaxonomy.service');
const { calculateMinimumWholeShareWeight } = require('../utils/portfolioWholeShareWeight');
const {
  applyUserDirectedAllEquityToRiskProfile,
  getAllEquityEligibilityIssue,
  isUserDirectedAllEquityOverride,
} = require('./portfolioAllEquityPolicy.service');
const { buildPortfolioAuditFacts, validateHoldingWeightsAgainstAmounts } = require('./portfolioAuditFacts.service');
const { buildPortfolioDiagnosisEvidence } = require('./portfolioDiagnosisEvidence.service');
const {
  REBALANCE_NARRATIVE_VERSION,
  synchronizeRebalanceProposalNarrative,
} = require('./portfolioRebalanceNarrative.service');
const { addDeterministicPortfolioWarnings } = require('./portfolioDeterministicWarnings.service');
const {
  addPortfolioPreferenceDisclosureWarnings,
  buildPortfolioPreferenceAlignmentReview,
  buildPortfolioPreferenceRetryIssues,
  buildPortfolioPreferenceRetryPrompt,
  buildPreferencePriorityRows,
  loadPreferenceCandidateMetadata,
} = require('./portfolioPreferenceAlignmentReview.service');
const {
  applyPortfolioLiquidityPolicyToInvestorDefaults,
  applyPortfolioLiquidityPolicyToRiskProfile,
} = require('./portfolioLiquidityPolicy.service');
const {
  applyBaselineEquityIncreaseGuardrail,
  hasExplicitEquityIncreaseRequest,
} = require('./portfolioConstructionPolicy.service');
const {
  buildConstructionQualityRetryIssues,
  buildConstructionQualityRetryPrompt,
  compareEquityConstructionQuality,
  reviewEquityConstructionQuality,
} = require('./constructionQualityReview.service');

let marketDataResolver = null;

function getDefaultResolveIsinMarketDataMap() {
  if (!marketDataResolver) {
    // Lazy load keeps debug scripts free from provider/config work until budget validation is called.
    // eslint-disable-next-line global-require
    marketDataResolver = require('../utils/marketDataResolver');
  }

  return marketDataResolver.resolveIsinMarketDataMap;
}

function getDefaultResolvePortfolioAssetMap() {
  if (!marketDataResolver) {
    // Lazy load keeps debug scripts free from provider/config work until provider validation is called.
    // eslint-disable-next-line global-require
    marketDataResolver = require('../utils/marketDataResolver');
  }

  return marketDataResolver.resolvePortfolioAssetMap;
}

function roundMoney(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Number(amount.toFixed(2)) : null;
}

function withPreferenceThemeIds(candidates, metadataByIsin) {
  if (!Array.isArray(candidates) || !(metadataByIsin instanceof Map) || metadataByIsin.size === 0) return candidates;
  return candidates.map((candidate) => {
    const isin = normalizeImportedIsin(candidate?.i || candidate?.isin);
    const metadata = metadataByIsin.get(isin);
    return Array.isArray(metadata?.preferenceThemeIds) && metadata.preferenceThemeIds.length
      ? { ...candidate, preferenceThemeIds: metadata.preferenceThemeIds }
      : candidate;
  });
}

function readSavedPortfolioWeight(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function isStructuredHolding(holding) {
  const assetClass = String(holding?.assetClass || '')
    .trim()
    .toLowerCase();
  const productType = String(holding?.productType || holding?.securityType || holding?.sourceProductType || '')
    .trim()
    .toLowerCase();
  const documentSection = String(holding?.documentSection || '')
    .trim()
    .toLowerCase();
  return (
    assetClass === 'structured_products' ||
    ['certificate', 'certificates', 'structured note', 'structured product', 'structured security'].includes(productType) ||
    documentSection === 'certificati'
  );
}

function hasAnyField(holding, keys) {
  return keys.some((key) => {
    const value = holding?.[key];
    return value != null && (typeof value !== 'string' || value.trim().length > 0);
  });
}

function buildStructuredProductsExecutionGuard(holdings) {
  const structured = (Array.isArray(holdings) ? holdings : []).filter(isStructuredHolding);
  const requiredGroups = [
    { field: 'issuer', keys: ['issuer', 'emittente'] },
    { field: 'maturity', keys: ['maturityDate', 'maturity', 'expiryDate', 'scadenza'] },
    { field: 'payoff', keys: ['payoff', 'payoffDescription', 'redemptionFormula'] },
    { field: 'barrier', keys: ['barrier', 'barrierLevel', 'barrierConditions'] },
    { field: 'exit_conditions', keys: ['exitConditions', 'exitPrice', 'redemptionTerms'] },
  ];
  const incompleteHoldings = structured.map((holding) => ({
    isin: typeof holding?.isin === 'string' ? holding.isin : null,
    missingFields: requiredGroups.filter((group) => !hasAnyField(holding, group.keys)).map((group) => group.field),
  }));
  const incomplete = incompleteHoldings.filter((holding) => holding.missingFields.length > 0);

  return {
    active: structured.length > 0 && incomplete.length > 0,
    structuredHoldings: structured.length,
    incompleteHoldings: incomplete,
    reason: structured.length > 0 && incomplete.length > 0 ? 'STRUCTURED_PRODUCT_DETAILS_REQUIRED' : null,
  };
}

const REBALANCE_EVIDENCE_POLICY_VERSION = 'classification_guard_v1';
const REBALANCE_MIN_STANDARD_CLASSIFICATION_COVERAGE_PCT = 90;
const REBALANCE_MAX_ALLOCATION_DELTA_WITH_PARTIAL_CLASSIFICATION = 15;
const REBALANCE_CLASSIFICATION_EVIDENCE_REASON = 'classification_evidence_incomplete';
const REBALANCE_UNCHANGED_EXECUTION_REASON = 'executable_portfolio_unchanged';

function areMoneyAmountsEquivalent(left, right) {
  const leftAmount = Number(left);
  const rightAmount = Number(right);
  if (!Number.isFinite(leftAmount) || !Number.isFinite(rightAmount)) return false;
  return Math.round(leftAmount * 100) === Math.round(rightAmount * 100);
}

function getHoldingTargetBaseAmount(holding, totalAmount) {
  const targetFromCalc = Number(holding?.calc?.targetBase);
  if (Number.isFinite(targetFromCalc) && targetFromCalc > 0) {
    return Number(targetFromCalc.toFixed(2));
  }

  const weight = normalizeWeight(holding?.weight ?? holding?.allocation ?? holding?.weightPct);
  if (typeof weight === 'number' && weight > 0 && totalAmount > 0) {
    return Number((weight * totalAmount).toFixed(2));
  }

  return 0;
}

function getAllocationDelta(currentAllocation, proposedAllocation) {
  return ['equities', 'bonds', 'commodities', 'cash'].reduce((acc, key) => {
    const current = Number(currentAllocation?.[key] || 0);
    const proposed = Number(proposedAllocation?.[key] || 0);
    return acc + Math.abs(proposed - current);
  }, 0);
}

function getExecutableHoldingComparisonRow(holding, totalAmount) {
  const isin = normalizeImportedIsin(holding?.isin);
  const explicitAmountBase = Number(holding?.amountBase ?? holding?.amount);
  const amountBase =
    Number.isFinite(explicitAmountBase) && explicitAmountBase > 0
      ? Number(explicitAmountBase.toFixed(2))
      : getHoldingTargetBaseAmount(holding, totalAmount);
  const qty = Number(holding?.qty ?? holding?.calc?.qty);

  if (!isin || !(amountBase > 0)) return null;
  return {
    isin,
    amountBase,
    qty: Number.isFinite(qty) && qty >= 0 ? qty : null,
  };
}

function buildExecutableHoldingComparisonMap(holdings, totalAmount) {
  const rows = Array.isArray(holdings) ? holdings : [];
  const result = new Map();

  for (const holding of rows) {
    const row = getExecutableHoldingComparisonRow(holding, totalAmount);
    if (!row || result.has(row.isin)) return null;
    result.set(row.isin, row);
  }

  return result.size ? result : null;
}

function isExecutablePortfolioUnchanged({ currentHoldings, proposedHoldings, currentTotalAmount, proposedTotalAmount }) {
  const currentTotal = Number(currentTotalAmount);
  const proposedTotal = Number(proposedTotalAmount);
  if (!(currentTotal > 0) || !(proposedTotal > 0)) return false;
  if (!areMoneyAmountsEquivalent(currentTotal, proposedTotal)) return false;

  const current = buildExecutableHoldingComparisonMap(currentHoldings, currentTotal);
  const proposed = buildExecutableHoldingComparisonMap(proposedHoldings, proposedTotal);
  if (!current || !proposed || current.size !== proposed.size) return false;

  for (const [isin, currentRow] of current.entries()) {
    const proposedRow = proposed.get(isin);
    if (!proposedRow) return false;
    if (!areMoneyAmountsEquivalent(currentRow.amountBase, proposedRow.amountBase)) return false;
    const eitherHasQuantity = currentRow.qty !== null || proposedRow.qty !== null;
    if (eitherHasQuantity && (currentRow.qty === null || proposedRow.qty === null || currentRow.qty !== proposedRow.qty)) {
      return false;
    }
  }

  return true;
}

function getUnchangedExecutionSummary(contentLocale) {
  return contentLocale === 'en'
    ? 'The request was analyzed, but it does not produce any executable change: instruments, quantities and amounts remain unchanged.'
    : 'La richiesta è stata analizzata, ma non produce alcuna modifica eseguibile: strumenti, quantità e importi restano invariati.';
}

function getStandardRebalanceEvidenceGuard({ isAdaptationRequest, classificationCoveragePct, allocationDelta } = {}) {
  const coverage = Number(classificationCoveragePct);
  const delta = Number(allocationDelta);
  const hasPartialClassification =
    Number.isFinite(coverage) && coverage < REBALANCE_MIN_STANDARD_CLASSIFICATION_COVERAGE_PCT;
  const isBroadChange = Number.isFinite(delta) && delta > REBALANCE_MAX_ALLOCATION_DELTA_WITH_PARTIAL_CLASSIFICATION;

  return {
    active: isAdaptationRequest !== true && hasPartialClassification && isBroadChange,
    classificationCoveragePct: Number.isFinite(coverage) ? Number(coverage.toFixed(4)) : 0,
    requiredCoveragePct: REBALANCE_MIN_STANDARD_CLASSIFICATION_COVERAGE_PCT,
    allocationDelta: Number.isFinite(delta) ? Number(delta.toFixed(4)) : 0,
    maxAllocationDelta: REBALANCE_MAX_ALLOCATION_DELTA_WITH_PARTIAL_CLASSIFICATION,
  };
}

function getClassificationEvidenceGuardSummary(contentLocale) {
  return contentLocale === 'en'
    ? 'The portfolio remains unchanged: some instruments are not classified with enough certainty to justify a broad automatic change. Use a guided variant if you explicitly want to change direction.'
    : 'Il portafoglio resta invariato: alcuni strumenti non sono classificati con sufficiente certezza per giustificare una modifica automatica ampia. Usa una variante guidata se vuoi cambiare esplicitamente direzione.';
}

function buildRequestedAddRetryIssues({ proposal, adjustmentRequest, candidateUniverse } = {}) {
  const selectedIsins = new Set(
    (Array.isArray(proposal?.holdings) ? proposal.holdings : [])
      .map((holding) => normalizeImportedIsin(holding?.isin))
      .filter(Boolean)
  );
  const candidateByIsin = new Map(
    (Array.isArray(candidateUniverse) ? candidateUniverse : [])
      .map((candidate) => [normalizeImportedIsin(candidate?.i || candidate?.isin), candidate])
      .filter(([isin]) => isin)
  );

  return (Array.isArray(adjustmentRequest?.isinConstraints) ? adjustmentRequest.isinConstraints : []).flatMap(
    (constraint) => {
      const isin = normalizeImportedIsin(constraint?.isin);
      const candidate = candidateByIsin.get(isin);
      if (constraint?.action !== 'add' || !isin || !candidate || selectedIsins.has(isin)) return [];
      return [
        {
          code: 'EXPLICIT_ADD_NOT_REPRESENTED',
          source: 'request_alignment',
          severity: 'soft',
          retryable: true,
          retryKind: 'request_alignment',
          allowAssetAllocationChange: true,
          isin,
          label: candidate?.l || candidate?.label || candidate?.name || constraint?.universeLabel || isin,
          assetClass: candidate?.ac || candidate?.assetClass || null,
          categoryId: candidate?.cat || candidate?.categoryId || null,
          amountBase: parseFiniteNumber(constraint?.amountBase ?? constraint?.amount),
        },
      ];
    }
  );
}

function buildRequestedAddRetryPrompt(prompt, issues, context = {}) {
  const requestedAdds = (Array.isArray(issues) ? issues : [])
    .filter((issue) => issue?.code === 'EXPLICIT_ADD_NOT_REPRESENTED')
    .map((issue) => ({
      isin: issue.isin,
      label: issue.label || issue.isin,
      assetClass: issue.assetClass || null,
      categoryId: issue.categoryId || null,
      amountBase: Number.isFinite(Number(issue.amountBase)) ? Number(issue.amountBase) : null,
    }));
  if (!requestedAdds.length) return null;

  const referenceAllocation =
    context?.proposal?.asset_allocation && typeof context.proposal.asset_allocation === 'object'
      ? context.proposal.asset_allocation
      : null;

  return `${prompt}

---
ONE-TIME EXPLICIT ADD ALIGNMENT RETRY
The previous proposal was technically valid, but it omitted one or more instruments that the client explicitly asked
to add even though they are present in the eligible candidate universe.

Requested additions:
${JSON.stringify(requestedAdds, null, 2)}

Correct the proposal minimally:
- include every listed ISIN using only the original candidate universe;
- when possible, finance it by reducing another holding in the same asset class and preserve the previous allocation${
    referenceAllocation ? `: ${JSON.stringify(referenceAllocation)}` : ''
  };
- if that asset-class bucket was previously zero, make only the smallest allocation change needed to include it;
- continue to respect every risk, concentration, currency, architecture, holdings-count and execution constraint;
- never increase total capital and return the complete corrected proposal as JSON only.`;
}

function addRequestedAddDisclosureWarnings(proposal, { issues, contentLocale = 'it' } = {}) {
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) return proposal;
  const unresolved = (Array.isArray(issues) ? issues : []).filter(
    (issue) => issue?.code === 'EXPLICIT_ADD_NOT_REPRESENTED' && issue?.isin
  );
  if (!unresolved.length) return proposal;

  const locale = contentLocale === 'en' ? 'en' : 'it';
  const warnings = Array.isArray(proposal.warnings) ? [...proposal.warnings] : [];
  unresolved.forEach((issue) => {
    if (
      warnings.some((warning) =>
        String(warning || '')
          .toUpperCase()
          .includes(issue.isin)
      )
    )
      return;
    warnings.push(
      locale === 'en'
        ? `The requested instrument ${issue.isin} was not included because the other construction constraints prevailed.`
        : `Lo strumento richiesto ${issue.isin} non è stato inserito perché hanno prevalso gli altri vincoli di costruzione.`
    );
  });
  return { ...proposal, warnings };
}

function buildAdaptationProposalReviewRetryPrompt(prompt, issues, context = {}) {
  const requestedAddPrompt = buildRequestedAddRetryPrompt(prompt, issues, context);
  const preferencePrompt = buildPortfolioPreferenceRetryPrompt(requestedAddPrompt || prompt, issues, context);
  const basePrompt = preferencePrompt || requestedAddPrompt || prompt;
  const constructionPrompt = buildConstructionQualityRetryPrompt(basePrompt, issues, context);
  return constructionPrompt || preferencePrompt || requestedAddPrompt;
}

/**
 * Verifica che i budget keep/add possano comprare almeno una quota intera.
 */
async function getAdjustmentConstraintBudgetIssues({
  adjustmentRequest,
  baseCurrency,
  resolveIsinMarketDataMap = null,
  getFxRate = defaultGetFxRate,
} = {}) {
  const constraints = Array.isArray(adjustmentRequest?.isinConstraints) ? adjustmentRequest.isinConstraints : [];
  const normalizedBaseCurrency = normalizeImportedCurrency(baseCurrency);
  if (!normalizedBaseCurrency) return [];

  const budgetedConstraints = constraints.filter((item) => {
    const amountBase = parseFiniteNumber(item?.amountBase ?? item?.amount);
    return (item?.action === 'add' || item?.action === 'keep') && typeof amountBase === 'number' && amountBase > 0;
  });
  if (!budgetedConstraints.length) return [];

  const marketDataResolverFn = resolveIsinMarketDataMap || getDefaultResolveIsinMarketDataMap();
  const marketDataByIsin = await marketDataResolverFn(budgetedConstraints.map((item) => item.isin).filter(Boolean));
  const fxCache = {};
  const issues = [];

  for (const item of budgetedConstraints) {
    const isin = normalizeImportedIsin(item?.isin);
    const amountBase = parseFiniteNumber(item?.amountBase ?? item?.amount);
    const marketData = isin ? marketDataByIsin.get(isin) : null;
    const symbol = marketData?.symbol || null;
    if (!symbol || !(typeof amountBase === 'number' && amountBase > 0)) continue;

    const price = parseFiniteNumber(marketData?.price);
    const priceCcy = normalizeImportedCurrency(marketData?.currency);
    if (!(typeof price === 'number' && price > 0 && priceCcy)) continue;

    const fx = await getFxRate(priceCcy, normalizedBaseCurrency, fxCache);
    const minimumPositionAmount = Number((price * fx.rate).toFixed(2));
    if (amountBase + 0.0001 >= minimumPositionAmount) continue;

    issues.push({
      isin: item.isin,
      symbol,
      name: item.name || marketData?.name || item.universeLabel || item.isin,
      action: item.action,
      amountBase: Number(amountBase.toFixed(2)),
      baseCurrency: normalizedBaseCurrency,
      price,
      currency: priceCcy,
      minimumPositionAmount,
      requiredBaseAmount: minimumPositionAmount,
    });
  }

  return issues;
}

function normalizeOptionalCurrency(value) {
  return normalizeImportedCurrency(value);
}

function getOptionalHoldingPriceCurrency(holding, getRequiredHoldingPriceCurrency) {
  if (typeof getRequiredHoldingPriceCurrency === 'function') {
    try {
      return normalizeOptionalCurrency(getRequiredHoldingPriceCurrency(holding));
    } catch (error) {
      if (error?.code !== 'HOLDING_PRICE_CURRENCY_REQUIRED') throw error;
    }
  }

  return (
    normalizeOptionalCurrency(holding?.priceCcy) ||
    normalizeOptionalCurrency(holding?.priceCurrency) ||
    normalizeOptionalCurrency(holding?.quoteCurrency) ||
    normalizeOptionalCurrency(holding?.currency) ||
    normalizeOptionalCurrency(holding?.providerCurrency) ||
    normalizeOptionalCurrency(holding?.calc?.priceCcy) ||
    normalizeOptionalCurrency(holding?.calc?.priceCurrency) ||
    normalizeOptionalCurrency(holding?.calc?.quoteCurrency) ||
    normalizeOptionalCurrency(holding?.m?.ccy) ||
    normalizeOptionalCurrency(holding?.m?.currency) ||
    normalizeOptionalCurrency(holding?.marketData?.currency) ||
    normalizeOptionalCurrency(holding?.marketData?.priceCurrency) ||
    normalizeOptionalCurrency(holding?.marketData?.quoteCurrency) ||
    null
  );
}

function getResolvedAssetPriceCurrency(asset) {
  return (
    normalizeOptionalCurrency(asset?.currency) ||
    normalizeOptionalCurrency(asset?.priceCurrency) ||
    normalizeOptionalCurrency(asset?.quoteCurrency) ||
    normalizeOptionalCurrency(asset?.marketData?.currency) ||
    normalizeOptionalCurrency(asset?.marketData?.priceCurrency) ||
    normalizeOptionalCurrency(asset?.marketData?.quoteCurrency) ||
    null
  );
}

function getCategoryPriceCurrency(category) {
  return (
    normalizeOptionalCurrency(category?.quoteCurrency) ||
    normalizeOptionalCurrency(category?.priceCurrency) ||
    normalizeOptionalCurrency(category?.currency) ||
    null
  );
}

function buildHoldingPriceCurrencyRequiredPayload(enrichedHoldings, traceId) {
  const holdings = (Array.isArray(enrichedHoldings) ? enrichedHoldings : [])
    .filter((holding) => !normalizeOptionalCurrency(holding?.priceCcy))
    .map((holding) => ({
      isin: holding?.isin || null,
      symbol: holding?.symbol || null,
      name: holding?.name || null,
    }));

  if (!holdings.length) return null;

  return {
    traceId,
    error: 'HOLDING_PRICE_CURRENCY_REQUIRED',
    message:
      'A valid price currency is required for every rebalance baseline holding. Missing currencies could not be derived from catalog or provider data.',
    holdings,
  };
}

function isAiProposalGenerationError(error) {
  return /AI response is not a valid JSON|valid proposal|proposal/i.test(String(error?.message || ''));
}

function buildRebalanceAiProposalUnavailableResult({ error, traceId, isAiProviderTimeoutError, isAiProviderError }) {
  const providerError = typeof isAiProviderError === 'function' && isAiProviderError(error);
  const timeout = typeof isAiProviderTimeoutError === 'function' && isAiProviderTimeoutError(error);
  return {
    status: 422,
    body: {
      traceId,
      error: 'REBALANCE_AI_PROPOSAL_UNAVAILABLE',
      message:
        'The rebalance proposal could not be generated as a valid portfolio. No draft was created; please retry the rebalance request.',
      reason: timeout ? 'ai_timeout' : providerError ? 'ai_provider_unavailable' : 'invalid_ai_proposal',
      provider: error?.provider || null,
      providerCode: error?.providerCode || null,
      providerType: error?.providerType || null,
      status: error?.status || null,
    },
  };
}

function buildRebalanceDraftValidationUniverse(promptUniverse) {
  let candidates = [];
  if (Array.isArray(promptUniverse)) candidates = promptUniverse;
  else if (Array.isArray(promptUniverse?.candidates)) candidates = promptUniverse.candidates;
  const aggregateBudgets =
    promptUniverse && typeof promptUniverse === 'object' && promptUniverse.aggregateBudgets
      ? promptUniverse.aggregateBudgets
      : {};
  const architecture =
    promptUniverse && typeof promptUniverse === 'object' && typeof promptUniverse.architecture === 'string'
      ? promptUniverse.architecture
      : 'none';

  return {
    candidates: candidates.map((candidate) => ({
      i: candidate?.i || candidate?.isin,
      k: candidate?.k,
      l: candidate?.l || candidate?.name,
      ac: candidate?.ac || candidate?.assetClass,
      cat: candidate?.cat || candidate?.categoryId,
      mw: candidate?.mw,
      cap: candidate?.cap,
      ...(candidate?.budgetGroup ? { budgetGroup: candidate.budgetGroup } : {}),
    })),
    aggregateBudgets,
    architecture,
    architectureRequirements:
      promptUniverse && typeof promptUniverse === 'object' && Array.isArray(promptUniverse.architectureRequirements)
        ? promptUniverse.architectureRequirements
        : [],
    architectureFeasible:
      !promptUniverse || typeof promptUniverse !== 'object' || promptUniverse.architectureFeasible !== false,
  };
}

/**
 * Normalizza pesi deterministici in interi, mantenendo totale 100.
 * Usato dagli strumenti diagnostici server-side.
 */
function normalizeDeterministicProposalWeights(rows) {
  const normalizedRows = normalizeWeights01(rows, (row) => Number(row?.weight || 0)).map(({ item, weight }) => ({
    ...item,
    exactWeight: weight * 100,
  }));
  if (!normalizedRows.length) return [];

  const roundedRows = normalizedRows.map((row) => ({
    ...row,
    weight: Math.floor(row.exactWeight),
    fraction: row.exactWeight - Math.floor(row.exactWeight),
  }));
  let total = roundedRows.reduce((sum, row) => sum + row.weight, 0);

  if (total < 100) {
    const byFraction = [...roundedRows].sort((a, b) => b.fraction - a.fraction);
    let cursor = 0;
    while (total < 100 && byFraction.length) {
      byFraction[cursor % byFraction.length].weight += 1;
      total += 1;
      cursor += 1;
    }
  }

  if (total > 100) {
    const byWeight = [...roundedRows].sort((a, b) => b.weight - a.weight);
    let cursor = 0;
    while (total > 100 && byWeight.length) {
      const row = byWeight[cursor % byWeight.length];
      if (row.weight > 1) {
        row.weight -= 1;
        total -= 1;
      }
      cursor += 1;
      if (cursor > byWeight.length * 100) break;
    }
  }

  return roundedRows.filter((row) => Number(row.weight) > 0);
}

function providerAssetKindForUniverse(asset) {
  const assetClass = typeof asset?.assetClass === 'string' ? asset.assetClass.trim().toLowerCase() : '';
  const text = [asset?.name, asset?.symbol, asset?.type, asset?.sector, asset?.industry]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (assetClass === 'bonds' || assetClass === 'bond') return 'ETF_BOND';
  if (assetClass === 'commodities' || assetClass === 'commodity') return 'ETC';
  if (assetClass === 'cash') return 'ETF_MONEY_MARKET';
  if (asset?.isEtf || /\betf\b|\bucits\b/.test(text)) return 'ETF_EQUITY';
  return 'STOCK';
}

/**
 * Aggiunge all'universo righe provider-resolved per ISIN esterni richiesti in add.
 * Usato dal rebalance guidato/adaptation. Non chiama AI e non salva Mongo.
 */
async function buildProviderResolvedUniverseRowsForAdjustment({
  db,
  adjustmentRequest,
  universe,
  baseCurrency,
  totalAmount,
  traceId,
  resolvePortfolioAssetMap = null,
  getFxRate = defaultGetFxRate,
  logger = null,
}) {
  const constraints = Array.isArray(adjustmentRequest?.isinConstraints) ? adjustmentRequest.isinConstraints : [];
  const normalizedBaseCurrency = normalizeImportedCurrency(baseCurrency);
  const budget = Number(totalAmount);
  if (!constraints.length || !normalizedBaseCurrency || !(budget > 0)) {
    return { rows: [], issues: [] };
  }

  const existingIsins = new Set(
    (Array.isArray(universe) ? universe : []).map((row) => normalizeImportedIsin(row?.i || row?.isin)).filter(Boolean)
  );
  const externalAddIsins = [
    ...new Set(
      constraints
        .filter((item) => item?.action === 'add')
        .map((item) => normalizeImportedIsin(item?.isin))
        .filter((isin) => isin && !existingIsins.has(isin))
    ),
  ];
  if (!externalAddIsins.length) return { rows: [], issues: [] };

  const resolvePortfolioAssetMapFn = resolvePortfolioAssetMap || getDefaultResolvePortfolioAssetMap();
  const assetByIsin = await resolvePortfolioAssetMapFn(externalAddIsins, {
    db,
    validateHistory: true,
    includeFundDetails: true,
    traceId,
  });
  const fxCache = {};
  const rows = [];
  const issues = [];

  for (const isin of externalAddIsins) {
    const asset = assetByIsin.get(isin) || null;
    const missing = Array.isArray(asset?.missing) ? asset.missing : ['symbol', 'profile'];
    const price = Number(asset?.price);
    const priceCcy = normalizeImportedCurrency(asset?.currency);
    const canUse =
      asset?.providerStatus === 'verified' &&
      asset?.symbol &&
      asset?.assetClass &&
      Number.isFinite(price) &&
      price > 0 &&
      priceCcy;

    if (!canUse) {
      issues.push({
        isin,
        symbol: asset?.symbol || null,
        name: asset?.name || null,
        missing: missing.length ? missing : ['assetClass'],
      });
      continue;
    }

    try {
      const fx = await getFxRate(priceCcy, normalizedBaseCurrency, fxCache);
      const oneShareBase = price * fx.rate;
      if (!(oneShareBase > 0)) {
        issues.push({ isin, symbol: asset.symbol, name: asset.name || null, missing: ['price'] });
        continue;
      }

      const minimumWeight = calculateMinimumWholeShareWeight({ oneShareBase, budget });
      rows.push({
        i: isin,
        l: asset.name || asset.symbol || isin,
        k: providerAssetKindForUniverse(asset),
        p: roundMoney(oneShareBase),
        mw: minimumWeight.integerPct,
        mwRaw: minimumWeight.rawPct,
        providerResolved: true,
        source: asset.source || asset.classificationSource || 'provider',
        symbol: asset.symbol,
        assetClass: asset.assetClass,
      });
    } catch (error) {
      issues.push({
        isin,
        symbol: asset?.symbol || null,
        name: asset?.name || null,
        missing: ['fxRate'],
        message: error?.message || String(error),
      });
    }
  }

  if (rows.length && logger && typeof logger.info === 'function') {
    logger.info(
      '[%s] adaptation provider-resolved universe rows=%s',
      traceId || 'rebalance',
      JSON.stringify(rows.map((row) => ({ isin: row.i, symbol: row.symbol, k: row.k, p: row.p, mw: row.mw })))
    );
  }

  return { rows, issues };
}

function getPortfolioTotalAmountFromDoc(doc) {
  const totalFromInput =
    typeof doc?.portfolioInput?.amount === 'number' && Number.isFinite(doc.portfolioInput.amount)
      ? doc.portfolioInput.amount
      : null;
  const totalFromCalc = Array.isArray(doc?.result?.holdings)
    ? doc.result.holdings.reduce((sum, row) => {
        const targetBase = Number(row?.calc?.targetBase);
        return Number.isFinite(targetBase) ? sum + targetBase : sum;
      }, 0)
    : 0;

  return typeof totalFromInput === 'number'
    ? Number(totalFromInput.toFixed(2))
    : totalFromCalc > 0
    ? Number(totalFromCalc.toFixed(2))
    : 0;
}

function getDirectAdaptationCurrentRows(doc, totalAmount) {
  return getDirectAdaptationCurrentRowsService(doc, totalAmount, {
    getHoldingTargetBaseAmount,
  });
}

async function verifyDirectAdaptationProviderData(db, adjustmentRequest, options = {}) {
  return verifyDirectAdaptationProviderDataService(db, adjustmentRequest, {
    ...options,
    getDefaultResolvePortfolioAssetMap,
  });
}

async function buildDirectAdaptationAssetAllocation(options = {}) {
  return buildDirectAdaptationAssetAllocationService({
    ...options,
    getDefaultResolvePortfolioAssetMap,
  });
}

async function buildDirectRebalanceSuggestion(options = {}) {
  return buildDirectRebalanceSuggestionService(options, {
    getAdjustmentConstraintBudgetIssues,
    getDefaultResolvePortfolioAssetMap,
    getHoldingTargetBaseAmount,
    getPortfolioTotalAmountFromDoc,
    getUnchangedExecutionSummary,
    isExecutablePortfolioUnchanged,
    roundMoney,
    unchangedExecutionReason: REBALANCE_UNCHANGED_EXECUTION_REASON,
  });
}

/**
 * Costruisce una proposta AI/guided di rebalance/adaptation.
 * Usato da POST /api/v1/portfolio/rebalance/suggest.
 * Mantiene invariati prompt, AI cache, fallback e draft/apply token.
 */
async function buildGuidedRebalanceSuggestion({
  app,
  db,
  emailNorm,
  doc,
  adjustmentRequest,
  isAdaptationRequest,
  traceId,
  startedAtMs,
  logger = null,
  loadInvestorDefaults,
  loadUserContentLocale,
  getRequiredPortfolioBaseCurrencyFromDoc,
  getRequiredHoldingPriceCurrency,
  daysSinceDate,
  hoursSinceDate,
  normalizeRiskProfileValue,
  sanitizePortfolioInput,
  toInvestorDefaultsForLLM,
  isFxRelatedWeakness,
  isAiProviderError,
  isAiProviderTimeoutError,
  mergeE2ERequestContext,
  getUniverseForLLM,
  getExecutableUniverseForPrompt,
  getMinExecutableRowsForInput,
  portfolioRebalancePrompt,
  generatePortfolioProposalWithWholeShareRetry,
  buildWholeShareAmountIssuePayload,
  buildPortfolioAiFingerprint,
  findFreshAiSnapshot,
  getAdaptationAiUsageStatus,
  serializeAiSnapshotMeta,
  withAiSnapshotMeta,
  createRebalanceApplyTokenPayload,
  saveAiSnapshot,
  resolvePortfolioAssetMap,
  resolveClassicUniverseMembershipFilter,
  shapePromptUniverseForPortfolioConstruction = defaultShapePromptUniverseForPortfolioConstruction,
  getFxRate = defaultGetFxRate,
  universeSetId,
  universeTaxonomyId,
  portfolioEquityArchitecturePolicyMode,
  resolvePolicyMode = defaultResolvePolicyMode,
  onPortfolioShortlistReview,
  guidedAdaptAiTimeoutMs,
  rebalanceAiTimeoutMs,
} = {}) {
  const effectivePolicyMode = resolvePolicyMode(portfolioEquityArchitecturePolicyMode);
  const portfolioId = String(doc._id);
  const investorDefaultsRaw = await loadInvestorDefaults(db, emailNorm);
  const investorDefaults = investorDefaultsRaw && typeof investorDefaultsRaw === 'object' ? investorDefaultsRaw : {};
  const riskProfileResult =
    investorDefaults?.result && typeof investorDefaults.result === 'object' ? investorDefaults.result : investorDefaults;
  const contentLocale = await loadUserContentLocale(db, emailNorm);
  const portfolioAuditContext = createPortfolioAuditContext({
    flow: isAdaptationRequest ? 'portfolio_rebalance_adapt' : 'portfolio_rebalance_suggest',
    traceId,
    userEmail: emailNorm,
    portfolioId,
  });
  await initializePortfolioAudit(portfolioAuditContext, {
    policyMode: effectivePolicyMode,
    contentLocale,
    isAdaptationRequest,
  });
  await writePortfolioAuditJson(portfolioAuditContext, 'input.json', {
    savedPortfolio: doc,
    adjustmentRequest,
    isAdaptationRequest,
  });
  await writePortfolioAuditJson(portfolioAuditContext, 'risk-profile.json', {
    investorDefaults,
    riskProfileResult,
  });

  const auditedServiceResult = async (result, { auditStatus = 'rejected', details = null, persist = true } = {}) => {
    await writePortfolioAuditJson(portfolioAuditContext, 'response.json', result?.body || null);
    if (persist) {
      await writePersistedPortfolioAudit(portfolioAuditContext, db, { _id: doc._id, userEmail: emailNorm });
    }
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

  const adjustmentConflict = isAdaptationRequest ? getAdjustmentConstraintConflictIssue(adjustmentRequest) : null;
  if (adjustmentConflict) {
    return auditedServiceResult({
      status: adjustmentConflict.status,
      body: { traceId, ...adjustmentConflict.payload },
    });
  }

  const contextIssue = getAiReallocationContextIssue({ investorDefaults, portfolioInput: doc.portfolioInput });
  if (contextIssue) {
    return auditedServiceResult({ status: contextIssue.status, body: { ...contextIssue.body, traceId } });
  }

  const aiReallocationContext = buildAiReallocationContextEvidence({ investorDefaults, portfolioInput: doc.portfolioInput });

  const writeCurrentDraft = async (update) => {
    const issue = getAiReallocationDraftIssue({
      investorDefaults: await loadInvestorDefaults(db, emailNorm),
      portfolioInput: doc.portfolioInput,
      draft: { aiReallocationContext },
    });
    if (issue) return { status: issue.status, body: { ...issue.body, traceId, adjustmentRequest } };
    const result = await db.collection('portfolios').updateOne(buildPortfolioContextWriteFilter(doc, emailNorm), update);
    if (result.matchedCount === 0) {
      return {
        status: 409,
        body: {
          error: 'PORTFOLIO_AI_REALLOCATION_REFRESH_REQUIRED',
          message: 'The portfolio changed while the proposal was being prepared. Generate a new proposal.',
          reason: 'portfolio_or_context_changed',
          nextSteps: ['regenerate_ai_reallocation'],
          adjustmentRequest,
          traceId,
        },
      };
    }
    return null;
  };

  const baseCurrency = getRequiredPortfolioBaseCurrencyFromDoc(doc);
  const totalAmount = getPortfolioTotalAmountFromDoc(doc);
  const portfolioAgeDays = daysSinceDate(doc?.createdAt);
  const recentlyCreated = typeof portfolioAgeDays === 'number' ? portfolioAgeDays <= 7 : false;

  const rawHoldings = Array.isArray(doc?.result?.holdings) ? doc.result.holdings : [];
  const structuredProductsGuard = buildStructuredProductsExecutionGuard(rawHoldings);
  const currentWeightValidation = validateHoldingWeightsAgainstAmounts({
    holdings: rawHoldings,
    totalAmount,
    tolerancePct: 0.02,
  });
  if (!currentWeightValidation.valid) {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: 'PORTFOLIO_WEIGHT_AMOUNT_MISMATCH',
        code: 'PORTFOLIO_WEIGHT_AMOUNT_MISMATCH',
        message: 'Current portfolio weights do not reconcile with holding amounts and total capital.',
        details: currentWeightValidation,
      },
    });
  }
  const normalizedHoldings = normalizeWeights01(
    rawHoldings
      .map((h) => ({
        isin: typeof h?.isin === 'string' ? h.isin.trim().toUpperCase() : null,
        symbol:
          typeof h?.symbol === 'string' && h.symbol.trim()
            ? h.symbol.trim().toUpperCase()
            : typeof h?.ticker === 'string' && h.ticker.trim()
            ? h.ticker.trim().toUpperCase()
            : null,
        name: typeof h?.name === 'string' ? h.name.trim() : null,
        weight: readSavedPortfolioWeight(h?.weight ?? h?.allocation ?? h?.weightPct),
        amountBase: readSavedPortfolioAmount(h),
        priceCcy: getOptionalHoldingPriceCurrency(h, getRequiredHoldingPriceCurrency),
        assetClass: typeof h?.assetClass === 'string' && h.assetClass.trim() ? h.assetClass.trim() : null,
        categoryId: typeof h?.categoryId === 'string' && h.categoryId.trim() ? h.categoryId.trim() : null,
        productType: typeof h?.productType === 'string' && h.productType.trim() ? h.productType.trim() : null,
        securityType: typeof h?.securityType === 'string' && h.securityType.trim() ? h.securityType.trim() : null,
        sourceProductType:
          typeof h?.sourceProductType === 'string' && h.sourceProductType.trim() ? h.sourceProductType.trim() : null,
        documentSection:
          typeof h?.documentSection === 'string' && h.documentSection.trim() ? h.documentSection.trim() : null,
        classificationSource:
          typeof h?.classificationSource === 'string' && h.classificationSource.trim()
            ? h.classificationSource.trim()
            : null,
        classificationConfidence:
          typeof h?.classificationConfidence === 'string' && h.classificationConfidence.trim()
            ? h.classificationConfidence.trim()
            : null,
        marketData: h?.marketData && typeof h.marketData === 'object' ? h.marketData : null,
        qty: h?.qty != null && Number.isFinite(Number(h.qty)) ? Number(h.qty) : null,
        calc: h?.calc && typeof h.calc === 'object' ? h.calc : null,
        m: h?.m && typeof h.m === 'object' ? h.m : null,
        price: Number.isFinite(Number(h?.price)) ? Number(h.price) : null,
        providerPrice: Number.isFinite(Number(h?.providerPrice)) ? Number(h.providerPrice) : null,
      }))
      .filter((x) => x.isin),
    (x) => x.weight
  ).map((x) => ({ ...x.item, weight: x.weight }));

  if (!normalizedHoldings.length) {
    return auditedServiceResult({ status: 400, body: { error: 'No valid holdings found for rebalance.' } });
  }

  const macroDoc = await db.collection('macro_reports').findOne(
    {},
    {
      sort: { createdAt: -1 },
      projection: { macroInjection: 1 },
    }
  );

  const isins = normalizedHoldings.map((row) => row.isin);
  const assetByIsin = await resolvePortfolioAssetMap(isins, {
    db,
    holdings: normalizedHoldings,
    validateHistory: false,
    includeFundDetails: true,
    logExternal: false,
    traceId,
  });
  const memberships = await db
    .collection('universe_memberships')
    .find(
      {
        isin: { $in: isins },
        setId: universeSetId,
        taxonomyId: universeTaxonomyId,
        ...(await resolveClassicUniverseMembershipFilter(db)),
      },
      { projection: { isin: 1, categoryId: 1 } }
    )
    .toArray();

  const taxonomyDoc =
    (await findUniverseTaxonomy(db, universeTaxonomyId, { projection: { categories: 1, groups: 1 } })) || {};
  const categoryRows = Array.isArray(taxonomyDoc?.categories) ? taxonomyDoc.categories : [];
  const membershipByIsin = new Map(
    memberships.map((row) => [typeof row?.isin === 'string' ? row.isin.trim().toUpperCase() : '', row])
  );
  const categoryById = new Map(categoryRows.map((row) => [typeof row?.id === 'string' ? row.id.trim() : '', row]));

  const enrichedHoldings = normalizedHoldings.map((holding) => {
    const asset = assetByIsin.get(holding.isin) || null;
    const symbol = holding.symbol || asset?.symbol || null;
    const membership = membershipByIsin.get(holding.isin) || null;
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
      (typeof asset?.categoryId === 'string' && asset.categoryId.trim()) ||
      (typeof holding?.categoryId === 'string' && holding.categoryId.trim()) ||
      null;
    const category = categoryId ? categoryById.get(categoryId) || null : null;
    const assetClass =
      (hasExplicitStructuredProduct && 'structured_products') ||
      (hasVerifiedDocumentClassification && typeof holding.assetClass === 'string' && holding.assetClass.trim()) ||
      (typeof category?.assetClass === 'string' && category.assetClass.trim()) ||
      asset?.assetClass ||
      holding.assetClass ||
      null;
    const priceCcy = holding.priceCcy || getResolvedAssetPriceCurrency(asset) || getCategoryPriceCurrency(category);

    return {
      isin: holding.isin,
      amount: holding.amountBase,
      weight: holding.weight,
      symbol,
      name:
        holding.name ||
        asset?.name ||
        (typeof category?.name === 'string' && category.name.trim() ? category.name.trim() : holding.isin),
      priceCcy,
      exchange: null,
      categoryId,
      assetClass,
      productType: hasExplicitStructuredProduct ? explicitProductType : holding.productType || asset?.type || null,
      securityType: hasExplicitStructuredProduct ? holding.securityType || explicitProductType : null,
      documentSection: hasExplicitStructuredProduct ? holding.documentSection || null : null,
      classificationSource: hasExplicitStructuredProduct
        ? holding.classificationSource || 'document_section'
        : holding.classificationSource || asset?.classificationSource || (category ? 'taxonomy' : null),
      classificationConfidence: hasExplicitStructuredProduct
        ? 'high'
        : holding.classificationConfidence || asset?.classificationConfidence || (category ? 'high' : null),
      marketData: holding.marketData || null,
      qty: holding.qty != null && Number.isFinite(Number(holding.qty)) ? Number(holding.qty) : null,
      calc: holding.calc || null,
      m: holding.m || null,
      price: Number.isFinite(Number(holding.price)) ? Number(holding.price) : null,
      providerPrice: Number.isFinite(Number(holding.providerPrice)) ? Number(holding.providerPrice) : null,
      investmentFactors:
        (category?.investmentFactors && typeof category.investmentFactors === 'object'
          ? category.investmentFactors
          : null) ||
        (asset?.investmentFactors && typeof asset.investmentFactors === 'object' ? asset.investmentFactors : null) ||
        fallbackInvestmentFactorsForCategory(category || { assetClass }),
      macroExposure:
        category?.macroExposure && typeof category.macroExposure === 'object'
          ? category.macroExposure
          : fallbackMacroExposureForCategory(category || { assetClass }),
    };
  });
  const priceCurrencyIssue = buildHoldingPriceCurrencyRequiredPayload(enrichedHoldings, traceId);
  if (priceCurrencyIssue) {
    return auditedServiceResult({
      status: 422,
      body: priceCurrencyIssue,
    });
  }

  const diagnostics = buildImportedPortfolioDiagnostics({
    baseCurrency,
    contentLocale,
    enrichedHoldings,
    invalidRows: [],
    macro: macroDoc?.macroInjection,
  });
  const diagnosisEvidence = buildPortfolioDiagnosisEvidence({
    holdings: enrichedHoldings,
  });
  const adaptationMaxEquityPct = isAdaptationRequest
    ? getGuidedAdaptationMaxEquityPct(adjustmentRequest, diagnostics)
    : null;

  const sourceInput = doc?.portfolioInput && typeof doc.portfolioInput === 'object' ? { ...doc.portfolioInput } : {};
  const trustedConstructionOverride = isUserDirectedAllEquityOverride(sourceInput)
    ? { ...sourceInput.constructionOverride }
    : null;
  const profileRisk = normalizeRiskProfileValue(investorDefaults?.result?.profile?.code) || 'balanced';
  const suggestedRisk = profileRisk;

  const requestedAllEquity =
    isAdaptationRequest &&
    Array.isArray(adjustmentRequest?.objectives) &&
    adjustmentRequest.objectives.includes('all_equity');
  const requestedPreferenceTags = isAdaptationRequest ? getExplicitPreferenceTags(adjustmentRequest) : [];
  const preferenceTagsProvided = isAdaptationRequest && adjustmentRequest?.preferenceTagsProvided === true;
  const sanitizedDerivedPortfolioInput = sanitizePortfolioInput({
    ...sourceInput,
    baseCurrency,
    amount: totalAmount,
    ...(requestedAllEquity ? { riskUsage: 'all_equity' } : {}),
    ...(preferenceTagsProvided ? { preferenceTags: requestedPreferenceTags } : {}),
    risk: suggestedRisk,
  });
  const derivedPortfolioInput =
    trustedConstructionOverride && sanitizedDerivedPortfolioInput.riskUsage === 'all_equity'
      ? { ...sanitizedDerivedPortfolioInput, constructionOverride: trustedConstructionOverride }
      : sanitizedDerivedPortfolioInput;
  const constructionRiskProfileResult = applyUserDirectedAllEquityToRiskProfile(riskProfileResult, derivedPortfolioInput);
  const liquidityAdjustedRiskProfileResult = applyPortfolioLiquidityPolicyToRiskProfile(
    constructionRiskProfileResult,
    derivedPortfolioInput
  );
  const baselineEquityPct = Number(diagnostics?.metrics?.assetAllocation?.equities);
  const standardRebalanceEquityGuardrail =
    !isAdaptationRequest &&
    !hasExplicitEquityIncreaseRequest({
      portfolioInput: derivedPortfolioInput,
      requestedChanges: adjustmentRequest,
    })
      ? applyBaselineEquityIncreaseGuardrail({
          riskProfileResult: liquidityAdjustedRiskProfileResult,
          baselineEquityPct,
          reason: 'standard_rebalance_without_explicit_growth',
          details: { flow: 'rebalance_suggest' },
        })
      : {
          riskProfileResult: liquidityAdjustedRiskProfileResult,
          review: {
            applied: false,
            reason: isAdaptationRequest ? 'guided_adaptation_uses_adaptation_guardrail' : 'explicit_growth_request',
          },
        };
  const effectiveRiskProfileResult = standardRebalanceEquityGuardrail.riskProfileResult;
  const baselineMaxEquityPct = standardRebalanceEquityGuardrail.review?.applied
    ? standardRebalanceEquityGuardrail.review.maxEquityPct
    : null;
  await writePortfolioAuditJson(portfolioAuditContext, 'risk-profile.json', {
    investorDefaults,
    riskProfileResult,
    effectiveRiskProfileResult,
    baselineEquityGuardrail: standardRebalanceEquityGuardrail.review,
  });
  const draftPortfolioInputOverride =
    requestedAllEquity || preferenceTagsProvided
      ? {
          ...(requestedAllEquity ? { riskUsage: 'all_equity' } : {}),
          ...(preferenceTagsProvided ? { preferenceTags: requestedPreferenceTags } : {}),
        }
      : null;
  const allEquityEligibilityIssue = getAllEquityEligibilityIssue(derivedPortfolioInput, effectiveRiskProfileResult);
  if (allEquityEligibilityIssue) {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: allEquityEligibilityIssue.code,
        code: allEquityEligibilityIssue.code,
        message: allEquityEligibilityIssue.message,
        details: allEquityEligibilityIssue.details,
      },
    });
  }

  const universe = await getUniverseForLLM(
    app,
    db,
    {
      setId: 'universe_set_default_v1',
      taxonomyId: universeTaxonomyId,
      compact: true,
    },
    derivedPortfolioInput
  );
  const executableUniverseResult = await getExecutableUniverseForPrompt({
    app,
    universe,
    baseCurrency,
    amount: totalAmount,
    portfolioInput: derivedPortfolioInput,
    traceId,
    contextLabel: isAdaptationRequest ? 'adapt' : 'rebalance',
    logger,
  });
  if (executableUniverseResult.error) {
    return auditedServiceResult({
      status: executableUniverseResult.error.status,
      body: { traceId, ...executableUniverseResult.error.payload },
    });
  }
  const executableUniverse = executableUniverseResult.universe;
  let executableClassificationUniverse = executableUniverse;
  try {
    const classificationUniverse = await getUniverseForLLM(
      app,
      db,
      {
        setId: 'universe_set_default_v1',
        taxonomyId: universeTaxonomyId,
        compact: true,
        includeMembershipMeta: true,
      },
      derivedPortfolioInput
    );
    const executableClassificationUniverseResult = await getExecutableUniverseForPrompt({
      app,
      universe: classificationUniverse,
      baseCurrency,
      amount: totalAmount,
      portfolioInput: derivedPortfolioInput,
      traceId,
      contextLabel: isAdaptationRequest ? 'adapt_classification' : 'rebalance_classification',
      logger,
    });
    if (!executableClassificationUniverseResult.error) {
      executableClassificationUniverse = executableClassificationUniverseResult.universe;
    } else {
      logger?.info?.(
        '[%s] rebalance/construction-universe-classification-fallback=%s',
        traceId,
        JSON.stringify(executableClassificationUniverseResult.error.payload || null)
      );
    }
  } catch (error) {
    logger?.info?.(
      '[%s] rebalance/construction-universe-classification-fallback=%s',
      traceId,
      JSON.stringify({ message: error?.message || String(error) })
    );
  }
  const providerUniverseResult = isAdaptationRequest
    ? await buildProviderResolvedUniverseRowsForAdjustment({
        db,
        adjustmentRequest,
        universe: executableUniverse,
        baseCurrency,
        totalAmount,
        traceId,
        resolvePortfolioAssetMap,
        getFxRate,
        logger,
      })
    : { rows: [], issues: [] };
  if (providerUniverseResult.issues.length) {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: 'ADAPTATION_PROVIDER_UNAVAILABLE',
        message: 'One or more requested external ISINs cannot be used because provider data is incomplete.',
        holdings: providerUniverseResult.issues,
      },
    });
  }
  const adaptationUniverse = providerUniverseResult.rows.length
    ? [...executableUniverse, ...providerUniverseResult.rows]
    : executableUniverse;
  const classificationAdaptationUniverse = providerUniverseResult.rows.length
    ? [...executableClassificationUniverse, ...providerUniverseResult.rows]
    : executableClassificationUniverse;
  const annotatedAdjustmentRequest = await normalizeAdjustmentConstraintAmounts({
    adjustmentRequest: annotateAdjustmentRequestWithUniverse(adjustmentRequest, adaptationUniverse),
    baseCurrency,
  });
  const constraintBudgetIssues = isAdaptationRequest
    ? await getAdjustmentConstraintBudgetIssues({
        adjustmentRequest: annotatedAdjustmentRequest,
        baseCurrency,
      })
    : [];
  if (constraintBudgetIssues.length) {
    return auditedServiceResult({
      status: 422,
      body: buildWholeShareAmountIssuePayload(constraintBudgetIssues, {
        baseCurrency,
        currentAmount: totalAmount,
      }),
    });
  }
  const adjustmentUniverseFilter = isAdaptationRequest
    ? filterUniverseForAdjustmentConstraints(adaptationUniverse, annotatedAdjustmentRequest)
    : { universe: executableUniverse, excludedIsins: [], removedCount: 0 };
  const classificationUniverseFilter = isAdaptationRequest
    ? filterUniverseForAdjustmentConstraints(classificationAdaptationUniverse, annotatedAdjustmentRequest)
    : { universe: executableClassificationUniverse, excludedIsins: [], removedCount: 0 };
  let promptUniverse = adjustmentUniverseFilter.universe;
  const preferenceCandidateMetadata =
    isAdaptationRequest && requestedPreferenceTags.length
      ? await loadPreferenceCandidateMetadata(db, classificationUniverseFilter.universe)
      : new Map();
  const promptClassificationUniverse = withPreferenceThemeIds(
    classificationUniverseFilter.universe,
    preferenceCandidateMetadata
  );
  const minPromptUniverseRows = getMinExecutableRowsForInput(derivedPortfolioInput);
  if (isAdaptationRequest && promptUniverse.length < minPromptUniverseRows) {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: 'ADAPTATION_CONSTRAINTS_TOO_RESTRICTIVE',
        message: 'The requested ISIN removals leave too few executable instruments for this portfolio amount.',
        baseCurrency,
        amount: roundMoney(totalAmount),
        executableCount: promptUniverse.length,
        requiredCount: minPromptUniverseRows,
        excludedIsins: adjustmentUniverseFilter.excludedIsins,
      },
    });
  }
  const constructionUniverseShape = shapePromptUniverseForPortfolioConstruction({
    flow: isAdaptationRequest ? 'rebalance_adapt' : 'rebalance_suggest',
    promptUniverse,
    classificationUniverse: promptClassificationUniverse,
    portfolioInput: derivedPortfolioInput,
    riskProfile: effectiveRiskProfileResult,
    existingHoldings: enrichedHoldings,
    requestedChanges: isAdaptationRequest ? annotatedAdjustmentRequest : adjustmentRequest,
    policyOptions: {
      portfolioAware: true,
      protectExistingHoldings: true,
      pruneNewCandidatesOnly: true,
      protectUserDirectedAdds: true,
      respectUserExcludes: true,
    },
    mode: effectivePolicyMode,
  });
  promptUniverse = constructionUniverseShape.promptUniverse;
  const eligiblePreferencePriorityRows =
    isAdaptationRequest && requestedPreferenceTags.length
      ? buildPreferencePriorityRows({
          candidates: getPromptUniverseCandidates(promptUniverse),
          preferenceTags: requestedPreferenceTags,
          metadataByIsin: preferenceCandidateMetadata,
        })
      : [];
  const preferenceProtectedIsins = Array.from(
    new Set(eligiblePreferencePriorityRows.map((row) => normalizeImportedIsin(row?.isin)).filter(Boolean))
  );
  const finalizationRequestedChanges =
    isAdaptationRequest && preferenceProtectedIsins.length
      ? {
          ...annotatedAdjustmentRequest,
          keepIsins: Array.from(
            new Set([
              ...(Array.isArray(annotatedAdjustmentRequest?.keepIsins)
                ? annotatedAdjustmentRequest.keepIsins.map(normalizeImportedIsin).filter(Boolean)
                : []),
              ...preferenceProtectedIsins,
            ])
          ),
        }
      : isAdaptationRequest
      ? annotatedAdjustmentRequest
      : adjustmentRequest;
  const preparedPromptUniverse = prepareExecutablePromptUniverse({
    promptUniverse,
    classificationUniverse: promptClassificationUniverse,
    portfolioInput: derivedPortfolioInput,
    existingHoldings: enrichedHoldings,
    requestedChanges: isAdaptationRequest ? annotatedAdjustmentRequest : adjustmentRequest,
  });
  const finalizedPromptUniverse = finalizeCompactCandidateUniverseForPromptV1({
    promptUniverse: preparedPromptUniverse.promptUniverse,
    taxonomy: taxonomyDoc,
    portfolioInput: derivedPortfolioInput,
    existingHoldings: enrichedHoldings,
    requestedChanges: finalizationRequestedChanges,
  });
  if (typeof onPortfolioShortlistReview === 'function') {
    onPortfolioShortlistReview(finalizedPromptUniverse.review, {
      flow: isAdaptationRequest ? 'portfolio_rebalance_adapt' : 'portfolio_rebalance_suggest',
      stage: 'prompt',
    });
  }
  promptUniverse = finalizedPromptUniverse.promptUniverse;
  const preferencePriorityRows =
    isAdaptationRequest && requestedPreferenceTags.length
      ? buildPreferencePriorityRows({
          candidates: getPromptUniverseCandidates(promptUniverse),
          preferenceTags: requestedPreferenceTags,
          metadataByIsin: preferenceCandidateMetadata,
        })
      : [];
  const requiresPreferenceAlignmentReview = isAdaptationRequest && requestedPreferenceTags.length > 0;

  if (preparedPromptUniverse.diagnostics.ambiguousMembershipCount > 0) {
    logger?.info?.(
      'portfolio_candidate_membership_ambiguity %s',
      JSON.stringify({
        traceId,
        flow: isAdaptationRequest ? 'rebalance_adapt' : 'rebalance_suggest',
        ...preparedPromptUniverse.diagnostics,
      })
    );
  }

  await writePortfolioAuditJson(portfolioAuditContext, 'derived-input.json', {
    portfolioInput: derivedPortfolioInput,
    baseCurrency,
    totalAmount,
    currentHoldings: enrichedHoldings,
    adjustmentRequest: isAdaptationRequest ? annotatedAdjustmentRequest : adjustmentRequest,
    diagnostics,
    diagnosisEvidence,
  });
  await writePortfolioAuditJson(
    portfolioAuditContext,
    'portfolio-facts-current.json',
    buildPortfolioAuditFacts({
      holdings: enrichedHoldings,
      assetAllocation: diagnostics?.metrics?.assetAllocation,
      baseCurrency,
    })
  );
  await writePortfolioAuditJson(portfolioAuditContext, 'universe.json', {
    setId: universeSetId,
    taxonomyId: universeTaxonomyId,
    policyMode: effectivePolicyMode,
    shapingReview: constructionUniverseShape?.review || null,
    shortlistReview: finalizedPromptUniverse.review,
    membershipDiagnostics: preparedPromptUniverse.diagnostics,
    promptUniverse,
  });

  const adjustmentConstraints = Array.isArray(annotatedAdjustmentRequest?.isinConstraints)
    ? annotatedAdjustmentRequest.isinConstraints
    : [];
  const fingerprintContext = {
    portfolioId,
    contentLocale,
    flow: isAdaptationRequest ? 'rebalance_adapt' : 'rebalance_suggest',
    constructionPolicy: effectiveRiskProfileResult?.constructionPolicy || null,
    requestedKeep: adjustmentConstraints.filter((item) => item?.action === 'keep'),
    requestedExclude: adjustmentConstraints.filter((item) => item?.action === 'exclude'),
    requestedAdd: adjustmentConstraints.filter((item) => item?.action === 'add'),
    adaptationRequest: isAdaptationRequest ? annotatedAdjustmentRequest : null,
    policyMode: effectivePolicyMode,
    rebalanceDecisionPolicy: REBALANCE_EVIDENCE_POLICY_VERSION,
    narrativeVersion: REBALANCE_NARRATIVE_VERSION,
    aiReallocationContext,
    universeSetId: universeSetId || 'universe_set_default_v1',
    taxonomyId: universeTaxonomyId || null,
    universeIsins: Array.isArray(promptUniverse?.candidates) ? promptUniverse.candidates : promptUniverse,
  };
  const portfolioFingerprint = buildPortfolioAiFingerprint(doc, fingerprintContext);
  const snapshotType = isAdaptationRequest ? 'adaptation' : 'rebalance';
  let cachedSnapshot = await findFreshAiSnapshot(db, {
    emailNorm,
    portfolioId,
    type: snapshotType,
    segment: 'suggestion',
    portfolioFingerprint,
  });
  // Copy-only upgrades may reuse the previous cache, but never a different
  // financial request. The legacy key retains all context and universe guards.
  if (!cachedSnapshot) {
    const legacyContext = { ...fingerprintContext };
    delete legacyContext.contentLocale;
    const legacyFingerprint = buildPortfolioAiFingerprint(doc, {
      ...legacyContext,
      narrativeVersion: 'rebalance_narrative_facts_v3',
    });
    if (legacyFingerprint !== portfolioFingerprint) {
      const legacySnapshot = await findFreshAiSnapshot(db, {
        emailNorm,
        portfolioId,
        type: snapshotType,
        segment: 'suggestion',
        portfolioFingerprint: legacyFingerprint,
      });
      // Other cached narrative fields also carry a language; do not return
      // them across locales or guess the language of unlabelled legacy data.
      if (legacySnapshot?.value?.diagnostics?.locale === contentLocale) cachedSnapshot = legacySnapshot;
    }
  }
  let adaptationUsage = isAdaptationRequest
    ? await getAdaptationAiUsageStatus(db, {
        emailNorm,
        portfolioId,
      })
    : null;

  if (!cachedSnapshot && logger && typeof logger.info === 'function') {
    logger.info(
      'portfolio_cache %s',
      JSON.stringify({
        portfolioId,
        flow: isAdaptationRequest ? 'rebalance_adapt' : 'rebalance_suggest',
        cacheHit: false,
        cacheMissReason: 'not_found',
        snapshotSchemaVersion: AI_SNAPSHOT_SCHEMA_VERSION,
        fingerprintMatch: false,
        validationPassed: false,
      })
    );
  }

  if (cachedSnapshot) {
    const cachedValue = cachedSnapshot.value && typeof cachedSnapshot.value === 'object' ? { ...cachedSnapshot.value } : {};
    const cachedNoActionReason = cachedValue?.diagnostics?.reason;
    const cachedDeterministicNoAction =
      cachedValue?.diagnostics?.mode === 'no_action' &&
      [REBALANCE_CLASSIFICATION_EVIDENCE_REASON, REBALANCE_UNCHANGED_EXECUTION_REASON].includes(cachedNoActionReason) &&
      cachedValue?.proposal == null &&
      (!requiresPreferenceAlignmentReview || cachedValue?.preferenceAlignmentReview);

    if (cachedDeterministicNoAction) {
      if (logger && typeof logger.info === 'function') {
        logger.info(
          'portfolio_cache %s',
          JSON.stringify({
            portfolioId,
            flow: isAdaptationRequest ? 'rebalance_adapt' : 'rebalance_suggest',
            cacheHit: true,
            cacheMissReason: null,
            snapshotSchemaVersion: cachedSnapshot.snapshotSchemaVersion,
            fingerprintMatch: true,
            validationPassed: true,
          })
        );
      }
      const draftWriteIssue = await writeCurrentDraft({ $unset: { rebalanceDraft: '' } });
      if (draftWriteIssue) return auditedServiceResult(draftWriteIssue);
      const meta = serializeAiSnapshotMeta(cachedSnapshot, {
        source: 'cache',
        type: snapshotType,
        segment: 'suggestion',
        portfolioFingerprint,
      });
      const cachedResponse = withAiSnapshotMeta(
        {
          ...cachedValue,
          traceId,
          applyToken: null,
        },
        meta
      );
      await writePortfolioAuditJson(portfolioAuditContext, 'final-proposal.json', null);
      await writePortfolioAuditJson(portfolioAuditContext, 'response.json', cachedResponse);
      await writePersistedPortfolioAudit(portfolioAuditContext, db, { _id: doc._id, userEmail: emailNorm });
      await completePortfolioAudit(portfolioAuditContext, {
        status: 'completed_from_cache',
        httpStatus: 200,
        portfolioId,
        details: {
          cacheHit: true,
          aiUsed: false,
          applyRequired: false,
          reason: cachedNoActionReason,
        },
      });
      return {
        status: 200,
        body: cachedResponse,
      };
    }

    const cachedProposal =
      cachedValue.proposal && typeof cachedValue.proposal === 'object'
        ? synchronizeRebalanceProposalNarrative(cachedValue.proposal, {
            currentHoldings: enrichedHoldings,
            currentAllocation: diagnostics?.metrics?.assetAllocation,
            riskProfileResult: investorDefaults.result,
            contentLocale,
            sourceContentLocale:
              cachedValue.proposal.narrativeNormalization?.contentLocale ?? cachedValue.diagnostics?.locale ?? null,
            trustedWarnings: cachedValue.proposal.warnings,
          })
        : null;
    if (cachedProposal) cachedValue.proposal = cachedProposal;
    let cachedMode = null;
    if (isAdaptationRequest && cachedValue?.diagnostics?.mode === 'adaptation') {
      cachedMode = 'adaptation';
    } else if (!isAdaptationRequest && ['maintenance', 'review'].includes(cachedValue?.diagnostics?.mode)) {
      cachedMode = cachedValue.diagnostics.mode;
    }
    let validationPassed = false;
    if (cachedProposal && cachedMode) {
      try {
        assertValidGeneratedPortfolioProposal(cachedProposal, {
          executableUniverse: promptUniverse,
          riskProfileResult: effectiveRiskProfileResult,
          portfolioInput: derivedPortfolioInput,
          allowEnrichedHoldings: true,
          enforceHoldingCount: false,
          adaptationMaxEquityPct,
          baselineMaxEquityPct,
        });
        validationPassed = true;
        if (
          requiresPreferenceAlignmentReview &&
          !cachedProposal?.preferenceAlignmentReview &&
          !cachedValue?.preferenceAlignmentReview
        ) {
          validationPassed = false;
        }
      } catch {
        validationPassed = false;
      }
    }

    if (logger && typeof logger.info === 'function') {
      logger.info(
        'portfolio_cache %s',
        JSON.stringify({
          portfolioId,
          flow: isAdaptationRequest ? 'rebalance_adapt' : 'rebalance_suggest',
          cacheHit: validationPassed,
          cacheMissReason: validationPassed ? null : 'validation_failed',
          snapshotSchemaVersion: cachedSnapshot.snapshotSchemaVersion,
          fingerprintMatch: true,
          validationPassed,
        })
      );
    }

    if (validationPassed) {
      const meta = serializeAiSnapshotMeta(cachedSnapshot, {
        source: 'cache',
        type: snapshotType,
        segment: 'suggestion',
        portfolioFingerprint,
      });
      if (structuredProductsGuard.active) {
        const draftWriteIssue = await writeCurrentDraft({ $unset: { rebalanceDraft: '' } });
        if (draftWriteIssue) return auditedServiceResult(draftWriteIssue);
        const cachedResponse = withAiSnapshotMeta(
          {
            ...cachedValue,
            traceId,
            applyToken: null,
            diagnostics: {
              ...cachedValue.diagnostics,
              executionBlocked: true,
              structuredProductsGuard,
            },
            ...(adaptationUsage ? { adaptationUsage } : {}),
          },
          meta
        );
        await writePortfolioAuditJson(portfolioAuditContext, 'final-proposal.json', cachedProposal);
        return auditedServiceResult(
          { status: 200, body: cachedResponse },
          {
            auditStatus: 'completed_from_cache',
            details: { cacheHit: true, aiUsed: false, applyRequired: false, reason: structuredProductsGuard.reason },
          }
        );
      }
      const cachedUnchangedExecution = isExecutablePortfolioUnchanged({
        currentHoldings: enrichedHoldings,
        proposedHoldings: cachedProposal.holdings,
        currentTotalAmount: totalAmount,
        proposedTotalAmount: totalAmount,
      });
      if (cachedUnchangedExecution) {
        const draftWriteIssue = await writeCurrentDraft({ $unset: { rebalanceDraft: '' } });
        if (draftWriteIssue) return auditedServiceResult(draftWriteIssue);
        const cachedResponse = withAiSnapshotMeta(
          {
            ...cachedValue,
            traceId,
            applyToken: null,
            diagnostics: {
              ...(cachedValue.diagnostics && typeof cachedValue.diagnostics === 'object' ? cachedValue.diagnostics : {}),
              summary: getUnchangedExecutionSummary(contentLocale),
              mode: 'no_action',
              locale: contentLocale === 'en' ? 'en' : 'it',
              noAction: true,
              reason: REBALANCE_UNCHANGED_EXECUTION_REASON,
            },
            proposal: null,
            ...(adaptationUsage ? { adaptationUsage } : {}),
          },
          meta
        );
        await writePortfolioAuditJson(portfolioAuditContext, 'final-proposal.json', null);
        await writePortfolioAuditJson(portfolioAuditContext, 'response.json', cachedResponse);
        await writePersistedPortfolioAudit(portfolioAuditContext, db, { _id: doc._id, userEmail: emailNorm });
        await completePortfolioAudit(portfolioAuditContext, {
          status: 'completed_from_cache',
          httpStatus: 200,
          portfolioId,
          details: {
            cacheHit: true,
            aiUsed: false,
            applyRequired: false,
            reason: REBALANCE_UNCHANGED_EXECUTION_REASON,
          },
        });
        return {
          status: 200,
          body: cachedResponse,
        };
      }
      const tokenPayload = createRebalanceApplyTokenPayload();
      const draftWriteIssue = await writeCurrentDraft({
        $set: {
          rebalanceDraft: {
            tokenHash: tokenPayload.applyTokenHash,
            createdAt: new Date(),
            expiresAt: tokenPayload.applyTokenExpiresAt,
            mode: cachedMode,
            aiReallocationContext,
            traceId,
            proposal: cachedProposal,
            source: isAdaptationRequest ? 'adaptation' : 'ai_snapshot',
            adjustmentRequest: isAdaptationRequest ? cachedValue.adjustmentRequest || annotatedAdjustmentRequest : null,
            ...(adaptationMaxEquityPct !== null ? { adaptationMaxEquityPct } : {}),
            ...(baselineMaxEquityPct !== null ? { baselineMaxEquityPct } : {}),
            ...(draftPortfolioInputOverride ? { portfolioInputOverride: draftPortfolioInputOverride } : {}),
            snapshotId: cachedSnapshot._id,
            validationUniverse: buildRebalanceDraftValidationUniverse(promptUniverse),
          },
        },
      });
      if (draftWriteIssue) return auditedServiceResult(draftWriteIssue);
      const cachedResponse = withAiSnapshotMeta(
        {
          ...cachedValue,
          traceId,
          applyToken: tokenPayload.applyToken,
          ...(adaptationUsage ? { adaptationUsage } : {}),
        },
        meta
      );
      await writePortfolioAuditJson(portfolioAuditContext, 'final-proposal.json', cachedProposal);
      await writePortfolioAuditJson(portfolioAuditContext, 'response.json', cachedResponse);
      await writePersistedPortfolioAudit(portfolioAuditContext, db, { _id: doc._id, userEmail: emailNorm });
      await completePortfolioAudit(portfolioAuditContext, {
        status: 'completed_from_cache',
        httpStatus: 200,
        portfolioId,
        details: { cacheHit: true, aiUsed: false },
      });
      return {
        status: 200,
        body: cachedResponse,
      };
    }
  }

  if (isAdaptationRequest && adaptationUsage?.isAvailable === false) {
    const responseBody = {
      error: 'ADAPTATION_AI_LIMIT_REACHED',
      message: 'The guided modification limit has been reached.',
      traceId,
      adaptationUsage,
    };
    await writePortfolioAuditJson(portfolioAuditContext, 'response.json', responseBody);
    await completePortfolioAudit(portfolioAuditContext, {
      status: 'adaptation_limit_reached',
      httpStatus: 429,
      portfolioId,
      details: {
        aiUsed: false,
        used: adaptationUsage.used,
        limit: adaptationUsage.limit,
        nextAvailableAt: adaptationUsage.nextAvailableAt,
      },
    });
    return {
      status: 429,
      body: responseBody,
    };
  }

  const investorDefaultsForLLM = toInvestorDefaultsForLLM(investorDefaults);
  const investorDefaultsLLM = applyPortfolioLiquidityPolicyToInvestorDefaults(
    {
      ...investorDefaultsForLLM,
      riskProfile: effectiveRiskProfileResult,
    },
    derivedPortfolioInput
  );
  const prompt = portfolioRebalancePrompt({
    portfolioInput: derivedPortfolioInput,
    existingPortfolio: {
      baseCurrency,
      totalAmount,
      holdings: enrichedHoldings.map((holding) => ({
        isin: holding.isin,
        symbol: holding.symbol,
        name: holding.name,
        amount: holding.amount,
        weight: Number((holding.weight * 100).toFixed(2)),
        priceCcy: holding.priceCcy,
        assetClass: holding.assetClass,
      })),
    },
    diagnostics,
    investorDefaults: investorDefaultsLLM,
    universe: promptUniverse,
    macro: macroDoc?.macroInjection,
    contentLocale,
    rebalanceContext: {
      portfolioAgeDays,
      recentlyCreated,
      ...(isAdaptationRequest
        ? {
            mode: 'proposal_adaptation',
            adjustmentRequest: annotatedAdjustmentRequest,
            ...(adaptationMaxEquityPct !== null ? { adaptationMaxEquityPct } : {}),
          }
        : {}),
    },
  });

  if (logger && typeof logger.info === 'function') {
    logger.info(
      '[%s] rebalance/suggest input=%s',
      traceId,
      JSON.stringify({
        portfolioAgeDays,
        recentlyCreated,
        holdingsCount: enrichedHoldings.length,
        isAdaptationRequest,
        candidateCount: getPromptUniverseCandidates(promptUniverse).length,
      })
    );
  }

  const system = 'You are an expert in portfolio diagnostics and rebalance design. Return only JSON.';
  const constructionCandidateUniverse = getPromptUniverseCandidates(promptUniverse);
  const baselineConstructionQualityReview = isAdaptationRequest
    ? reviewEquityConstructionQuality(
        {
          holdings: enrichedHoldings.map((holding) => ({
            ...holding,
            weight: Number((Number(holding.weight || 0) * 100).toFixed(2)),
          })),
        },
        constructionCandidateUniverse,
        { selectedArchitecture: promptUniverse?.architecture || null }
      )
    : null;
  let generated;
  try {
    generated = await mergeE2ERequestContext(
      {
        aiPurpose: isAdaptationRequest ? 'guided_adapt' : 'rebalance_suggest',
        portfolioAuditContext,
      },
      () =>
        generatePortfolioProposalWithWholeShareRetry({
          prompt,
          system,
          baseCurrency,
          budgetBase: totalAmount,
          db,
          traceId,
          executionQualityMode: 'retry',
          aiTimeoutMs: isAdaptationRequest ? guidedAdaptAiTimeoutMs : rebalanceAiTimeoutMs,
          buildValidationRetryPrompt: buildPortfolioValidationRetryPrompt,
          onAiResponse: (aiResponse, meta = {}) => {
            logPortfolioAiEvent(
              logger,
              {
                traceId,
                flow: isAdaptationRequest ? 'portfolio_rebalance_adapt' : 'portfolio_rebalance_suggest',
                provider: 'openai',
                status: 'ai_response',
                aiCallCount: Number(meta.attempt || 1),
                retryCount: meta.retry ? Number(meta.attempt || 1) - 1 : 0,
                retryKind: meta.retryKind || (meta.retry ? 'unknown' : 'initial'),
                validationRetryCount: meta.retry && meta.retryKind === 'validation' ? Number(meta.attempt || 1) - 1 : 0,
                preferenceRetryCount:
                  meta.retry && meta.retryKind === 'preference_alignment' ? Number(meta.attempt || 1) - 1 : 0,
              },
              { response: aiResponse }
            );
          },
          ...(requiresPreferenceAlignmentReview || isAdaptationRequest
            ? {
                evaluateProposalRetryIssues: ({ proposal: candidateProposal }) => [
                  ...buildRequestedAddRetryIssues({
                    proposal: candidateProposal,
                    adjustmentRequest: annotatedAdjustmentRequest,
                    candidateUniverse: constructionCandidateUniverse,
                  }),
                  ...(requiresPreferenceAlignmentReview
                    ? buildPortfolioPreferenceRetryIssues(
                        buildPortfolioPreferenceAlignmentReview({
                          proposal: candidateProposal,
                          priorityRows: preferencePriorityRows,
                          preferenceTags: requestedPreferenceTags,
                        })
                      )
                    : []),
                  ...(isAdaptationRequest
                    ? buildConstructionQualityRetryIssues({
                        baselineReview: baselineConstructionQualityReview,
                        proposal: candidateProposal,
                        candidateUniverse: constructionCandidateUniverse,
                        selectedArchitecture: promptUniverse?.architecture || null,
                      })
                    : []),
                ],
                buildProposalReviewRetryPrompt: buildAdaptationProposalReviewRetryPrompt,
              }
            : {}),
          normalizeProposal: (proposal) => {
            assertValidGeneratedPortfolioProposal(proposal, {
              executableUniverse: promptUniverse,
              riskProfileResult: effectiveRiskProfileResult,
              portfolioInput: derivedPortfolioInput,
              allowEnrichedHoldings: false,
              enforceHoldingCount: false,
              adaptationMaxEquityPct,
              baselineMaxEquityPct,
            });
          },
        })
    );
  } catch (error) {
    if (error?.validationIssue) {
      return auditedServiceResult({
        status: 422,
        body: {
          traceId,
          ...buildPortfolioProposalValidationErrorPayload(error.validationIssue),
        },
      });
    }

    if ((typeof isAiProviderError === 'function' && isAiProviderError(error)) || isAiProposalGenerationError(error)) {
      if (logger && typeof logger.info === 'function') {
        logger.info(
          '[%s] rebalance/suggest AI proposal unavailable=%s',
          traceId,
          JSON.stringify({
            provider: error?.provider || null,
            status: error?.status || null,
            providerCode: error?.providerCode || null,
            providerType: error?.providerType || null,
            message: sanitizeErrorMessage(error?.providerMessage || error?.message || String(error)),
            elapsedMs: Date.now() - startedAtMs,
          })
        );
      }
      await db
        .collection('portfolios')
        .updateOne(buildPortfolioContextWriteFilter(doc, emailNorm), { $unset: { rebalanceDraft: '' } });
      return auditedServiceResult(
        buildRebalanceAiProposalUnavailableResult({
          error,
          traceId,
          isAiProviderTimeoutError,
          isAiProviderError,
        })
      );
    }

    throw error;
  }
  const hasAcceptedExecutionAttempt =
    generated?.accepted === true || generated?.attempts?.some((attempt) => attempt?.accepted === true) || false;
  if (generated?.accepted === false || (Array.isArray(generated?.attempts) && !hasAcceptedExecutionAttempt)) {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: 'PORTFOLIO_EXECUTION_INVALID',
        message:
          'Portfolio proposal was not retained because no execution attempt respected the available capital and execution limits.',
        details: {
          executionIssues: generated.executionIssues || [],
          executionRetryRejection: generated.executionRetryRejection || null,
        },
      },
    });
  }
  let proposal = generated.enrichedProposal || generated.proposal;
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) {
    await db
      .collection('portfolios')
      .updateOne(buildPortfolioContextWriteFilter(doc, emailNorm), { $unset: { rebalanceDraft: '' } });
    return auditedServiceResult(
      buildRebalanceAiProposalUnavailableResult({
        error: new Error('AI did not return a valid rebalance proposal.'),
        traceId,
        isAiProviderTimeoutError,
        isAiProviderError,
      })
    );
  }
  const finalConstructionQualityReview = isAdaptationRequest
    ? reviewEquityConstructionQuality(proposal, constructionCandidateUniverse, {
        selectedArchitecture: promptUniverse?.architecture || null,
      })
    : null;
  const constructionQualityTransition = isAdaptationRequest
    ? compareEquityConstructionQuality(baselineConstructionQualityReview, finalConstructionQualityReview)
    : null;
  await writePortfolioAuditJson(portfolioAuditContext, 'construction-quality-review.json', {
    baseline: baselineConstructionQualityReview,
    final: finalConstructionQualityReview,
    transition: constructionQualityTransition,
  });
  if (constructionQualityTransition?.constructionSignalVerdict === 'worsened') {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: 'PORTFOLIO_CONSTRUCTION_QUALITY_WORSENED',
        message: 'The generated variant was not retained because it increased measurable portfolio overlap.',
        details: {
          adverseSignals: constructionQualityTransition.adverseSignals,
          metricDeltas: constructionQualityTransition.metricDeltas,
        },
      },
    });
  }
  const excludedProposalHoldings = isAdaptationRequest
    ? getProposalExcludedHoldings(proposal, annotatedAdjustmentRequest)
    : [];
  if (excludedProposalHoldings.length) {
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        error: 'ADAPTATION_EXCLUDED_ISIN_SELECTED',
        message: 'The generated variant still contains an ISIN requested for removal.',
        excludedHoldings: excludedProposalHoldings,
      },
    });
  }

  if (generated.wholeShareIssues.length) {
    if (logger && typeof logger.info === 'function') {
      logger.info(
        '[%s] rebalance/suggest whole-share issue=%s',
        traceId,
        JSON.stringify({
          issues: generated.wholeShareIssues.length,
          retryUsed: generated.retryUsed,
        })
      );
    }
    return auditedServiceResult({
      status: 422,
      body: {
        traceId,
        ...buildWholeShareAmountIssuePayload(generated.wholeShareIssues, {
          baseCurrency,
          currentAmount: totalAmount,
        }),
      },
    });
  }

  const proposalRetryAudit = generated?.proposalRetryAudit || {
    version: 1,
    maxProposalAttempts: 2,
    attempted: generated?.retryUsed === true,
    kind: generated?.retryReason || null,
    triggerIssueCodes: [],
    outcome: generated?.retryUsed ? 'completed' : 'not_needed',
    originalProposalRetained: false,
    unresolvedIssueCodes: [],
  };
  let preferenceAlignmentReview = null;
  let preferenceDisclosureWarnings = [];
  if (requiresPreferenceAlignmentReview) {
    preferenceAlignmentReview = buildPortfolioPreferenceAlignmentReview({
      proposal,
      priorityRows: preferencePriorityRows,
      preferenceTags: requestedPreferenceTags,
    });
    if (generated?.proposalRetryAudit?.kind === 'preference_alignment') {
      preferenceAlignmentReview.assessmentMode = 'retry_once_then_disclosure';
      preferenceAlignmentReview.retry = generated.proposalRetryAudit;
    }
    proposal = {
      ...proposal,
      preferenceAlignmentReview,
    };
    const previousWarnings = new Set(
      (Array.isArray(proposal.warnings) ? proposal.warnings : [])
        .map((warning) => (typeof warning === 'string' ? warning.replace(/\s+/g, ' ').trim() : ''))
        .filter(Boolean)
    );
    proposal = addPortfolioPreferenceDisclosureWarnings(proposal, {
      review: preferenceAlignmentReview,
      preferenceTags: requestedPreferenceTags,
      contentLocale,
    });
    preferenceDisclosureWarnings = (Array.isArray(proposal.warnings) ? proposal.warnings : []).filter(
      (warning) => !previousWarnings.has(warning)
    );
  }
  await writePortfolioAuditJson(portfolioAuditContext, 'proposal-retry.json', proposalRetryAudit);
  await writePortfolioAuditJson(portfolioAuditContext, 'preference-alignment-review.json', preferenceAlignmentReview);

  const currentAlloc = diagnostics?.metrics?.assetAllocation || {};
  const nextAlloc =
    proposal?.asset_allocation && typeof proposal.asset_allocation === 'object' ? proposal.asset_allocation : {};
  const allocDelta = getAllocationDelta(currentAlloc, nextAlloc);
  const classificationEvidenceGuard = getStandardRebalanceEvidenceGuard({
    isAdaptationRequest,
    classificationCoveragePct: diagnosisEvidence?.classified_standard_asset_classes_weight_pct,
    allocationDelta: allocDelta,
  });

  const rawWeaknesses = Array.isArray(diagnostics?.weaknesses) ? diagnostics.weaknesses : [];
  const filteredWeaknesses = rawWeaknesses.filter((x) => String(x || '').trim() !== DEFAULT_GENERIC_WEAKNESS);
  const unchangedExecution = isExecutablePortfolioUnchanged({
    currentHoldings: enrichedHoldings,
    proposedHoldings: proposal?.holdings,
    currentTotalAmount: totalAmount,
    proposedTotalAmount: totalAmount,
  });
  const lastAction = typeof doc?.portfolioMeta?.lastAction === 'string' ? doc.portfolioMeta.lastAction.trim() : '';
  const hoursSinceLastPortfolioUpdate = hoursSinceDate(doc?.updatedAt);
  const recentlyRebalanced =
    lastAction === 'rebalance' && typeof hoursSinceLastPortfolioUpdate === 'number' && hoursSinceLastPortfolioUpdate <= 24;
  const onlyFxWeaknesses = filteredWeaknesses.length > 0 && filteredWeaknesses.every((item) => isFxRelatedWeakness(item));
  const noActionStabilityWindow = recentlyRebalanced && onlyFxWeaknesses && allocDelta <= 20;
  const noActionMode =
    unchangedExecution ||
    (!isAdaptationRequest &&
      (classificationEvidenceGuard.active ||
        (allocDelta <= 5 && filteredWeaknesses.length === 0) ||
        noActionStabilityWindow));
  const maintenanceMode = !noActionMode && (recentlyCreated || recentlyRebalanced) && allocDelta <= 15;
  const rebalanceWeaknesses =
    noActionMode || maintenanceMode || (allocDelta <= 10 && filteredWeaknesses.length === 0) ? [] : filteredWeaknesses;
  const rebalanceSummary = unchangedExecution
    ? [getUnchangedExecutionSummary(contentLocale), ...preferenceDisclosureWarnings].filter(Boolean).join(' ')
    : classificationEvidenceGuard.active
    ? getClassificationEvidenceGuardSummary(contentLocale)
    : diagnostics.summary;

  if (maintenanceMode && typeof proposal?.summary_en === 'string') {
    proposal.summary_en = proposal.summary_en.replace(/\bHo applicato\b/gi, 'La proposta applica');
  }
  if (maintenanceMode && typeof proposal?.strategy_en === 'string') {
    proposal.strategy_en = proposal.strategy_en
      .replace(/\bHo mantenuto\b/gi, 'La proposta mantiene')
      .replace(/\bHo prima analizzato[^.]*\.\s*/i, '');
  }
  if (!noActionMode) {
    proposal = synchronizeRebalanceProposalNarrative(proposal, {
      currentHoldings: doc.result?.holdings,
      currentAllocation: currentAlloc,
      riskProfileResult: investorDefaults.result,
      trustedWarnings: preferenceDisclosureWarnings,
      contentLocale,
      sourceContentLocale: contentLocale,
    });
    proposal = addDeterministicPortfolioWarnings(proposal, {
      portfolioInput: derivedPortfolioInput,
      contentLocale,
    });
    proposal = addRequestedAddDisclosureWarnings(proposal, {
      issues: buildRequestedAddRetryIssues({
        proposal,
        adjustmentRequest: annotatedAdjustmentRequest,
        candidateUniverse: constructionCandidateUniverse,
      }),
      contentLocale,
    });
    if (requiresPreferenceAlignmentReview) {
      proposal = addPortfolioPreferenceDisclosureWarnings(proposal, {
        review: preferenceAlignmentReview,
        preferenceTags: requestedPreferenceTags,
        contentLocale,
      });
    }
  }

  if (logger && typeof logger.info === 'function') {
    logger.info(
      '[%s] rebalance/suggest decision=%s',
      traceId,
      JSON.stringify({
        allocDelta: Number(allocDelta.toFixed(4)),
        noActionMode,
        unchangedExecution,
        noActionStabilityWindow,
        classificationEvidenceGuard,
        maintenanceMode,
        filteredWeaknesses: filteredWeaknesses.length,
        onlyFxWeaknesses,
        recentlyRebalanced,
        hoursSinceLastPortfolioUpdate:
          typeof hoursSinceLastPortfolioUpdate === 'number' ? Number(hoursSinceLastPortfolioUpdate.toFixed(4)) : null,
        mode: noActionMode ? 'no_action' : isAdaptationRequest ? 'adaptation' : maintenanceMode ? 'maintenance' : 'review',
        currentAlloc,
        proposedAlloc: nextAlloc,
        elapsedMs: Date.now() - startedAtMs,
      })
    );
  }

  let applyToken = null;
  if (noActionMode || structuredProductsGuard.active) {
    const draftWriteIssue = await writeCurrentDraft({ $unset: { rebalanceDraft: '' } });
    if (draftWriteIssue) return auditedServiceResult(draftWriteIssue);
  } else {
    const tokenPayload = createRebalanceApplyTokenPayload();
    applyToken = tokenPayload.applyToken;
    const draftWriteIssue = await writeCurrentDraft({
      $set: {
        rebalanceDraft: {
          tokenHash: tokenPayload.applyTokenHash,
          createdAt: new Date(),
          expiresAt: tokenPayload.applyTokenExpiresAt,
          mode: isAdaptationRequest ? 'adaptation' : maintenanceMode ? 'maintenance' : 'review',
          source: isAdaptationRequest ? 'adaptation' : 'rebalance',
          aiReallocationContext,
          adjustmentRequest: isAdaptationRequest ? annotatedAdjustmentRequest : null,
          ...(adaptationMaxEquityPct !== null ? { adaptationMaxEquityPct } : {}),
          ...(baselineMaxEquityPct !== null ? { baselineMaxEquityPct } : {}),
          ...(draftPortfolioInputOverride ? { portfolioInputOverride: draftPortfolioInputOverride } : {}),
          traceId,
          proposal,
          validationUniverse: buildRebalanceDraftValidationUniverse(promptUniverse),
        },
      },
    });
    if (draftWriteIssue) return auditedServiceResult(draftWriteIssue);
  }

  logPortfolioAiEvent(
    logger,
    {
      traceId,
      flow: 'portfolio_rebalance',
      provider: 'openai',
      status: 'completed',
      latencyMs: Date.now() - startedAtMs,
      aiCallCount: generated.retryUsed ? 2 : 1,
      retryCount: generated.retryUsed ? 1 : 0,
      retryKind: generated.retryReason || null,
      validationRetryCount: generated.retryReason === 'validation' ? 1 : 0,
      preferenceRetryCount: generated.retryReason === 'preference_alignment' ? 1 : 0,
      holdingsCount: Array.isArray(proposal?.holdings) ? proposal.holdings.length : 0,
      candidateCount: getPromptUniverseCandidates(promptUniverse).length,
    },
    { prompt, proposal }
  );

  const responsePayload = {
    traceId,
    aiReallocationContext,
    applyToken,
    asOf: new Date().toISOString(),
    currentPortfolio: {
      baseCurrency,
      totalAmount,
      holdings: enrichedHoldings.map((holding) => ({
        isin: holding.isin,
        symbol: holding.symbol,
        name: holding.name,
        weight: Number(((holding.amount / totalAmount) * 100).toFixed(6)),
        amountBase: holding.amount,
      })),
    },
    diagnostics: {
      summary: rebalanceSummary,
      weaknesses: rebalanceWeaknesses,
      mode: noActionMode ? 'no_action' : isAdaptationRequest ? 'adaptation' : maintenanceMode ? 'maintenance' : 'review',
      locale: contentLocale === 'en' ? 'en' : 'it',
      portfolioAgeDays,
      noAction: noActionMode,
      ...(unchangedExecution
        ? { reason: REBALANCE_UNCHANGED_EXECUTION_REASON }
        : classificationEvidenceGuard.active
        ? {
            reason: REBALANCE_CLASSIFICATION_EVIDENCE_REASON,
            classificationEvidence: {
              policyVersion: REBALANCE_EVIDENCE_POLICY_VERSION,
              ...classificationEvidenceGuard,
            },
          }
        : {}),
      executionBlocked: structuredProductsGuard.active,
      ...(structuredProductsGuard.active ? { structuredProductsGuard } : {}),
    },
    mode: isAdaptationRequest ? 'adapt' : 'rebalance',
    adjustmentRequest: isAdaptationRequest ? annotatedAdjustmentRequest : null,
    ...(requiresPreferenceAlignmentReview ? { preferenceAlignmentReview } : {}),
    proposal: noActionMode ? null : proposal,
  };

  await writePortfolioAuditJson(portfolioAuditContext, 'validation.json', {
    valid: true,
    retryUsed: generated.retryUsed === true,
    retryKind: generated.retryReason || null,
    proposalRetryAudit,
    preferenceAlignmentReview,
    wholeShareIssues: generated.wholeShareIssues,
    noActionMode,
    unchangedExecution,
    maintenanceMode,
    allocationDelta: Number(allocDelta.toFixed(4)),
    classificationEvidenceGuard: {
      policyVersion: REBALANCE_EVIDENCE_POLICY_VERSION,
      ...classificationEvidenceGuard,
    },
    structuredProductsGuard,
  });
  await writePortfolioAuditJson(
    portfolioAuditContext,
    'portfolio-facts-proposal.json',
    buildPortfolioAuditFacts({
      holdings: proposal?.holdings,
      assetAllocation: proposal?.asset_allocation,
      baseCurrency,
    })
  );
  await writePortfolioAuditJson(portfolioAuditContext, 'final-proposal.json', proposal);
  await writePortfolioAuditJson(portfolioAuditContext, 'response.json', responsePayload);

  const snapshotValue = {
    ...responsePayload,
    applyToken: null,
  };
  const savedSnapshot = await saveAiSnapshot(db, {
    emailNorm,
    portfolioId,
    type: snapshotType,
    segment: 'suggestion',
    portfolioFingerprint,
    value: snapshotValue,
    portfolioUpdatedAt: doc?.updatedAt || null,
    portfolioContextRevision: doc.contextRevision || 0,
    model: null,
  });
  const meta = serializeAiSnapshotMeta(savedSnapshot, {
    source: 'generated',
    type: snapshotType,
    segment: 'suggestion',
    portfolioFingerprint,
  });
  if (isAdaptationRequest) {
    adaptationUsage = await getAdaptationAiUsageStatus(db, {
      emailNorm,
      portfolioId,
    });
  }
  const responseWithUsage = {
    ...responsePayload,
    ...(adaptationUsage ? { adaptationUsage } : {}),
  };
  const responseWithSnapshot = withAiSnapshotMeta(responseWithUsage, meta);

  await writePortfolioAuditJson(portfolioAuditContext, 'response.json', responseWithSnapshot);
  await writePersistedPortfolioAudit(portfolioAuditContext, db, { _id: doc._id, userEmail: emailNorm });
  await completePortfolioAudit(portfolioAuditContext, {
    status: noActionMode ? 'no_action' : 'proposal_ready',
    httpStatus: 200,
    portfolioId,
    details: {
      aiUsed: true,
      applyRequired: !noActionMode,
      ...(unchangedExecution ? { reason: REBALANCE_UNCHANGED_EXECUTION_REASON } : {}),
      snapshotId: savedSnapshot?._id || null,
    },
  });

  return {
    status: 200,
    body: responseWithSnapshot,
  };
}

async function applyRebalanceDraft(options = {}) {
  return applyRebalanceDraftService(options, {
    buildRebalanceApplyValidationUniverse,
    buildStructuredProductsExecutionGuard,
    getPortfolioTotalAmountFromDoc,
  });
}

module.exports = {
  addRequestedAddDisclosureWarnings,
  annotateAdjustmentRequestWithUniverse,
  applyRebalanceDraft,
  buildStructuredProductsExecutionGuard,
  buildDirectAdaptationAssetAllocation,
  buildDirectAdaptationProposal,
  buildDirectAdaptationRows,
  buildDirectRebalanceSuggestion,
  buildGuidedRebalanceSuggestion,
  buildProviderResolvedUniverseRowsForAdjustment,
  buildRequestedAddRetryIssues,
  buildRequestedAddRetryPrompt,
  filterUniverseForAdjustmentConstraints,
  getAdjustmentConstraintBudgetIssues,
  getAdjustmentExcludedIsins,
  getDirectAdaptationCurrentRows,
  getDirectAdaptationRequestIssue,
  getIsinFromUniverseRow,
  getPortfolioTotalAmountFromDoc,
  getProposalExcludedHoldings,
  isExecutablePortfolioUnchanged,
  normalizeDeterministicProposalWeights,
  normalizeAdjustmentConstraintAmounts,
  normalizeAdjustmentRequest,
  readSavedPortfolioWeight,
  verifyDirectAdaptationProviderData,
};
