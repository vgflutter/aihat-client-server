/* eslint-disable no-await-in-loop, no-restricted-syntax */
const { getEffectivePortfolioHoldingRangeForInput } = require('../utils/portfolioHoldingRange');
const {
  buildCandidateUniverseForPromptV1: defaultBuildCandidateUniverseForPromptV1,
  finalizeCandidateUniverseForPromptV1: defaultFinalizeCandidateUniverseForPromptV1,
  loadCandidateUniverseSourceData: defaultLoadCandidateUniverseSourceData,
  logCandidateUniverseV1: defaultLogCandidateUniverseV1,
} = require('./candidateUniverse.service');
const {
  resolvePolicyMode: defaultResolvePolicyMode,
  shapePromptUniverseForPortfolioConstruction: defaultShapePromptUniverseForPortfolioConstruction,
} = require('./portfolioConstructionUniverseShaper.service');
const { normalizePortfolioIsin: normalizeImportedIsin } = require('../utils/portfolioIsin');
const {
  buildPortfolioValidationRetryPrompt,
  createProposalValidationIssue,
  validateCreatePortfolioProposal,
  validateGeneratedPortfolioProposal,
} = require('./portfolioProposalValidation.service');
const { logPortfolioAiEvent, sanitizeErrorMessage } = require('../utils/portfolioAiLogger');
const {
  completePortfolioAudit,
  createPortfolioAuditContext,
  initializePortfolioAudit,
  writePersistedPortfolioAudit,
  writePortfolioAuditWholeShareAllocation,
  writePortfolioAuditJson,
} = require('../utils/portfolioAuditExport');
const { findPortfolioFeasibility: defaultFindPortfolioFeasibility } = require('./portfolioFeasibility.service');
const { addDeterministicPortfolioWarnings } = require('./portfolioDeterministicWarnings.service');
const {
  addPortfolioPreferenceDisclosureWarnings,
  buildPortfolioPreferenceAlignmentReview,
  buildPortfolioPreferenceRetryIssues,
  buildPortfolioPreferenceRetryPrompt,
  expandPreferencePriorityAuditRows,
} = require('./portfolioPreferenceAlignmentReview.service');
const {
  applyPortfolioLiquidityPolicyToInvestorDefaults,
  applyPortfolioLiquidityPolicyToRiskProfile,
  resolvePortfolioLiquidityPolicy,
} = require('./portfolioLiquidityPolicy.service');
const {
  getEodFxRate: defaultGetEodFxRate,
  resolvePortfolioOperationalAssetMap: defaultResolvePortfolioOperationalAssetMap,
} = require('../utils/portfolioOperationalPricing');
const {
  applyUserDirectedAllEquityDirective,
  applyUserDirectedAllEquityToRiskProfile,
  getAllEquityCompatibilityIssues,
} = require('./portfolioAllEquityPolicy.service');

function serviceResult(status, body) {
  return { status, body };
}

function sanitizeCreatePortfolioMeta(portfolioMeta) {
  const allowedImportMethods = new Set(['manual_isin', 'generic_file', 'csv', 'pdf']);
  return portfolioMeta && typeof portfolioMeta === 'object'
    ? {
        ...(portfolioMeta.origin === 'imported' ? { origin: 'imported' } : {}),
        ...(allowedImportMethods.has(portfolioMeta.importMethod) ? { importMethod: portfolioMeta.importMethod } : {}),
      }
    : null;
}

function buildPricingUniverseRows(sourceData) {
  const assets = Array.isArray(sourceData?.universeAssets) ? sourceData.universeAssets : [];
  return assets
    .map((asset) => ({
      i: normalizeImportedIsin(asset?.isin || asset?._id || asset?.i),
      k: asset?.k,
      l: asset?.l || asset?.label || asset?.name,
      d: asset?.d || asset?.description,
      x: asset?.x,
      yield: asset?.yield || asset?.y,
      quoteCurrency: asset?.quoteCurrency || asset?.qc,
      hedged: asset?.hedged === true || asset?.h === true,
      hedgeTo: asset?.hedgeTo || asset?.ht,
      provider: asset?.provider,
    }))
    .filter((row) => row.i && row.k && row.l);
}

function buildPricesByIsin(executableUniverse) {
  return new Map(
    (Array.isArray(executableUniverse) ? executableUniverse : [])
      .map((row) => [
        normalizeImportedIsin(row?.i || row?.isin),
        {
          p: row?.p,
          mw: row?.mw,
          mwRaw: row?.mwRaw,
        },
      ])
      .filter(([isin]) => isin)
  );
}

function normalizeClientFacingText(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function isClientFacingOperationalWarning(value) {
  const warning = normalizeClientFacingText(value);
  if (!warning) return false;
  return !/\b(k|cat|qc|h|ht|x|mw)\s*=|ETF_EQ|ETF_BD|ETF_CM|ETF_MM|CASH_|EQ_|BD_|CM_/i.test(warning);
}

function normalizeAppendableYieldPreference(value) {
  if (typeof value !== 'string') return 'dont_know';
  const normalized = value.trim().toLowerCase();
  if (normalized === 'distribution' || normalized === 'distributing') return 'distribution';
  if (normalized === 'accumulation' || normalized === 'accumulating') return 'accumulation';
  if (!normalized || normalized === 'auto' || normalized === 'unknown' || normalized === 'dont_know') return 'dont_know';
  return 'dont_know';
}

function isUnspecifiedYieldPreferenceWarning(value) {
  const warning = normalizeClientFacingText(value).toLowerCase();
  if (!warning) return false;

  const mentionsMissing = /non specificat[ao]|non fornit[ao]|non indicat[ao]/i.test(warning);
  if (!mentionsMissing) return false;

  const mentionsYieldPair = /distribuzione\s*\/\s*accumulazione|distribuzione\s+o\s+accumulazione/i.test(warning);
  const mentionsYieldTerms = /\bdistribuzione\b|\baccumulazione\b/i.test(warning);
  return mentionsYieldPair || (warning.includes('preferenza') && mentionsYieldTerms);
}

function isExplicitYieldPreferencePartiallyUnmetWarning(value) {
  const warning = normalizeClientFacingText(value).toLowerCase();
  if (!warning) return false;
  const mentionsYield = /\bdistribuz|\baccumul|\bdistribution|\bdistributing|\baccumulation|\baccumulating/i.test(warning);
  const mentionsPartialMismatch =
    /non tutt|solo in parte|parzial|non (?:è|e|può|puo|possono) (?:quindi )?(?:essere )?(?:pienamente )?(?:soddisfatt|rispett)|not all|partially|cannot be fully|cannot fully/i.test(
      warning
    );
  return mentionsYield && mentionsPartialMismatch;
}

function filterWarningsForClient(proposal, portfolioInput) {
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) return [];
  if (!Array.isArray(proposal.warnings) || !proposal.warnings.length) return [];

  const yieldPreference = normalizeAppendableYieldPreference(portfolioInput?.yieldPreference);
  const yieldPreferenceUnspecified = yieldPreference === 'dont_know';
  const visibleText = normalizeClientFacingText(
    [proposal.strategy_en, proposal.summary_en, proposal.description_en].filter(Boolean).join(' ')
  ).toLowerCase();
  const selectedWarnings = [];
  const seenWarnings = new Set();

  for (const item of proposal.warnings) {
    const warning = normalizeClientFacingText(item);
    const normalizedWarning = warning.toLowerCase();
    if (!warning || seenWarnings.has(normalizedWarning)) continue;
    seenWarnings.add(normalizedWarning);
    if (!isClientFacingOperationalWarning(warning)) continue;
    if (yieldPreferenceUnspecified && isUnspecifiedYieldPreferenceWarning(warning)) continue;
    const explicitYieldPreferenceMismatch =
      !yieldPreferenceUnspecified && isExplicitYieldPreferencePartiallyUnmetWarning(warning);
    if (visibleText.includes(normalizedWarning) && !explicitYieldPreferenceMismatch) continue;
    selectedWarnings.push({ warning, explicitYieldPreferenceMismatch });
  }

  return selectedWarnings
    .sort((left, right) => Number(right.explicitYieldPreferenceMismatch) - Number(left.explicitYieldPreferenceMismatch))
    .slice(0, 2)
    .map((item) => item.warning);
}

function normalizeProposalWarningsForClient(proposal, { portfolioInput } = {}) {
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) return proposal;
  if (proposal.error && proposal.error.code === 'NO_VALID_ISINS') return proposal;
  if (!Array.isArray(proposal.warnings)) return proposal;

  return {
    ...proposal,
    warnings: filterWarningsForClient(proposal, portfolioInput),
  };
}

function isCreateCashLikeCandidate(candidate) {
  const kind = typeof candidate?.k === 'string' ? candidate.k.trim().toUpperCase() : '';
  const assetClass = typeof candidate?.ac === 'string' ? candidate.ac.trim().toLowerCase() : '';
  const category = typeof candidate?.cat === 'string' ? candidate.cat.trim().toLowerCase() : '';
  const label = typeof candidate?.l === 'string' ? candidate.l.trim().toLowerCase() : '';
  const text = `${category} ${label}`;

  return (
    kind.startsWith('ETF_MM') ||
    kind === 'ETF_MONEY_MARKET' ||
    assetClass === 'cash' ||
    /\bcash\b|\bmoney market\b|\bmoney_market\b|\bmmf\b|\bliquidit|\bliquidity\b|\bovernight\b/.test(text)
  );
}

function applyCreateLiquidityPolicyToCandidateUniverse(candidateUniverse, portfolioInput) {
  const liquidityPolicy = resolvePortfolioLiquidityPolicy(portfolioInput);
  if (liquidityPolicy.strategicCashAllowed || !Array.isArray(candidateUniverse?.candidates)) {
    return candidateUniverse;
  }

  const candidates = candidateUniverse.candidates.filter((candidate) => !isCreateCashLikeCandidate(candidate));
  const removedCashCandidateCount = candidateUniverse.candidates.length - candidates.length;
  return {
    ...candidateUniverse,
    candidates,
    stats: {
      ...(candidateUniverse.stats || {}),
      finalCandidateCount: candidates.length,
      liquidityPolicy: {
        reason: liquidityPolicy.reason,
        strategicCashAllowed: false,
        removedCashCandidateCount,
      },
    },
  };
}

function getCreatePortfolioFeasibilityIssue({ candidateUniverse, portfolioInput, feasibility } = {}) {
  const candidates = Array.isArray(candidateUniverse) ? candidateUniverse : [];
  const holdingRange = getEffectivePortfolioHoldingRangeForInput(portfolioInput || {}, {
    feasibleMinHoldings: feasibility?.minHoldings,
  });

  if (candidates.length < holdingRange.min) {
    return createProposalValidationIssue(
      'PORTFOLIO_CANDIDATE_UNIVERSE_TOO_SMALL_FOR_CONSTRAINTS',
      'Candidate universe is too small to satisfy the effective holdings range and hard constraints.',
      {
        candidateCount: candidates.length,
        minHoldings: holdingRange.min,
        maxHoldings: holdingRange.max,
        feasibleMinHoldings: holdingRange.feasibleMinHoldings,
      }
    );
  }

  const { minLiquidityPct } = resolvePortfolioLiquidityPolicy(portfolioInput);
  if (minLiquidityPct !== null && minLiquidityPct > 0 && !candidates.some(isCreateCashLikeCandidate)) {
    return createProposalValidationIssue(
      'PORTFOLIO_CASH_CANDIDATE_REQUIRED',
      'Candidate universe has no cash-like instrument required by minLiquidityPct.',
      {
        minLiquidityPct,
        candidateCount: candidates.length,
      }
    );
  }

  if (feasibility && feasibility.feasible !== true) {
    return createProposalValidationIssue(
      'PORTFOLIO_CONSTRAINTS_NOT_FEASIBLE',
      'Candidate universe cannot satisfy all portfolio constraints within the desired holdings range.',
      {
        reason: feasibility.reason,
        indeterminate: feasibility.indeterminate === true,
        maxHoldings: feasibility.desiredRange?.max || holdingRange.max,
      }
    );
  }

  return null;
}

function buildProposalValidationErrorPayload(issue) {
  return {
    error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
    code: issue?.code || 'PORTFOLIO_PROPOSAL_INVALID',
    message: issue?.message || 'Portfolio proposal failed server-side validation.',
    details: issue?.details || {},
  };
}

/**
 * Crea un nuovo portfolio da wizard.
 * Usato da POST /api/v1/portfolio/.
 * Mantiene invariati AI prompt, whole-share retry, enrichment e salvataggio.
 * Se la proposta non e salvabile dopo i retry esistenti, fallisce senza fallback locale.
 */
async function createPortfolioFromWizard({
  app,
  db,
  emailNorm,
  portfolioInput,
  portfolioMeta = null,
  portfolioConstructionDirective = null,
  traceId,
  logger = null,
  loadInvestorDefaults,
  loadUserContentLocale,
  sanitizePortfolioInput,
  getPortfolioInputQualityIssue,
  getPortfolioLimitStatus,
  portfolioLimitPayload,
  getExecutableUniverseForPrompt,
  loadCandidateUniverseSourceData = defaultLoadCandidateUniverseSourceData,
  buildCandidateUniverseForPromptV1 = defaultBuildCandidateUniverseForPromptV1,
  finalizeCandidateUniverseForPromptV1 = defaultFinalizeCandidateUniverseForPromptV1,
  logCandidateUniverseV1 = defaultLogCandidateUniverseV1,
  shapePromptUniverseForPortfolioConstruction = defaultShapePromptUniverseForPortfolioConstruction,
  toInvestorDefaultsForLLM,
  portfolioGeneratePrompt,
  mergeE2ERequestContext,
  generatePortfolioProposalWithWholeShareRetry,
  buildWholeShareAmountIssuePayload,
  getIncompleteEnrichedHoldings,
  insertPortfolio,
  deleteStalePortfolioAiSnapshots,
  isAiProviderError,
  isAiProviderTimeoutError,
  createPortfolioAiTimeoutMs,
  portfolioEquityArchitecturePolicyMode,
  resolvePolicyMode = defaultResolvePolicyMode,
  resolvePortfolioOperationalAssetMap = defaultResolvePortfolioOperationalAssetMap,
  getEodFxRate = defaultGetEodFxRate,
  findPortfolioFeasibility = defaultFindPortfolioFeasibility,
  universeSetId = 'universe_set_default_v1',
  universeTaxonomyId,
  nowFactory = () => new Date(),
} = {}) {
  const effectivePolicyMode = resolvePolicyMode(portfolioEquityArchitecturePolicyMode);
  const investorDefaults = (await loadInvestorDefaults(db, emailNorm)) || {};
  const contentLocale = await loadUserContentLocale(db, emailNorm);
  const storedRiskProfileResult =
    investorDefaults?.result && typeof investorDefaults.result === 'object' ? investorDefaults.result : null;
  const portfolioAuditContext = createPortfolioAuditContext({
    flow: 'portfolio_create',
    traceId,
    userEmail: emailNorm,
  });

  await initializePortfolioAudit(portfolioAuditContext, {
    policyMode: effectivePolicyMode,
    contentLocale,
  });
  const auditedServiceResult = async (status, body, { auditStatus = null, details = null, portfolioId = null } = {}) => {
    await completePortfolioAudit(portfolioAuditContext, {
      status: auditStatus || (status >= 400 ? 'failed' : 'completed'),
      httpStatus: status,
      portfolioId,
      details:
        details ||
        (body && typeof body === 'object'
          ? {
              error: body.error || null,
              code: body.code || body.resultCode || null,
              message: body.message || null,
            }
          : null),
    });
    return serviceResult(status, body);
  };
  await writePortfolioAuditJson(portfolioAuditContext, 'risk-profile.json', {
    investorDefaults,
    riskProfileResult: storedRiskProfileResult,
  });

  const macroDoc = await db.collection('macro_reports').findOne(
    {},
    {
      sort: { createdAt: -1 },
      projection: {
        createdAt: 1,
        expiresAt: 1,
        macroInjection: 1,
      },
    }
  );

  if (!portfolioInput || typeof portfolioInput !== 'object') {
    return auditedServiceResult(400, { error: 'Invalid or missing "portfolioInput".' });
  }

  const now = nowFactory();
  const sanitizedInputRaw = sanitizePortfolioInput(portfolioInput);
  const directiveResult = applyUserDirectedAllEquityDirective(sanitizedInputRaw, portfolioConstructionDirective, {
    source: 'create',
    now,
  });
  if (directiveResult.issue) {
    return auditedServiceResult(400, {
      error: directiveResult.issue.code,
      message: directiveResult.issue.message,
    });
  }
  const sanitizedInput = directiveResult.portfolioInput;
  const constructionRiskProfileResult = applyUserDirectedAllEquityToRiskProfile(storedRiskProfileResult, sanitizedInput);
  const riskProfileResult = applyPortfolioLiquidityPolicyToRiskProfile(constructionRiskProfileResult, sanitizedInput);
  const allEquityCompatibilityIssues = directiveResult.applied
    ? getAllEquityCompatibilityIssues(sanitizedInput, storedRiskProfileResult)
    : [];
  await writePortfolioAuditJson(portfolioAuditContext, 'input.json', {
    receivedPortfolioInput: portfolioInput,
    sanitizedPortfolioInput: sanitizedInput,
    receivedPortfolioMeta: portfolioMeta,
    portfolioConstructionDirectiveApplied: directiveResult.applied,
  });
  if (directiveResult.applied) {
    await writePortfolioAuditJson(portfolioAuditContext, 'construction-override.json', {
      override: sanitizedInput.constructionOverride,
      compatibilityIssues: allEquityCompatibilityIssues,
      originalRiskProfileResult: storedRiskProfileResult,
      effectiveRiskProfileResult: riskProfileResult,
    });
  }

  const inputQualityIssue = getPortfolioInputQualityIssue(sanitizedInput);
  if (inputQualityIssue) {
    return auditedServiceResult(400, {
      error: inputQualityIssue.code,
      message: inputQualityIssue.message,
    });
  }

  const limitStatus = await getPortfolioLimitStatus(db, emailNorm);
  if (limitStatus.portfolioLimitReached) {
    return auditedServiceResult(limitStatus.premiumRequired ? 403 : 409, portfolioLimitPayload(limitStatus));
  }

  const safePortfolioMeta = sanitizeCreatePortfolioMeta(portfolioMeta);
  const candidateUniverseSourceData = await loadCandidateUniverseSourceData(db, {
    setId: universeSetId,
    taxonomyId: universeTaxonomyId,
  });
  const pricingUniverseRows = buildPricingUniverseRows(candidateUniverseSourceData);
  const executableUniverseResult = await getExecutableUniverseForPrompt({
    app,
    universe: pricingUniverseRows,
    baseCurrency: sanitizedInput.baseCurrency,
    amount: sanitizedInput.amount,
    portfolioInput: sanitizedInput,
    riskProfileResult,
    traceId,
    contextLabel: 'generate',
    logger,
  });
  await writePortfolioAuditJson(portfolioAuditContext, 'executable-universe.json', {
    stats: executableUniverseResult?.stats || null,
    error: executableUniverseResult?.error || null,
  });
  if (executableUniverseResult?.error) {
    return auditedServiceResult(executableUniverseResult.error.status, executableUniverseResult.error.payload);
  }
  const candidateUniverseResult = buildCandidateUniverseForPromptV1({
    ...candidateUniverseSourceData,
    portfolioInput: sanitizedInput,
    riskProfileResult,
    pricesByIsin: buildPricesByIsin(executableUniverseResult?.universe),
    amount: sanitizedInput.amount,
    baseCurrency: sanitizedInput.baseCurrency,
  });
  const constructionUniverseShapeResult = shapePromptUniverseForPortfolioConstruction({
    flow: 'create',
    promptUniverse: candidateUniverseResult,
    portfolioInput: sanitizedInput,
    riskProfile: riskProfileResult,
    existingHoldings: null,
    mode: effectivePolicyMode,
  });
  const shapedCandidateUniverse = constructionUniverseShapeResult?.review?.applied
    ? constructionUniverseShapeResult.promptUniverse || candidateUniverseResult
    : candidateUniverseResult;
  const finalizedCandidateUniverse = finalizeCandidateUniverseForPromptV1({
    candidateUniverse: candidateUniverseResult,
    shapedPromptUniverse: shapedCandidateUniverse,
    shapingReview: constructionUniverseShapeResult?.review || null,
    portfolioInput: sanitizedInput,
    riskProfileResult,
  });
  const candidateUniverseForPrompt = applyCreateLiquidityPolicyToCandidateUniverse(
    {
      ...finalizedCandidateUniverse,
      stats: {
        ...(candidateUniverseResult.stats || {}),
        ...(finalizedCandidateUniverse.stats || {}),
        ...(constructionUniverseShapeResult?.review?.applied
          ? { portfolioConstructionUniverseShaper: constructionUniverseShapeResult.review }
          : {}),
      },
    },
    sanitizedInput
  );

  if (candidateUniverseForPrompt.stats && typeof candidateUniverseForPrompt.stats === 'object') {
    candidateUniverseForPrompt.stats.finalPromptCount = Array.isArray(candidateUniverseForPrompt.candidates)
      ? candidateUniverseForPrompt.candidates.length
      : 0;
  }

  await writePortfolioAuditJson(portfolioAuditContext, 'universe.json', {
    setId: universeSetId,
    taxonomyId: universeTaxonomyId,
    policyMode: effectivePolicyMode,
    sourceStats: candidateUniverseSourceData?.stats || null,
    shapingReview: constructionUniverseShapeResult?.review || null,
    filterAudit: candidateUniverseForPrompt.filterAudit || null,
    promptUniverse: candidateUniverseForPrompt,
  });

  logCandidateUniverseV1(logger, traceId, candidateUniverseForPrompt.stats);
  const executableUniverse = Array.isArray(candidateUniverseForPrompt?.candidates)
    ? candidateUniverseForPrompt.candidates
    : [];
  if (!executableUniverse.length) {
    return auditedServiceResult(422, {
      error: 'CANDIDATE_UNIVERSE_EMPTY',
      message: 'Candidate universe is empty after server-side filters.',
    });
  }
  const feasibility = findPortfolioFeasibility({
    candidateUniverse: candidateUniverseForPrompt,
    portfolioInput: sanitizedInput,
    riskProfileResult,
  });
  candidateUniverseForPrompt.feasibility = feasibility;
  candidateUniverseForPrompt.feasibleHoldingRange = feasibility.feasible
    ? { min: feasibility.minHoldings, max: feasibility.maxHoldings }
    : null;
  await writePortfolioAuditJson(portfolioAuditContext, 'feasibility.json', feasibility);
  const feasibilityIssue = getCreatePortfolioFeasibilityIssue({
    candidateUniverse: executableUniverse,
    riskProfileResult,
    portfolioInput: sanitizedInput,
    feasibility,
  });
  if (feasibilityIssue) {
    const httpStatus = feasibility.indeterminate === true ? 503 : 422;
    const error = feasibility.indeterminate === true ? 'PORTFOLIO_FEASIBILITY_CHECK_UNAVAILABLE' : feasibilityIssue.code;
    return auditedServiceResult(
      httpStatus,
      {
        error,
        message: feasibilityIssue.message,
        details: feasibilityIssue.details,
      },
      {
        details: {
          error,
          reason: feasibility.reason || null,
          indeterminate: feasibility.indeterminate === true,
        },
      }
    );
  }

  const investorDefaultsForLLM = toInvestorDefaultsForLLM(investorDefaults);
  const investorDefaultsLLM = applyPortfolioLiquidityPolicyToInvestorDefaults(
    {
      ...investorDefaultsForLLM,
      riskProfile: riskProfileResult,
    },
    sanitizedInput
  );
  const prompt = portfolioGeneratePrompt({
    portfolioInput: sanitizedInput,
    investorDefaults: investorDefaultsLLM,
    universe: candidateUniverseForPrompt,
    macro: macroDoc?.macroInjection,
    contentLocale,
  });
  logPortfolioAiEvent(
    logger,
    {
      traceId,
      flow: 'portfolio_create',
      provider: 'openai',
      status: 'prompt_ready',
      candidateCount: executableUniverse.length,
    },
    { prompt }
  );

  const system = 'You are an expert in portfolio onboarding and high-level allocation design. Return only JSON.';
  const budgetBase = Number(sanitizedInput.amount);
  const preferencePriorityRows = expandPreferencePriorityAuditRows(
    candidateUniverseForPrompt?.filterAudit?.stages?.preferencePriority?.final
  );
  let generated = null;
  let parsed = null;
  let aiGenerationError = null;

  try {
    generated = await mergeE2ERequestContext({ aiPurpose: 'create_portfolio', portfolioAuditContext }, () =>
      generatePortfolioProposalWithWholeShareRetry({
        prompt,
        system,
        baseCurrency: sanitizedInput.baseCurrency,
        budgetBase,
        db,
        traceId,
        aiTimeoutMs: createPortfolioAiTimeoutMs,
        enrichmentOptions: {
          resolvePortfolioAssetMap: resolvePortfolioOperationalAssetMap,
          symbolToSnapshot: async () => null,
          getFxRate: getEodFxRate,
        },
        onAiResponse: (aiResponse, meta = {}) => {
          const attemptLabel = meta.retry ? `RETRY_${meta.attempt}` : `ATTEMPT_${meta.attempt || 1}`;
          logPortfolioAiEvent(
            logger,
            {
              traceId,
              flow: 'portfolio_create',
              provider: 'openai',
              status: 'ai_response',
              aiCallCount: Number(meta.attempt || 1),
              retryCount: meta.retry ? Number(meta.attempt || 1) - 1 : 0,
              retryKind: meta.retryKind || (meta.retry ? 'unknown' : 'initial'),
              validationRetryCount: meta.retry && meta.retryKind === 'validation' ? Number(meta.attempt || 1) - 1 : 0,
              preferenceRetryCount:
                meta.retry && meta.retryKind === 'preference_alignment' ? Number(meta.attempt || 1) - 1 : 0,
              operationalRetryCount:
                meta.retry && !['validation', 'preference_alignment'].includes(meta.retryKind)
                  ? Number(meta.attempt || 1) - 1
                  : 0,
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
              preferenceTags: sanitizedInput.preferenceTags,
            })
          ),
        buildProposalReviewRetryPrompt: buildPortfolioPreferenceRetryPrompt,
        executionQualityMode: 'retry',
        normalizeProposal: (proposal) => {
          const issue = validateCreatePortfolioProposal(proposal, {
            candidateUniverse: candidateUniverseForPrompt,
            riskProfileResult,
            portfolioInput: sanitizedInput,
            feasibleMinHoldings: feasibility.minHoldings,
            allowEnrichedHoldings: false,
          });
          if (issue) {
            const error = new Error(issue.message);
            error.code = issue.code;
            error.validationIssue = issue;
            throw error;
          }
        },
      })
    );
    parsed = generated.enrichedProposal;
  } catch (error) {
    aiGenerationError = error;
    if (logger && typeof logger.info === 'function') {
      logPortfolioAiEvent(logger, {
        traceId,
        flow: 'portfolio_create',
        provider: error?.provider || 'openai',
        status: error?.status || 'failed',
        errorCode: error?.code || null,
        errorType: error?.name || (isAiProviderTimeoutError(error) ? 'timeout' : 'provider_error'),
        retryCount: Number(error?.aiProviderRetryCount || 0),
        message: sanitizeErrorMessage(error?.providerMessage || error?.message || String(error)),
      });
    }
  }

  const proposalValidationIssue = parsed
    ? validateCreatePortfolioProposal(parsed, {
        candidateUniverse: candidateUniverseForPrompt,
        riskProfileResult,
        portfolioInput: sanitizedInput,
        feasibleMinHoldings: feasibility.minHoldings,
        allowEnrichedHoldings: true,
      })
    : null;
  if (proposalValidationIssue) {
    const validationError = new Error(proposalValidationIssue.message);
    validationError.code = proposalValidationIssue.code;
    validationError.validationIssue = proposalValidationIssue;
    aiGenerationError = validationError;
    parsed = null;
    if (logger && typeof logger.info === 'function') {
      logger.info('[%s] portfolio/create proposal validation failed=%s', traceId, JSON.stringify(proposalValidationIssue));
    }
  }

  const wholeShareAmountIssues = parsed && Array.isArray(generated?.wholeShareIssues) ? generated.wholeShareIssues : [];
  const incompleteHoldings = parsed ? getIncompleteEnrichedHoldings(parsed.holdings) : [];

  if (parsed) {
    parsed = normalizeProposalWarningsForClient(parsed, { portfolioInput: sanitizedInput });
    parsed = addDeterministicPortfolioWarnings(parsed, {
      portfolioInput: sanitizedInput,
      contentLocale,
      executionIssues: generated?.executionIssues || [],
    });
    parsed.preferenceAlignmentReview = buildPortfolioPreferenceAlignmentReview({
      proposal: parsed,
      priorityRows: preferencePriorityRows,
      preferenceTags: sanitizedInput.preferenceTags,
    });
    if (generated?.proposalRetryAudit?.kind === 'preference_alignment') {
      parsed.preferenceAlignmentReview.assessmentMode = 'retry_once_then_disclosure';
      parsed.preferenceAlignmentReview.retry = generated.proposalRetryAudit;
    }
    parsed = addPortfolioPreferenceDisclosureWarnings(parsed, {
      review: parsed.preferenceAlignmentReview,
      preferenceTags: sanitizedInput.preferenceTags,
      contentLocale,
    });
    await writePortfolioAuditJson(
      portfolioAuditContext,
      'preference-alignment-review.json',
      parsed.preferenceAlignmentReview
    );
  }

  const proposalRetryAudit = generated?.proposalRetryAudit ||
    aiGenerationError?.proposalRetryAudit || {
      version: 1,
      maxProposalAttempts: 2,
      attempted: false,
      kind: null,
      triggerIssueCodes: [],
      outcome: aiGenerationError ? 'generation_failed_before_retry' : 'not_needed',
      originalProposalRetained: false,
      unresolvedIssueCodes: [],
    };
  await writePortfolioAuditJson(portfolioAuditContext, 'proposal-retry.json', proposalRetryAudit);

  // Validation exhaustion throws its attempt history instead of returning a generated proposal.
  let auditProposalAttempts = generated?.attempts;
  if (!Array.isArray(auditProposalAttempts)) {
    auditProposalAttempts = Array.isArray(aiGenerationError?.proposalAttempts) ? aiGenerationError.proposalAttempts : [];
  }
  const failedValidationIssue = aiGenerationError?.validationIssue;
  const auditProposalValidationIssue =
    proposalValidationIssue ||
    (failedValidationIssue && typeof failedValidationIssue === 'object' && !Array.isArray(failedValidationIssue)
      ? failedValidationIssue
      : null);
  const auditRetryUsed = generated?.retryUsed === true || auditProposalAttempts.length > 1;
  const auditRetryReason =
    generated?.retryReason ||
    (auditProposalAttempts.length > 1
      ? proposalRetryAudit.kind || auditProposalAttempts[auditProposalAttempts.length - 1]?.retryKind || null
      : null);

  await writePortfolioAuditJson(portfolioAuditContext, 'validation.json', {
    proposalValidationIssue: auditProposalValidationIssue,
    wholeShareAmountIssues,
    incompleteHoldings,
    execution: generated?.execution || null,
    executionIssues: generated?.executionIssues || [],
    retryUsed: auditRetryUsed,
    retryReason: auditRetryReason,
    executionRetryRejected: generated?.executionRetryRejected === true,
    executionRetryRejection: generated?.executionRetryRejection || null,
    proposalReviewIssues: generated?.proposalReviewIssues || [],
    proposalRetryAudit,
    attempts: auditProposalAttempts,
    aiProviderRetryCount: Number(generated?.aiProviderRetryCount || aiGenerationError?.aiProviderRetryCount || 0),
  });
  if (proposalValidationIssue) {
    return auditedServiceResult(422, buildProposalValidationErrorPayload(proposalValidationIssue));
  }

  if (!parsed && aiGenerationError?.validationIssue) {
    return auditedServiceResult(422, buildProposalValidationErrorPayload(aiGenerationError.validationIssue));
  }

  if (!parsed && aiGenerationError && isAiProviderError(aiGenerationError)) {
    const timeout = isAiProviderTimeoutError(aiGenerationError);
    return auditedServiceResult(503, {
      error: timeout ? 'AI_PROVIDER_TIMEOUT' : 'AI_PROVIDER_UNAVAILABLE',
      message: timeout
        ? 'AI provider timed out while generating the portfolio proposal.'
        : 'AI provider is temporarily unavailable while generating the portfolio proposal.',
      details: {
        provider: aiGenerationError.provider || null,
        providerCode: aiGenerationError.providerCode || null,
        providerType: aiGenerationError.providerType || null,
        timeout,
        aiProviderRetryCount: Number(aiGenerationError.aiProviderRetryCount || 0),
      },
    });
  }

  if (!parsed) {
    return auditedServiceResult(
      422,
      buildProposalValidationErrorPayload({
        code: aiGenerationError?.code || 'PORTFOLIO_PROPOSAL_INVALID',
        message: 'Portfolio was not saved because no valid portfolio proposal could be generated.',
      })
    );
  }

  if (wholeShareAmountIssues.length) {
    return auditedServiceResult(
      422,
      buildWholeShareAmountIssuePayload(wholeShareAmountIssues, {
        baseCurrency: sanitizedInput.baseCurrency,
        currentAmount: budgetBase,
      })
    );
  }

  const hasAcceptedExecutionAttempt =
    generated?.accepted === true || generated?.attempts?.some((attempt) => attempt?.accepted === true) || false;
  if (generated?.accepted === false || (Array.isArray(generated?.attempts) && !hasAcceptedExecutionAttempt)) {
    const executionFailurePayload = {
      error: 'PORTFOLIO_EXECUTION_INVALID',
      resultCode: 'PORTFOLIO_EXECUTION_QUALITY_UNRESOLVED',
      message: 'Portfolio was not saved because no execution attempt respected the available capital and execution limits.',
      details: {
        retryUsed: generated?.retryUsed === true,
        executionAttemptCount: Array.isArray(generated?.attempts) ? generated.attempts.length : 0,
        executionRetryRejected: generated?.executionRetryRejected === true,
        executionIssues: generated.executionIssues || [],
        executionRetryRejection: generated.executionRetryRejection || null,
      },
    };
    await writePortfolioAuditJson(portfolioAuditContext, 'rejection.json', executionFailurePayload);
    return auditedServiceResult(422, executionFailurePayload, {
      auditStatus: 'rejected',
      details: {
        resultCode: executionFailurePayload.resultCode,
        ...executionFailurePayload.details,
      },
    });
  }

  if (incompleteHoldings.length) {
    return auditedServiceResult(422, {
      error: 'PORTFOLIO_ENRICHMENT_INCOMPLETE',
      message: 'Portfolio was not saved because one or more selected instruments could not be fully priced and converted.',
      holdings: incompleteHoldings,
    });
  }

  await writePortfolioAuditJson(portfolioAuditContext, 'final-proposal.json', parsed);
  await writePortfolioAuditWholeShareAllocation(portfolioAuditContext, parsed, {
    capitalBase: budgetBase,
    baseCurrency: sanitizedInput.baseCurrency,
  });

  const saveResult = await insertPortfolio(db, {
    emailNorm,
    portfolioInput: sanitizedInput,
    portfolioMeta: safePortfolioMeta,
    result: parsed,
    now,
  });
  if (!saveResult.ok) {
    return auditedServiceResult(saveResult.statusCode || 409, saveResult.body || portfolioLimitPayload(saveResult.status));
  }

  const cleanupResult = await deleteStalePortfolioAiSnapshots(db, {
    emailNorm,
    portfolioDoc: {
      _id: saveResult.insertedId,
      portfolioInput: sanitizedInput,
      result: parsed,
    },
  });
  if (cleanupResult.deletedCount && logger && typeof logger.info === 'function') {
    logger.info('portfolio -> /portfolio removed stale AI snapshots deleted=%d', cleanupResult.deletedCount);
  }

  await writePersistedPortfolioAudit(portfolioAuditContext, db, {
    _id: saveResult.insertedId,
    userEmail: emailNorm,
  });
  return auditedServiceResult(
    200,
    {
      portfolioId: String(saveResult.insertedId),
      result: parsed,
      portfolioCount: saveResult.status.portfolioCount,
      portfolioLimit: saveResult.status.portfolioLimit,
      portfolioLimitReached: saveResult.status.portfolioLimitReached,
      premiumRequired: saveResult.status.premiumRequired,
    },
    { portfolioId: saveResult.insertedId }
  );
}

module.exports = {
  applyCreateLiquidityPolicyToCandidateUniverse,
  createPortfolioFromWizard,
  normalizeProposalWarningsForClient,
  sanitizeCreatePortfolioMeta,
  validateCreatePortfolioProposal,
  validateGeneratedPortfolioProposal,
};
