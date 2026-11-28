/* eslint-disable no-nested-ternary, no-param-reassign */
const {
  buildAiReallocationContextEvidence,
  getAiReallocationContextIssue,
  getAiReallocationDraftIssue,
} = require('./portfolioAiReallocationPolicy.service');
const { portfolioImportPrompt } = require('../prompts/portfolio');
const { deleteStalePortfolioAiSnapshots } = require('./portfolioAiSnapshot.service');
const { getPortfolioLimitStatus, insertPortfolio, portfolioLimitPayload } = require('./portfolioStore.service');
const { getRequiredImportedBaseCurrency, mapCategoryAssetClassToAllocationKey } = require('./portfolioImport.service');
const {
  resolvePolicyMode: defaultResolvePolicyMode,
  shapePromptUniverseForPortfolioConstruction: defaultShapePromptUniverseForPortfolioConstruction,
} = require('./portfolioConstructionUniverseShaper.service');
const { finalizeCompactCandidateUniverseForPromptV1, getPromptUniverseCandidates } = require('./candidateUniverse.service');
const { prepareExecutablePromptUniverse } = require('./portfolioCandidatePriority.service');
const { findUniverseTaxonomy } = require('./universeTaxonomy.service');
const {
  assertValidGeneratedPortfolioProposal,
  buildPortfolioProposalValidationErrorPayload,
  buildPortfolioValidationRetryPrompt,
} = require('./portfolioProposalValidation.service');
const { logPortfolioAiEvent, sanitizeErrorMessage } = require('../utils/portfolioAiLogger');
const { stripPortfolioOperationalData } = require('../utils/portfolioOperationalData');
const {
  completePortfolioAudit,
  createPortfolioAuditContext,
  initializePortfolioAudit,
  writePersistedPortfolioAudit,
  writePortfolioAuditJson,
} = require('../utils/portfolioAuditExport');
const { addDeterministicPortfolioWarnings } = require('./portfolioDeterministicWarnings.service');
const {
  buildPortfolioPolicyAlignmentReview,
  loadPortfolioPolicyAssetMetadata,
} = require('./portfolioPolicyAlignmentReview.service');
const { buildPortfolioImportSourceReview, isUnresolvableSourceHolding } = require('./portfolioImportSourceReview.service');
const {
  addPortfolioPreferenceDisclosureWarnings,
  buildPortfolioPreferenceAlignmentReview,
  buildPortfolioPreferenceRetryIssues,
  buildPortfolioPreferenceRetryPrompt,
  buildPreferencePriorityRows,
  loadPreferenceCandidateMetadata,
} = require('./portfolioPreferenceAlignmentReview.service');
const { buildWholeShareExecutionSummary } = require('./portfolioProposalExecution.service');
const {
  applyPortfolioLiquidityPolicyToInvestorDefaults,
  applyPortfolioLiquidityPolicyToRiskProfile,
} = require('./portfolioLiquidityPolicy.service');
const {
  BASELINE_EQUITY_MAX_INCREASE_PCT,
  applyBaselineEquityIncreaseGuardrail,
  hasExplicitEquityIncreaseRequest,
} = require('./portfolioConstructionPolicy.service');
const {
  applyUserDirectedAllEquityDirective,
  applyUserDirectedAllEquityToRiskProfile,
  getAllEquityCompatibilityIssues,
  isUserDirectedAllEquityOverride,
} = require('./portfolioAllEquityPolicy.service');
const {
  buildImportedAsIsProposalFromReview,
  getImportedTotal,
  normalizeImportedAllocationForResult,
  validateAndNormalizeImportedAsIsHoldings,
} = require('./portfolioImportAsIs.service');
const {
  importedKindToAssetBucket,
  normalizeImportProposalNarrative,
  rebuildImportedProposalAllocation,
  refreshImportedProposalSummaryAllocation,
} = require('./portfolioImportProposalPresentation.service');

function serviceResult(status, body) {
  return { status, body };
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

function getImportRequestedChanges(requestPayload) {
  const requestedChanges =
    requestPayload?.requestedChanges && typeof requestPayload.requestedChanges === 'object'
      ? requestPayload.requestedChanges
      : {};

  return {
    ...requestedChanges,
    ...(Array.isArray(requestPayload?.isinConstraints) ? { isinConstraints: requestPayload.isinConstraints } : {}),
  };
}

function getImportReviewPortfolioInput(review) {
  const candidates = [
    review?.request?.portfolioInput,
    review?.response?.portfolioInput,
    review?.portfolioInput,
    review?.request?.context?.portfolioInput,
  ];

  return candidates.find((value) => value && typeof value === 'object' && !Array.isArray(value)) || {};
}

function buildDerivedImportPortfolioInput({ review, baseCurrency, amount, sanitizePortfolioInput }) {
  const reviewPortfolioInput = getImportReviewPortfolioInput(review);
  const importPortfolioInput = { ...reviewPortfolioInput };
  delete importPortfolioInput.risk;

  return sanitizePortfolioInput({
    ...importPortfolioInput,
    baseCurrency,
    amount,
  });
}

async function buildImportImprovedValidationUniverse({
  app,
  db,
  taxonomyId,
  baseCurrency,
  amount,
  portfolioInput,
  traceId,
  logger,
  getUniverseForLLM,
  getExecutableUniverseForPrompt,
  riskProfileResult,
  existingHoldings,
  requestedChanges,
  shapePromptUniverseForPortfolioConstruction,
  policyMode,
}) {
  const universe = await getUniverseForLLM(
    app,
    db,
    {
      setId: 'universe_set_default_v1',
      taxonomyId,
      compact: true,
    },
    portfolioInput
  );
  const executableResult = await getExecutableUniverseForPrompt({
    app,
    universe,
    baseCurrency,
    amount,
    portfolioInput,
    traceId,
    contextLabel: 'import_accept_validation',
    logger,
  });
  if (executableResult?.error) return executableResult;

  let executableClassificationUniverse = executableResult.universe;
  try {
    const classificationUniverse = await getUniverseForLLM(
      app,
      db,
      {
        setId: 'universe_set_default_v1',
        taxonomyId,
        compact: true,
        includeMembershipMeta: true,
      },
      portfolioInput
    );
    const executableClassificationResult = await getExecutableUniverseForPrompt({
      app,
      universe: classificationUniverse,
      baseCurrency,
      amount,
      portfolioInput,
      traceId,
      contextLabel: 'import_accept_validation_classification',
      logger,
    });
    if (!executableClassificationResult?.error) {
      executableClassificationUniverse = executableClassificationResult.universe;
    }
  } catch (error) {
    logger?.info?.(
      '[%s] import/accept-validation-classification-fallback=%s',
      traceId,
      JSON.stringify({ message: sanitizeErrorMessage(error) })
    );
  }

  const shapeResult = shapePromptUniverseForPortfolioConstruction({
    flow: 'import_improved',
    promptUniverse: executableResult?.universe,
    classificationUniverse: executableClassificationUniverse,
    portfolioInput,
    riskProfile: riskProfileResult,
    existingHoldings,
    requestedChanges,
    policyOptions: {
      portfolioAware: true,
      protectExistingHoldings: true,
      pruneNewCandidatesOnly: true,
    },
    mode: policyMode,
  });
  const shapedExecutableUniverse = shapeResult?.review?.applied
    ? shapeResult.promptUniverse || executableResult.universe
    : executableResult.universe;
  const preparedValidationUniverse = prepareExecutablePromptUniverse({
    promptUniverse: shapedExecutableUniverse,
    classificationUniverse: executableClassificationUniverse,
    portfolioInput,
    existingHoldings,
    requestedChanges,
  });
  const taxonomy = (await findUniverseTaxonomy(db, taxonomyId, { projection: { categories: 1, groups: 1 } })) || {
    categories: [],
  };
  const finalizedValidationUniverse = finalizeCompactCandidateUniverseForPromptV1({
    promptUniverse: preparedValidationUniverse.promptUniverse,
    taxonomy,
    portfolioInput,
    existingHoldings,
    requestedChanges,
  });

  return {
    ...executableResult,
    universe: finalizedValidationUniverse.promptUniverse,
    shapingReview: shapeResult.review,
    shortlistReview: finalizedValidationUniverse.review,
    membershipDiagnostics: preparedValidationUniverse.diagnostics,
  };
}

function getRiskProfileResult(investorDefaults) {
  return investorDefaults?.result && typeof investorDefaults.result === 'object' ? investorDefaults.result : null;
}

const IMPORT_CONSTRUCTION_CONTEXT_FIELDS = Object.freeze(['objective', 'horizonBucket', 'riskUsage']);

function hasCompleteImportConstructionContext(portfolioInput) {
  return IMPORT_CONSTRUCTION_CONTEXT_FIELDS.every(
    (field) => typeof portfolioInput?.[field] === 'string' && portfolioInput[field].trim()
  );
}

function readImportedBaselineNumber(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function getImportedBaselineEquityPct(diagnostics, importedHoldings, importedTotal) {
  const value = readImportedBaselineNumber(diagnostics?.metrics?.assetAllocation?.equities);
  if (value !== null && value <= 100) return value;

  const holdings = (Array.isArray(importedHoldings) ? importedHoldings : []).filter(
    (holding) => !isUnresolvableSourceHolding(holding)
  );
  if (!holdings.length) return null;
  const buckets = holdings.map((holding) => mapCategoryAssetClassToAllocationKey(holding?.assetClass, holding?.categoryId));
  if (buckets.some((bucket) => !bucket)) return null;

  // Analyze returns amounts in the import base currency and rounded percentage weights.
  // Prefer those amounts; never derive the baseline from the improved proposal.
  const amounts = holdings.map(
    (holding) => readImportedBaselineNumber(holding?.amountBase) ?? readImportedBaselineNumber(holding?.amount)
  );
  const amountTotal = amounts.reduce((sum, amount) => sum + (amount ?? 0), 0);
  if (!Number.isFinite(amountTotal)) return null;
  const expectedTotal = readImportedBaselineNumber(importedTotal);
  let values = amounts;
  let total = amountTotal;
  if (amounts.some((amount) => amount === null) || !(amountTotal > 0)) {
    values = holdings.map((holding) => readImportedBaselineNumber(holding?.weight));
    if (values.some((weight) => weight === null)) return null;
    total = values.reduce((sum, weight) => sum + weight, 0);
    const fractionScale = Math.abs(total - 1) <= 0.001;
    const percentScale = Math.abs(total - 100) <= Math.max(0.01, holdings.length * 0.005 + 1e-8);
    if (!fractionScale && !percentScale) return null;
  } else if (
    expectedTotal !== null &&
    Math.abs(amountTotal - expectedTotal) > Math.max(0.01, holdings.length * 0.005 + 1e-8)
  ) {
    return null;
  }
  const equityValue = values.reduce((sum, amount, index) => sum + (buckets[index] === 'equities' ? amount : 0), 0);
  return (equityValue / total) * 100;
}

function applyImportBaselineEquityGuardrail({
  riskProfileResult,
  portfolioInput,
  diagnostics,
  requestedChanges,
  importedHoldings,
  importedTotal,
}) {
  if (isUserDirectedAllEquityOverride(portfolioInput)) {
    return { riskProfileResult, review: { applied: false, reason: 'user_directed_all_equity' } };
  }
  const constructionContextComplete = hasCompleteImportConstructionContext(portfolioInput);
  if (
    constructionContextComplete &&
    hasExplicitEquityIncreaseRequest({
      portfolioInput,
      requestedChanges,
    })
  ) {
    return { riskProfileResult, review: { applied: false, reason: 'explicit_growth_request' } };
  }

  const baselineEquityPct = getImportedBaselineEquityPct(diagnostics, importedHoldings, importedTotal);
  if (baselineEquityPct === null) {
    return {
      riskProfileResult,
      review: { applied: false, reason: 'baseline_equity_unavailable' },
      error: {
        statusCode: 400,
        code: 'PORTFOLIO_IMPORT_BASELINE_UNAVAILABLE',
        message: 'The imported equity allocation is unavailable. Analyze the original holdings again before improving them.',
      },
    };
  }
  return applyBaselineEquityIncreaseGuardrail({
    riskProfileResult,
    // The imported composition is a constraint even before a questionnaire exists.
    // This adds a policy limit only; it does not invent or persist an investor profile.
    allowMissingProfile: true,
    baselineEquityPct,
    maxIncreasePct: constructionContextComplete ? BASELINE_EQUITY_MAX_INCREASE_PCT : 0,
    reason: constructionContextComplete ? 'no_explicit_growth_request' : 'incomplete_construction_context',
    details: {
      flow: 'import_improved',
      constructionContextComplete,
      missingFields: IMPORT_CONSTRUCTION_CONTEXT_FIELDS.filter(
        (field) => typeof portfolioInput?.[field] !== 'string' || !portfolioInput[field].trim()
      ),
    },
  });
}

function enforceImportedProposalCashFloor(proposal) {
  // Legacy compatibility hook: request-level liquidity policy now controls strategic cash.
  return proposal;
}

/**
 * Genera la variante import improved usando le stesse dipendenze della route.
 * Non conosce req/res e non salva portfolio.
 */
async function generateImportedProposalFromReview({
  app,
  db,
  emailNorm,
  review,
  portfolioConstructionDirective = null,
  traceId,
  taxonomyId,
  loadInvestorDefaults,
  loadUserContentLocale,
  sanitizePortfolioInput,
  getUniverseForLLM,
  getExecutableUniverseForPrompt,
  toInvestorDefaultsForLLM,
  mergeE2ERequestContext,
  generatePortfolioProposalWithWholeShareRetry,
  shapePromptUniverseForPortfolioConstruction = defaultShapePromptUniverseForPortfolioConstruction,
  portfolioEquityArchitecturePolicyMode,
  resolvePolicyMode = defaultResolvePolicyMode,
  portfolioAuditContext = null,
  onPortfolioShortlistReview,
  logger,
}) {
  const effectivePolicyMode = resolvePolicyMode(portfolioEquityArchitecturePolicyMode);
  const requestPayload = review?.request && typeof review.request === 'object' ? review.request : {};
  const responsePayload = review?.response && typeof review.response === 'object' ? review.response : {};
  const importedPortfolioRaw =
    responsePayload?.importedPortfolio && typeof responsePayload.importedPortfolio === 'object'
      ? responsePayload.importedPortfolio
      : {};
  const diagnostics =
    responsePayload?.diagnostics && typeof responsePayload.diagnostics === 'object' ? responsePayload.diagnostics : {};

  const investorDefaultsRaw = await loadInvestorDefaults(db, emailNorm);
  const investorDefaults = investorDefaultsRaw && typeof investorDefaultsRaw === 'object' ? investorDefaultsRaw : {};
  const contextIssue = getAiReallocationContextIssue({
    investorDefaults,
    portfolioInput: getImportReviewPortfolioInput(review),
  });
  if (contextIssue) {
    return {
      error: {
        statusCode: contextIssue.status,
        code: contextIssue.body.error,
        message: contextIssue.body.message,
        details: { missingFields: contextIssue.body.missingFields, nextSteps: contextIssue.body.nextSteps },
      },
    };
  }
  const contentLocale = await loadUserContentLocale(db, emailNorm);
  const baseCurrency = getRequiredImportedBaseCurrency(requestPayload);

  const sourceHoldings = Array.isArray(importedPortfolioRaw?.holdings) ? importedPortfolioRaw.holdings : [];
  const importedHoldings = sourceHoldings.filter((holding) => !isUnresolvableSourceHolding(holding));
  const ignoredUnresolvableHoldings = sourceHoldings.length - importedHoldings.length;
  const importedTotal = ignoredUnresolvableHoldings
    ? importedHoldings.reduce((sum, holding) => {
        const amount = Number(holding?.amount);
        return Number.isFinite(amount) && amount > 0 ? sum + amount : sum;
      }, 0)
    : getImportedTotal({ importedPortfolioRaw, requestPayload });

  const derivedPortfolioInputRaw = buildDerivedImportPortfolioInput({
    review,
    baseCurrency,
    amount: importedTotal,
    sanitizePortfolioInput,
  });
  const directiveResult = applyUserDirectedAllEquityDirective(derivedPortfolioInputRaw, portfolioConstructionDirective, {
    source: 'import',
  });
  if (directiveResult.issue) {
    return {
      error: {
        statusCode: 400,
        code: directiveResult.issue.code,
        message: directiveResult.issue.message,
      },
    };
  }
  const derivedPortfolioInput = directiveResult.portfolioInput;
  await writePortfolioAuditJson(portfolioAuditContext, 'derived-input.json', {
    portfolioInput: derivedPortfolioInput,
    baseCurrency,
    importedTotal,
    importedHoldings,
    requestedChanges: getImportRequestedChanges(requestPayload),
  });

  const requestedChanges = getImportRequestedChanges(requestPayload);
  const storedRiskProfileResult = getRiskProfileResult(investorDefaults);
  const constructionRiskProfileResult = applyUserDirectedAllEquityToRiskProfile(
    storedRiskProfileResult,
    derivedPortfolioInput
  );
  const liquidityAdjustedRiskProfileResult = applyPortfolioLiquidityPolicyToRiskProfile(
    constructionRiskProfileResult,
    derivedPortfolioInput
  );
  const importBaselineEquityGuardrail = applyImportBaselineEquityGuardrail({
    riskProfileResult: liquidityAdjustedRiskProfileResult,
    portfolioInput: derivedPortfolioInput,
    diagnostics,
    requestedChanges,
    importedHoldings,
    importedTotal,
  });
  const { riskProfileResult } = importBaselineEquityGuardrail;
  await writePortfolioAuditJson(portfolioAuditContext, 'risk-profile.json', {
    investorDefaults,
    riskProfileResult,
    importBaselineEquityGuardrail: importBaselineEquityGuardrail.review,
    ...(directiveResult.applied
      ? {
          constructionOverride: derivedPortfolioInput.constructionOverride,
          compatibilityIssues: getAllEquityCompatibilityIssues(derivedPortfolioInput, storedRiskProfileResult),
        }
      : {}),
  });
  if (importBaselineEquityGuardrail.error) return { error: importBaselineEquityGuardrail.error };

  const macroDoc = await db.collection('macro_reports').findOne(
    {},
    {
      sort: { createdAt: -1 },
      projection: {
        macroInjection: 1,
      },
    }
  );

  const universe = await getUniverseForLLM(
    app,
    db,
    {
      setId: 'universe_set_default_v1',
      taxonomyId,
      compact: true,
    },
    derivedPortfolioInput
  );
  const executableUniverseResult = await getExecutableUniverseForPrompt({
    app,
    universe,
    baseCurrency,
    amount: importedTotal,
    portfolioInput: derivedPortfolioInput,
    traceId,
    contextLabel: 'import_improved',
    logger,
  });
  if (executableUniverseResult.error) {
    return {
      error: {
        statusCode: executableUniverseResult.error.status,
        code: executableUniverseResult.error.payload.error,
        message: executableUniverseResult.error.payload.message,
      },
    };
  }
  const executableUniverse = executableUniverseResult.universe;
  let executableClassificationUniverse = executableUniverse;
  try {
    const classificationUniverse = await getUniverseForLLM(
      app,
      db,
      {
        setId: 'universe_set_default_v1',
        taxonomyId,
        compact: true,
        includeMembershipMeta: true,
      },
      derivedPortfolioInput
    );
    const executableClassificationUniverseResult = await getExecutableUniverseForPrompt({
      app,
      universe: classificationUniverse,
      baseCurrency,
      amount: importedTotal,
      portfolioInput: derivedPortfolioInput,
      traceId,
      contextLabel: 'import_improved_classification',
      logger,
    });
    if (!executableClassificationUniverseResult.error) {
      executableClassificationUniverse = executableClassificationUniverseResult.universe;
    } else {
      logger?.info?.(
        '[%s] import/construction-universe-classification-fallback=%s',
        traceId,
        JSON.stringify(executableClassificationUniverseResult.error.payload || null)
      );
    }
  } catch (error) {
    logger?.info?.(
      '[%s] import/construction-universe-classification-fallback=%s',
      traceId,
      JSON.stringify({ message: error?.message || String(error) })
    );
  }
  const constructionUniverseShapeResult = shapePromptUniverseForPortfolioConstruction({
    flow: 'import_improved',
    promptUniverse: executableUniverse,
    classificationUniverse: executableClassificationUniverse,
    portfolioInput: derivedPortfolioInput,
    riskProfile: riskProfileResult,
    existingHoldings: importedHoldings,
    requestedChanges,
    policyOptions: {
      portfolioAware: true,
      protectExistingHoldings: true,
      pruneNewCandidatesOnly: true,
    },
    mode: effectivePolicyMode,
  });
  const shapedExecutableUniverse = constructionUniverseShapeResult?.review?.applied
    ? constructionUniverseShapeResult.promptUniverse || executableUniverse
    : executableUniverse;
  const preparedPromptUniverse = prepareExecutablePromptUniverse({
    promptUniverse: shapedExecutableUniverse,
    classificationUniverse: executableClassificationUniverse,
    portfolioInput: derivedPortfolioInput,
    existingHoldings: importedHoldings,
    requestedChanges,
  });
  const taxonomy = (await findUniverseTaxonomy(db, taxonomyId, { projection: { categories: 1, groups: 1 } })) || {
    categories: [],
  };
  const finalizedPromptUniverse = finalizeCompactCandidateUniverseForPromptV1({
    promptUniverse: preparedPromptUniverse.promptUniverse,
    taxonomy,
    portfolioInput: derivedPortfolioInput,
    existingHoldings: importedHoldings,
    requestedChanges,
  });
  if (typeof onPortfolioShortlistReview === 'function') {
    onPortfolioShortlistReview(finalizedPromptUniverse.review, {
      flow: 'portfolio_import',
      stage: 'prompt',
    });
  }
  const executableUniverseForPrompt = finalizedPromptUniverse.promptUniverse;
  await writePortfolioAuditJson(portfolioAuditContext, 'universe.json', {
    setId: 'universe_set_default_v1',
    taxonomyId,
    policyMode: effectivePolicyMode,
    shapingReview: constructionUniverseShapeResult?.review || null,
    shortlistReview: finalizedPromptUniverse.review,
    membershipDiagnostics: preparedPromptUniverse.diagnostics,
    promptUniverse: executableUniverseForPrompt,
  });

  if (preparedPromptUniverse.diagnostics.ambiguousMembershipCount > 0) {
    logger?.info?.(
      'portfolio_candidate_membership_ambiguity %s',
      JSON.stringify({
        traceId,
        flow: 'import_improved',
        ...preparedPromptUniverse.diagnostics,
      })
    );
  }

  logger.info(
    '[%s] import/construction-universe-shaper=%s',
    traceId,
    JSON.stringify(constructionUniverseShapeResult?.review || null)
  );

  const investorDefaultsForLLM = toInvestorDefaultsForLLM(investorDefaults);
  const investorDefaultsLLM = applyPortfolioLiquidityPolicyToInvestorDefaults(
    {
      ...investorDefaultsForLLM,
      riskProfile: riskProfileResult,
    },
    derivedPortfolioInput
  );
  const prompt = portfolioImportPrompt({
    portfolioInput: derivedPortfolioInput,
    existingPortfolio: {
      baseCurrency,
      totalAmount: importedTotal,
      holdings: importedHoldings.map((holding) => ({
        isin: holding?.isin || null,
        symbol: holding?.symbol || null,
        name: holding?.name || null,
        amount: typeof holding?.amount === 'number' ? holding.amount : null,
        weight: typeof holding?.weight === 'number' ? holding.weight : null,
        priceCcy: holding?.priceCcy || null,
        assetClass: holding?.assetClass || null,
      })),
    },
    diagnostics,
    investorDefaults: investorDefaultsLLM,
    universe: executableUniverseForPrompt,
    macro: macroDoc?.macroInjection,
    contentLocale,
    requestedChanges,
  });
  logPortfolioAiEvent(
    logger,
    {
      traceId,
      flow: 'portfolio_import',
      provider: 'openai',
      status: 'prompt_ready',
      holdingsCount: importedHoldings.length,
      candidateCount: getPromptUniverseCandidates(executableUniverseForPrompt).length,
    },
    { prompt }
  );

  const system =
    'You are an expert in portfolio onboarding, portfolio diagnostics, and high-level allocation redesign. Return only JSON.';
  const preferenceCandidates = getPromptUniverseCandidates(executableUniverseForPrompt);
  const preferenceMetadata = await loadPreferenceCandidateMetadata(db, preferenceCandidates);
  const preferencePriorityRows = buildPreferencePriorityRows({
    candidates: preferenceCandidates,
    preferenceTags: derivedPortfolioInput?.preferenceTags,
    metadataByIsin: preferenceMetadata,
  });
  let generated;
  try {
    generated = await mergeE2ERequestContext({ aiPurpose: 'import_improved', portfolioAuditContext }, () =>
      generatePortfolioProposalWithWholeShareRetry({
        prompt,
        system,
        baseCurrency,
        budgetBase: importedTotal,
        db,
        traceId,
        onAiResponse: (aiResponse, meta = {}) => {
          const attemptLabel = meta.retry ? `RETRY_${meta.attempt}` : `ATTEMPT_${meta.attempt || 1}`;
          logPortfolioAiEvent(
            logger,
            {
              traceId,
              flow: 'portfolio_import',
              provider: 'openai',
              status: 'ai_response',
              aiCallCount: Number(meta.attempt || 1),
              retryCount: meta.retry ? Number(meta.attempt || 1) - 1 : 0,
              retryKind: meta.retryKind || (meta.retry ? 'unknown' : 'initial'),
              validationRetryCount: meta.retry && meta.retryKind === 'validation' ? Number(meta.attempt || 1) - 1 : 0,
              preferenceRetryCount:
                meta.retry && meta.retryKind === 'preference_alignment' ? Number(meta.attempt || 1) - 1 : 0,
            },
            { attempt: attemptLabel, response: aiResponse }
          );
        },
        buildValidationRetryPrompt: buildPortfolioValidationRetryPrompt,
        evaluateProposalRetryIssues: ({ proposal }) =>
          buildPortfolioPreferenceRetryIssues(
            buildPortfolioPreferenceAlignmentReview({
              proposal,
              priorityRows: preferencePriorityRows,
              preferenceTags: derivedPortfolioInput?.preferenceTags,
            })
          ),
        buildProposalReviewRetryPrompt: buildPortfolioPreferenceRetryPrompt,
        executionQualityMode: 'retry',
        normalizeProposal: (proposal) => {
          normalizeImportProposalNarrative(proposal, contentLocale);
          enforceImportedProposalCashFloor(proposal);
          assertValidGeneratedPortfolioProposal(proposal, {
            executableUniverse: executableUniverseForPrompt,
            riskProfileResult,
            portfolioInput: derivedPortfolioInput,
            allowEnrichedHoldings: false,
            enforceHoldingCount: false,
          });
        },
      })
    );
  } catch (error) {
    if (error?.validationIssue) {
      const payload = buildPortfolioProposalValidationErrorPayload(error.validationIssue);
      return {
        error: {
          ...payload,
          statusCode: 422,
        },
      };
    }
    if (isAiProviderError(error)) {
      const timeout = isAiProviderTimeoutError(error);
      logPortfolioAiEvent(logger, {
        traceId,
        flow: 'portfolio_import',
        provider: error.provider || 'openai',
        status: error.status || 'failed',
        errorCode: error.code || error.providerCode || null,
        errorType: error.providerType || error.name || (timeout ? 'timeout' : 'provider_error'),
        retryCount: Number(error.aiProviderRetryCount || 0),
        message: sanitizeErrorMessage(error.providerMessage || error.message || String(error)),
      });
      return {
        error: {
          code: timeout ? 'AI_PROVIDER_TIMEOUT' : 'AI_PROVIDER_UNAVAILABLE',
          message: timeout
            ? 'AI provider timed out while generating the imported portfolio proposal.'
            : 'AI provider is temporarily unavailable while generating the imported portfolio proposal.',
          statusCode: 503,
          details: {
            provider: error.provider || null,
            providerCode: error.providerCode || null,
            providerType: error.providerType || null,
            timeout,
            aiProviderRetryCount: Number(error.aiProviderRetryCount || 0),
          },
        },
      };
    }
    throw error;
  }
  const hasAcceptedExecutionAttempt =
    generated?.accepted === true || generated?.attempts?.some((attempt) => attempt?.accepted === true) || false;
  if (generated?.accepted === false || (Array.isArray(generated?.attempts) && !hasAcceptedExecutionAttempt)) {
    return {
      error: {
        code: 'PORTFOLIO_EXECUTION_INVALID',
        message:
          'Portfolio was not saved because no execution attempt respected the available capital and execution limits.',
        statusCode: 422,
        details: {
          executionIssues: generated.executionIssues || [],
          executionRetryRejection: generated.executionRetryRejection || null,
        },
      },
    };
  }
  const { proposal } = generated;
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

  proposal.preferenceAlignmentReview = buildPortfolioPreferenceAlignmentReview({
    proposal,
    priorityRows: preferencePriorityRows,
    preferenceTags: derivedPortfolioInput?.preferenceTags,
  });
  if (generated?.proposalRetryAudit?.kind === 'preference_alignment') {
    proposal.preferenceAlignmentReview.assessmentMode = 'retry_once_then_disclosure';
    proposal.preferenceAlignmentReview.retry = generated.proposalRetryAudit;
  }
  const proposalWithPreferenceWarnings = addPortfolioPreferenceDisclosureWarnings(proposal, {
    review: proposal.preferenceAlignmentReview,
    preferenceTags: derivedPortfolioInput?.preferenceTags,
    contentLocale,
  });
  proposal.warnings = proposalWithPreferenceWarnings.warnings;
  await writePortfolioAuditJson(portfolioAuditContext, 'proposal-retry.json', proposalRetryAudit);
  await writePortfolioAuditJson(
    portfolioAuditContext,
    'preference-alignment-review.json',
    proposal.preferenceAlignmentReview
  );

  logPortfolioAiEvent(logger, {
    traceId,
    flow: 'portfolio_import',
    provider: 'openai',
    status: 'completed',
    aiCallCount: generated.retryUsed ? 2 : 1,
    retryCount: generated.retryUsed ? 1 : 0,
    retryKind: generated.retryReason || null,
    validationRetryCount: generated.retryReason === 'validation' ? 1 : 0,
    preferenceRetryCount: generated.retryReason === 'preference_alignment' ? 1 : 0,
    holdingsCount: Array.isArray(proposal.holdings) ? proposal.holdings.length : 0,
  });

  return proposal;
}

/**
 * Costruisce e salva il portfolio importato a partire da una review gia' analizzata.
 * Usato da POST /api/v1/portfolio/import/accept.
 * Mantiene invariati mode as_imported e unmatt_improved.
 */
async function acceptImportedPortfolio({
  app,
  db,
  emailNorm,
  review,
  portfolioMeta,
  acceptMode,
  portfolioConstructionDirective = null,
  traceId,
  taxonomyId = 'universe_taxonomy_v2_1',
  logger,
  loadInvestorDefaults,
  loadUserContentLocale,
  sanitizePortfolioInput,
  getPortfolioInputQualityIssue,
  toInvestorDefaultsForLLM,
  getUniverseForLLM,
  getExecutableUniverseForPrompt,
  mergeE2ERequestContext,
  generatePortfolioProposalWithWholeShareRetry,
  shapePromptUniverseForPortfolioConstruction = defaultShapePromptUniverseForPortfolioConstruction,
  portfolioEquityArchitecturePolicyMode,
  resolvePolicyMode = defaultResolvePolicyMode,
  onPortfolioShortlistReview,
  enrichProposalHoldings,
  resolvePortfolioOperationalAssetMap,
  getEodFxRate,
  getWholeShareAmountIssueHoldings,
  buildWholeShareAmountIssuePayload,
  getIncompleteEnrichedHoldings,
}) {
  if (acceptMode === 'as_imported' && portfolioConstructionDirective !== null) {
    return serviceResult(400, {
      error: 'PORTFOLIO_ALL_EQUITY_IMPORT_MODE_INCOMPATIBLE',
      message: 'The all-equity construction directive requires generating a new portfolio proposal.',
    });
  }
  const requestPayload = review.request && typeof review.request === 'object' ? review.request : {};
  const responsePayload = review.response && typeof review.response === 'object' ? review.response : {};
  const portfolioAuditContext = createPortfolioAuditContext({
    flow: acceptMode === 'as_imported' ? 'portfolio_import_as_imported' : 'portfolio_import_improved',
    traceId,
    userEmail: emailNorm,
  });
  await initializePortfolioAudit(portfolioAuditContext, {
    acceptMode,
    importMethod: portfolioMeta?.importMethod || null,
  });
  await writePortfolioAuditJson(portfolioAuditContext, 'input.json', {
    acceptMode,
    review,
    portfolioMeta,
  });
  const auditedServiceResult = async (status, body, details = null) => {
    await completePortfolioAudit(portfolioAuditContext, {
      status: status >= 400 ? 'failed' : 'completed',
      httpStatus: status,
      details:
        details ||
        (body && typeof body === 'object'
          ? {
              error: body.error || null,
              code: body.code || null,
              message: body.message || null,
            }
          : null),
    });
    return serviceResult(status, body);
  };
  let proposalRaw =
    responsePayload.proposal && typeof responsePayload.proposal === 'object' ? responsePayload.proposal : null;
  let aiGeneratedDuringAccept = false;
  let asImportedRiskProfileResult = null;
  let importImprovedValidationReview = null;
  let importImprovedContextEvidence = null;

  logger.info(
    '[%s] import/accept request=%s',
    traceId,
    JSON.stringify({
      flow: 'portfolio_import_accept',
      status: 'started',
      acceptMode,
      hasProposalInReview: Boolean(proposalRaw),
      holdingsCount: Array.isArray(requestPayload?.holdings) ? requestPayload.holdings.length : 0,
    })
  );

  const limitStatus = await getPortfolioLimitStatus(db, emailNorm);
  if (limitStatus.portfolioLimitReached) {
    const status = limitStatus.premiumRequired ? 403 : 409;
    return auditedServiceResult(status, portfolioLimitPayload(limitStatus));
  }

  if (acceptMode !== 'as_imported') {
    const investorDefaults = await loadInvestorDefaults(db, emailNorm);
    const contextIssue = getAiReallocationContextIssue({
      investorDefaults,
      portfolioInput: getImportReviewPortfolioInput(review),
    });
    if (contextIssue) {
      return auditedServiceResult(contextIssue.status, { ...contextIssue.body, traceId });
    }
    importImprovedContextEvidence = buildAiReallocationContextEvidence({
      investorDefaults,
      portfolioInput: getImportReviewPortfolioInput(review),
    });
  }

  const contentLocale = await loadUserContentLocale(db, emailNorm);

  if (acceptMode === 'as_imported') {
    proposalRaw = buildImportedAsIsProposalFromReview({ review, contentLocale });
    const investorDefaults = (await loadInvestorDefaults(db, emailNorm)) || {};
    asImportedRiskProfileResult = getRiskProfileResult(investorDefaults);
    await writePortfolioAuditJson(portfolioAuditContext, 'risk-profile.json', {
      used: false,
      reason: 'as_imported preserves submitted holdings without AI portfolio construction',
      investorDefaults,
      riskProfileResult: asImportedRiskProfileResult,
    });
    await writePortfolioAuditJson(portfolioAuditContext, 'universe.json', {
      used: false,
      reason: 'as_imported does not load the AI candidate universe',
    });
  } else {
    // The review travels through the browser and is not an authenticated AI
    // snapshot. In particular, its proposal cannot prove which questionnaire or
    // objectives produced it. An explicit improved acceptance regenerates from
    // the current profile and review instead of trusting client-cached output.
    await writePortfolioAuditJson(portfolioAuditContext, 'review-proposal-reuse.json', {
      reused: false,
      supplied: Boolean(proposalRaw),
      reason: proposalRaw ? 'client_review_has_no_server_bound_context_evidence' : 'no_review_proposal',
    });
    aiGeneratedDuringAccept = true;
    proposalRaw = await generateImportedProposalFromReview({
      app,
      db,
      emailNorm,
      review,
      portfolioConstructionDirective,
      traceId,
      taxonomyId,
      loadInvestorDefaults,
      loadUserContentLocale,
      sanitizePortfolioInput,
      getUniverseForLLM,
      getExecutableUniverseForPrompt,
      toInvestorDefaultsForLLM,
      mergeE2ERequestContext,
      generatePortfolioProposalWithWholeShareRetry,
      shapePromptUniverseForPortfolioConstruction,
      portfolioEquityArchitecturePolicyMode,
      resolvePolicyMode,
      portfolioAuditContext,
      onPortfolioShortlistReview,
      logger,
    });
  }

  if (!proposalRaw || proposalRaw.error) {
    const status = proposalRaw?.error?.statusCode || 400;
    const body = {
      error: proposalRaw?.error?.code || 'Missing valid imported proposal.',
      message: proposalRaw?.error?.message || 'Missing valid imported proposal.',
      details: proposalRaw?.error?.details || undefined,
    };
    await writePortfolioAuditJson(portfolioAuditContext, 'validation.json', {
      acceptMode,
      valid: false,
      stage: 'proposal_generation',
      issue: body,
    });
    return auditedServiceResult(status, body);
  }

  const baseCurrency = getRequiredImportedBaseCurrency(requestPayload);
  const importedPortfolioRaw =
    responsePayload?.importedPortfolio && typeof responsePayload.importedPortfolio === 'object'
      ? responsePayload.importedPortfolio
      : {};
  const importedTotal = getImportedTotal({ importedPortfolioRaw, requestPayload });

  const sanitizedInputRaw = buildDerivedImportPortfolioInput({
    review,
    baseCurrency,
    amount: importedTotal,
    sanitizePortfolioInput,
  });
  const directiveResult = applyUserDirectedAllEquityDirective(sanitizedInputRaw, portfolioConstructionDirective, {
    source: 'import',
  });
  if (directiveResult.issue) {
    return auditedServiceResult(400, {
      error: directiveResult.issue.code,
      message: directiveResult.issue.message,
    });
  }
  const sanitizedInput = directiveResult.portfolioInput;
  await writePortfolioAuditJson(portfolioAuditContext, 'portfolio-input.json', {
    receivedPortfolioInput: getImportReviewPortfolioInput(review),
    sanitizedPortfolioInput: sanitizedInput,
    amountSource: 'import',
    baseCurrencySource: 'import',
  });
  const inputQualityIssue = getPortfolioInputQualityIssue(sanitizedInput);
  if (inputQualityIssue) {
    return auditedServiceResult(400, {
      error: inputQualityIssue.code,
      message: inputQualityIssue.message,
    });
  }

  let importImprovedRiskProfileResult = null;
  if (acceptMode !== 'as_imported') {
    const investorDefaultsRaw = await loadInvestorDefaults(db, emailNorm);
    const investorDefaults = investorDefaultsRaw && typeof investorDefaultsRaw === 'object' ? investorDefaultsRaw : {};
    const storedRiskProfileResult = getRiskProfileResult(investorDefaults);
    const constructionRiskProfileResult = applyUserDirectedAllEquityToRiskProfile(storedRiskProfileResult, sanitizedInput);
    const importBaselineEquityGuardrail = applyImportBaselineEquityGuardrail({
      riskProfileResult: applyPortfolioLiquidityPolicyToRiskProfile(constructionRiskProfileResult, sanitizedInput),
      portfolioInput: sanitizedInput,
      diagnostics: responsePayload?.diagnostics,
      requestedChanges: getImportRequestedChanges(requestPayload),
      importedHoldings: importedPortfolioRaw.holdings,
      importedTotal,
    });
    importImprovedRiskProfileResult = importBaselineEquityGuardrail.riskProfileResult;
    await writePortfolioAuditJson(portfolioAuditContext, 'import-baseline-equity-guardrail.json', {
      ...importBaselineEquityGuardrail.review,
      ...(directiveResult.applied
        ? {
            constructionOverride: sanitizedInput.constructionOverride,
            compatibilityIssues: getAllEquityCompatibilityIssues(sanitizedInput, storedRiskProfileResult),
          }
        : {}),
    });
    if (importBaselineEquityGuardrail.error) {
      return auditedServiceResult(400, {
        error: importBaselineEquityGuardrail.error.code,
        message: importBaselineEquityGuardrail.error.message,
      });
    }
  }

  const allowedImportMethods = new Set(['manual_isin', 'generic_file', 'csv', 'pdf']);
  const safePortfolioMeta = {
    origin: 'imported',
    importMethod:
      portfolioMeta && allowedImportMethods.has(portfolioMeta.importMethod) ? portfolioMeta.importMethod : 'manual_isin',
    importMode: acceptMode,
    ...(portfolioMeta && typeof portfolioMeta.importSourceFile === 'string' && portfolioMeta.importSourceFile.trim()
      ? { importSourceFile: portfolioMeta.importSourceFile.trim() }
      : {}),
  };

  const budgetBase = Number(sanitizedInput.amount);
  // Import reviews can come from the client. Re-resolve their operational data by ISIN,
  // retaining the submitted composition and document metadata without trusting cached quotes.
  const proposalForEnrichment = stripPortfolioOperationalData(proposalRaw);
  const parsed = await enrichProposalHoldings(proposalForEnrichment, {
    baseCurrency,
    budgetBase,
    useFallbackSymbol: false,
    db,
    traceId,
    ...(typeof resolvePortfolioOperationalAssetMap === 'function'
      ? { resolvePortfolioAssetMap: resolvePortfolioOperationalAssetMap }
      : {}),
    ...(typeof getEodFxRate === 'function' ? { getFxRate: getEodFxRate } : {}),
  });

  const wholeShareAmountIssues = getWholeShareAmountIssueHoldings(parsed.holdings, {
    baseCurrency,
    currentAmount: budgetBase,
  });
  if (wholeShareAmountIssues.length) {
    const body = {
      ...buildWholeShareAmountIssuePayload(wholeShareAmountIssues, {
        baseCurrency,
        currentAmount: budgetBase,
      }),
    };
    await writePortfolioAuditJson(portfolioAuditContext, 'validation.json', {
      acceptMode,
      valid: false,
      wholeShareAmountIssues,
      incompleteHoldings: [],
    });
    return auditedServiceResult(422, body);
  }

  const incompleteHoldings = getIncompleteEnrichedHoldings(parsed.holdings);
  if (incompleteHoldings.length) {
    const body = {
      error: 'PORTFOLIO_ENRICHMENT_INCOMPLETE',
      message: 'Portfolio was not saved because one or more selected instruments could not be fully priced and converted.',
      holdings: incompleteHoldings,
    };
    await writePortfolioAuditJson(portfolioAuditContext, 'validation.json', {
      acceptMode,
      valid: false,
      wholeShareAmountIssues: [],
      incompleteHoldings,
    });
    return auditedServiceResult(422, body);
  }

  if (acceptMode !== 'as_imported') {
    const riskProfileResult = importImprovedRiskProfileResult;
    const executableUniverseResult = await buildImportImprovedValidationUniverse({
      app,
      db,
      taxonomyId,
      baseCurrency,
      amount: importedTotal,
      portfolioInput: sanitizedInput,
      traceId,
      logger,
      getUniverseForLLM,
      getExecutableUniverseForPrompt,
      riskProfileResult,
      existingHoldings: Array.isArray(importedPortfolioRaw?.holdings) ? importedPortfolioRaw.holdings : [],
      requestedChanges: getImportRequestedChanges(requestPayload),
      shapePromptUniverseForPortfolioConstruction,
      policyMode: resolvePolicyMode(portfolioEquityArchitecturePolicyMode),
    });

    if (executableUniverseResult.error) {
      const status = executableUniverseResult.error.status || 422;
      return auditedServiceResult(status, executableUniverseResult.error.payload);
    }
    importImprovedValidationReview = executableUniverseResult.shortlistReview || null;

    try {
      assertValidGeneratedPortfolioProposal(parsed, {
        executableUniverse: executableUniverseResult.universe,
        riskProfileResult,
        portfolioInput: sanitizedInput,
        allowEnrichedHoldings: true,
        enforceHoldingCount: false,
      });
    } catch (error) {
      if (error?.validationIssue) {
        const body = buildPortfolioProposalValidationErrorPayload(error.validationIssue);
        await writePortfolioAuditJson(portfolioAuditContext, 'validation.json', {
          acceptMode,
          valid: false,
          issue: error.validationIssue,
        });
        return auditedServiceResult(422, body);
      }
      throw error;
    }
  }

  if (acceptMode === 'as_imported') {
    const finalHoldingsValidation = validateAndNormalizeImportedAsIsHoldings(parsed.holdings);
    if (finalHoldingsValidation.error) {
      const body = {
        error: finalHoldingsValidation.error.code,
        message: finalHoldingsValidation.error.message,
        details: finalHoldingsValidation.error.details,
      };
      await writePortfolioAuditJson(portfolioAuditContext, 'validation.json', {
        acceptMode,
        valid: false,
        issue: finalHoldingsValidation.error,
      });
      return auditedServiceResult(finalHoldingsValidation.error.statusCode, body);
    }
    parsed.holdings = finalHoldingsValidation.holdings;
  }

  parsed.execution = buildWholeShareExecutionSummary(parsed, {
    capitalBase: budgetBase,
    baseCurrency,
  });

  const proposalWithDeterministicWarnings = addDeterministicPortfolioWarnings(parsed, {
    portfolioInput: sanitizedInput,
    contentLocale,
  });
  parsed.warnings = proposalWithDeterministicWarnings.warnings;

  if (acceptMode === 'as_imported') {
    const assetMetadataByIsin = await loadPortfolioPolicyAssetMetadata(db, parsed.holdings);
    parsed.policyAlignmentReview = buildPortfolioPolicyAlignmentReview({
      proposal: parsed,
      riskProfileResult: asImportedRiskProfileResult,
      portfolioInput: sanitizedInput,
      assetMetadataByIsin,
    });
    await writePortfolioAuditJson(portfolioAuditContext, 'policy-alignment-review.json', parsed.policyAlignmentReview);
  } else {
    parsed.sourceImportReview = buildPortfolioImportSourceReview({
      importedPortfolio: importedPortfolioRaw,
      proposal: parsed,
      shortlistReview: importImprovedValidationReview,
      requestedChanges: getImportRequestedChanges(requestPayload),
    });
    await writePortfolioAuditJson(portfolioAuditContext, 'source-import-review.json', parsed.sourceImportReview);
  }

  const pricingFallbacks = (Array.isArray(parsed?.holdings) ? parsed.holdings : [])
    .filter((holding) => holding?.marketData?.priceFallbackUsed === true)
    .map((holding) => ({
      isin: typeof holding?.isin === 'string' ? holding.isin : null,
      symbol: typeof holding?.symbol === 'string' ? holding.symbol : null,
      source: holding?.marketData?.priceSource || null,
      asOf: holding?.marketData?.priceAsOf || null,
    }));

  if (acceptMode !== 'as_imported') {
    const changedContextIssue = getAiReallocationDraftIssue({
      investorDefaults: await loadInvestorDefaults(db, emailNorm),
      portfolioInput: getImportReviewPortfolioInput(review),
      draft: { aiReallocationContext: importImprovedContextEvidence },
    });
    if (changedContextIssue)
      return auditedServiceResult(changedContextIssue.status, { ...changedContextIssue.body, traceId });
  }

  await writePortfolioAuditJson(portfolioAuditContext, 'validation.json', {
    acceptMode,
    valid: true,
    holdingsCount: Array.isArray(parsed?.holdings) ? parsed.holdings.length : 0,
    wholeShareAmountIssues,
    incompleteHoldings,
    execution: parsed.execution,
    pricingFallbacks,
  });
  await writePortfolioAuditJson(portfolioAuditContext, 'final-proposal.json', parsed);

  const now = new Date();
  const saveResult = await insertPortfolio(db, {
    emailNorm,
    portfolioInput: sanitizedInput,
    portfolioMeta: safePortfolioMeta,
    result: parsed,
    now,
  });
  if (!saveResult.ok) {
    const status = saveResult.statusCode || 409;
    return auditedServiceResult(status, saveResult.body || portfolioLimitPayload(saveResult.status));
  }
  const cleanupResult = await deleteStalePortfolioAiSnapshots(db, {
    emailNorm,
    portfolioDoc: {
      _id: saveResult.insertedId,
      portfolioInput: sanitizedInput,
      result: parsed,
    },
  });
  if (cleanupResult.deletedCount) {
    logger.info('[%s] import/accept removed stale AI snapshots deleted=%d', traceId, cleanupResult.deletedCount);
  }

  await writePersistedPortfolioAudit(portfolioAuditContext, db, {
    _id: saveResult.insertedId,
    userEmail: emailNorm,
  });
  await completePortfolioAudit(portfolioAuditContext, {
    status: 'completed',
    httpStatus: 200,
    portfolioId: saveResult.insertedId,
    details: {
      acceptMode,
      aiUsed: aiGeneratedDuringAccept,
      proposalProvidedInReview: acceptMode !== 'as_imported' && !aiGeneratedDuringAccept,
      policyAlignmentStatus: parsed.policyAlignmentReview?.status || null,
      sourceImportReviewStatus: parsed.sourceImportReview?.status || null,
      preferenceAlignmentStatus: parsed.preferenceAlignmentReview?.status || null,
    },
  });

  return serviceResult(200, {
    portfolioId: String(saveResult.insertedId),
    result: parsed,
    portfolioCount: saveResult.status.portfolioCount,
    portfolioLimit: saveResult.status.portfolioLimit,
    portfolioLimitReached: saveResult.status.portfolioLimitReached,
    premiumRequired: saveResult.status.premiumRequired,
  });
}

module.exports = {
  acceptImportedPortfolio,
  applyImportBaselineEquityGuardrail,
  buildImportedAsIsProposalFromReview,
  enforceImportedProposalCashFloor,
  generateImportedProposalFromReview,
  importedKindToAssetBucket,
  normalizeImportProposalNarrative,
  normalizeImportedAllocationForResult,
  rebuildImportedProposalAllocation,
  refreshImportedProposalSummaryAllocation,
  validateAndNormalizeImportedAsIsHoldings,
};
