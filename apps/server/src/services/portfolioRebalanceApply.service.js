/* eslint-disable no-nested-ternary */
const { getAiReallocationDraftIssue, buildPortfolioContextWriteFilter } = require('./portfolioAiReallocationPolicy.service');
const { synchronizeRebalanceProposalNarrative } = require('./portfolioRebalanceNarrative.service');
const {
  completePortfolioAudit,
  createPortfolioAuditContext,
  initializePortfolioAudit,
  writePersistedPortfolioAudit,
  writePortfolioAuditJson,
} = require('../utils/portfolioAuditExport');
const { buildAdaptationHistoryEntry, getProposalExcludedHoldings } = require('./portfolioRebalanceAdjustment.service');
const { stripPortfolioOperationalData } = require('../utils/portfolioOperationalData');
const {
  applyUserDirectedAllEquityToRiskProfile,
  isUserDirectedAllEquityOverride,
} = require('./portfolioAllEquityPolicy.service');
const { applyPortfolioLiquidityPolicyToRiskProfile } = require('./portfolioLiquidityPolicy.service');
const {
  assertValidGeneratedPortfolioProposal,
  buildPortfolioProposalValidationErrorPayload,
} = require('./portfolioProposalValidation.service');

/**
 * Applica un rebalanceDraft gia approvato tramite apply token.
 * Usato da POST /api/v1/portfolio/rebalance/apply.
 * Valida token/hash/expiry, aggiorna il portfolio e pulisce il draft.
 */
async function applyRebalanceDraft(
  {
    db,
    emailNorm,
    doc,
    applyToken,
    traceId,
    startedAtMs,
    logger = null,
    hashRebalanceApplyToken,
    loadInvestorDefaults,
    loadUserContentLocale,
    getRequiredPortfolioBaseCurrencyFromDoc,
    normalizeRiskProfileValue,
    inferImportedRiskFromAllocation,
    sanitizePortfolioInput,
    getPortfolioInputQualityIssue,
    enrichProposalHoldings,
    getWholeShareAmountIssueHoldings,
    buildWholeShareAmountIssuePayload,
    getIncompleteEnrichedHoldings,
    deleteStalePortfolioAiSnapshots,
  } = {},
  { buildRebalanceApplyValidationUniverse, buildStructuredProductsExecutionGuard, getPortfolioTotalAmountFromDoc } = {}
) {
  const portfolioAuditContext = createPortfolioAuditContext({
    flow: 'portfolio_rebalance_apply',
    traceId,
    userEmail: emailNorm,
    portfolioId: doc?._id,
    parentTraceId: doc?.rebalanceDraft?.traceId || null,
  });
  await initializePortfolioAudit(portfolioAuditContext, {
    draftSource: doc?.rebalanceDraft?.source || null,
  });
  await writePortfolioAuditJson(portfolioAuditContext, 'input.json', {
    savedPortfolio: doc,
    applyToken,
  });
  const auditedServiceResult = async (result, { auditStatus = 'rejected', details = null } = {}) => {
    await writePortfolioAuditJson(portfolioAuditContext, 'response.json', result?.body || null);
    await writePersistedPortfolioAudit(portfolioAuditContext, db, { _id: doc._id, userEmail: emailNorm });
    await completePortfolioAudit(portfolioAuditContext, {
      status: auditStatus,
      httpStatus: Number(result?.status || 500),
      portfolioId: doc._id,
      details: details || {
        error: result?.body?.error || result?.body?.code || null,
        message: result?.body?.message || null,
      },
    });
    return result;
  };

  const normalizedApplyToken = typeof applyToken === 'string' ? applyToken.trim() : '';
  if (!normalizedApplyToken) {
    if (logger && typeof logger.info === 'function') {
      logger.info('[%s] rebalance/apply missing token', traceId);
    }
    return auditedServiceResult({ status: 400, body: { error: 'Missing apply token.', traceId } });
  }

  const draft = doc?.rebalanceDraft && typeof doc.rebalanceDraft === 'object' ? doc.rebalanceDraft : null;
  if (!draft || !draft.tokenHash || !draft.proposal) {
    if (logger && typeof logger.info === 'function') {
      logger.info('[%s] rebalance/apply missing draft', traceId);
    }
    return auditedServiceResult({
      status: 409,
      body: { error: 'No pending rebalance draft. Generate a new suggestion.', traceId },
    });
  }

  const expectedHash = String(draft.tokenHash);
  const expiresAt = draft.expiresAt ? new Date(draft.expiresAt) : null;
  const checkedAt = new Date();
  if (!expiresAt || Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= checkedAt.getTime()) {
    await db.collection('portfolios').updateOne(
      {
        _id: doc._id,
        userEmail: emailNorm,
        'rebalanceDraft.tokenHash': expectedHash,
        'rebalanceDraft.expiresAt': { $lte: checkedAt },
      },
      { $unset: { rebalanceDraft: '' } }
    );
    if (logger && typeof logger.info === 'function') {
      logger.info('[%s] rebalance/apply expired draft', traceId);
    }
    return auditedServiceResult({
      status: 409,
      body: { error: 'Rebalance suggestion expired. Generate a new one.', traceId },
    });
  }

  const providedHash = hashRebalanceApplyToken(normalizedApplyToken);
  if (providedHash !== expectedHash) {
    if (logger && typeof logger.info === 'function') {
      logger.info('[%s] rebalance/apply invalid token', traceId);
    }
    return auditedServiceResult({ status: 403, body: { error: 'Invalid apply token.', traceId } });
  }

  const proposalRaw = draft.proposal && typeof draft.proposal === 'object' ? draft.proposal : null;
  if (!proposalRaw || proposalRaw.error) {
    if (logger && typeof logger.info === 'function') {
      logger.info('[%s] rebalance/apply invalid draft proposal', traceId);
    }
    return auditedServiceResult({
      status: 409,
      body: { error: 'Missing valid rebalance draft proposal.', traceId },
    });
  }

  // Direct adaptation records an explicit manual allocation. All other drafts,
  // including legacy drafts without a source, must retain the AI source guard.
  const isDirectAdaptation = draft.source === 'adaptation_direct';
  if (!isDirectAdaptation) {
    const structuredProductsGuard = buildStructuredProductsExecutionGuard(doc?.result?.holdings);
    if (structuredProductsGuard.active) {
      await writePortfolioAuditJson(portfolioAuditContext, 'validation.json', {
        valid: false,
        reason: structuredProductsGuard.reason,
        structuredProductsGuard,
      });
      return auditedServiceResult({
        status: 422,
        body: {
          error: structuredProductsGuard.reason,
          message:
            'The saved portfolio contains structured products with incomplete terms. This AI draft cannot be applied.',
          structuredProductsGuard,
          traceId,
        },
      });
    }
  }

  const draftSource =
    draft?.source === 'adaptation' || draft?.source === 'adaptation_direct' || draft?.mode === 'adaptation'
      ? 'adaptation'
      : 'rebalance';
  const draftExcludedHoldings =
    draftSource === 'adaptation' ? getProposalExcludedHoldings(proposalRaw, draft?.adjustmentRequest) : [];
  if (draftExcludedHoldings.length) {
    if (logger && typeof logger.info === 'function') {
      logger.info(
        '[%s] rebalance/apply excluded isin violation=%s',
        traceId,
        JSON.stringify({ excludedHoldingsCount: draftExcludedHoldings.length })
      );
    }
    return auditedServiceResult({
      status: 409,
      body: {
        error: 'ADAPTATION_EXCLUDED_ISIN_SELECTED',
        message: 'The pending variant contains an ISIN requested for removal. Generate a new variant.',
        excludedHoldings: draftExcludedHoldings,
        traceId,
      },
    });
  }

  const investorDefaultsRaw = await loadInvestorDefaults(db, emailNorm);
  const investorDefaults = investorDefaultsRaw && typeof investorDefaultsRaw === 'object' ? investorDefaultsRaw : {};
  await writePortfolioAuditJson(portfolioAuditContext, 'risk-profile.json', {
    investorDefaults,
    riskProfileResult:
      investorDefaults?.result && typeof investorDefaults.result === 'object' ? investorDefaults.result : null,
  });

  const sourceInput = doc?.portfolioInput && typeof doc.portfolioInput === 'object' ? { ...doc.portfolioInput } : {};
  const trustedConstructionOverride = isUserDirectedAllEquityOverride(sourceInput)
    ? { ...sourceInput.constructionOverride }
    : null;
  const contextIssue = isDirectAdaptation
    ? null
    : getAiReallocationDraftIssue({ investorDefaults, portfolioInput: sourceInput, draft });
  if (contextIssue) {
    return auditedServiceResult({
      status: contextIssue.status,
      body: { ...contextIssue.body, traceId, adjustmentRequest: draft.adjustmentRequest || null },
    });
  }
  const baseCurrency = getRequiredPortfolioBaseCurrencyFromDoc(doc);
  const draftPortfolioInputOverride =
    draft?.portfolioInputOverride && typeof draft.portfolioInputOverride === 'object' ? draft.portfolioInputOverride : {};
  const amountFromDraft = Number(draftPortfolioInputOverride?.amount);
  const amount =
    Number.isFinite(amountFromDraft) && amountFromDraft > 0
      ? Number(amountFromDraft.toFixed(2))
      : getPortfolioTotalAmountFromDoc(doc);

  const allocation =
    proposalRaw.asset_allocation && typeof proposalRaw.asset_allocation === 'object' ? proposalRaw.asset_allocation : {};
  const profileRisk =
    normalizeRiskProfileValue(investorDefaults?.result?.profile?.code) ||
    normalizeRiskProfileValue(investorDefaults?.profileInput?.riskTolerance);
  const storedRisk = normalizeRiskProfileValue(sourceInput.risk);
  const risk = profileRisk || storedRisk || inferImportedRiskFromAllocation(allocation);

  const nextInput = {
    ...sourceInput,
    baseCurrency,
    amount,
    ...(draftPortfolioInputOverride?.riskUsage === 'all_equity' ? { riskUsage: 'all_equity' } : {}),
    ...(Array.isArray(draftPortfolioInputOverride?.preferenceTags)
      ? { preferenceTags: draftPortfolioInputOverride.preferenceTags }
      : {}),
    risk,
  };

  const sanitizedInputRaw = sanitizePortfolioInput(nextInput);
  const sanitizedInput =
    trustedConstructionOverride && sanitizedInputRaw.riskUsage === 'all_equity'
      ? { ...sanitizedInputRaw, constructionOverride: trustedConstructionOverride }
      : sanitizedInputRaw;
  const inputQualityIssue = getPortfolioInputQualityIssue(sanitizedInput);
  if (inputQualityIssue) {
    return auditedServiceResult({
      status: 400,
      body: {
        error: inputQualityIssue.code,
        message: inputQualityIssue.message,
      },
    });
  }

  const budgetBase = Number(sanitizedInput.amount);
  // The token authorizes the allocation, not the preview's cached quotes or FX.
  let parsed;
  try {
    parsed = await enrichProposalHoldings(stripPortfolioOperationalData(proposalRaw), {
      baseCurrency,
      budgetBase,
      useHoldingTargetBase: isDirectAdaptation,
      useFallbackSymbol: false,
      db,
      traceId,
    });
  } catch (error) {
    // Both FX resolvers use this explicit failure when neither currency pair is available.
    if (!/^(?:EOD )?FX not available for /.test(String(error?.message || ''))) throw error;
    await writePortfolioAuditJson(portfolioAuditContext, 'validation.json', { valid: false, reason: 'FX_UNAVAILABLE' });
    await writePortfolioAuditJson(portfolioAuditContext, 'error.json', { name: error.name, message: error.message });
    return auditedServiceResult({
      status: 422,
      body: {
        error: 'PORTFOLIO_ENRICHMENT_INCOMPLETE',
        message:
          'Portfolio was not saved because an exchange rate required to price the selected instruments is unavailable.',
        reason: 'FX_UNAVAILABLE',
        traceId,
      },
    });
  }

  const wholeShareAmountIssues = getWholeShareAmountIssueHoldings(parsed.holdings, {
    baseCurrency,
    currentAmount: budgetBase,
  });
  if (wholeShareAmountIssues.length) {
    return auditedServiceResult({
      status: 422,
      body: buildWholeShareAmountIssuePayload(wholeShareAmountIssues, {
        baseCurrency,
        currentAmount: budgetBase,
      }),
    });
  }

  const incompleteHoldings = getIncompleteEnrichedHoldings(parsed.holdings);
  if (incompleteHoldings.length) {
    return auditedServiceResult({
      status: 422,
      body: {
        error: 'PORTFOLIO_ENRICHMENT_INCOMPLETE',
        message: 'Portfolio was not saved because one or more selected instruments could not be fully priced and converted.',
        holdings: incompleteHoldings,
      },
    });
  }

  try {
    const executableUniverse = isDirectAdaptation
      ? buildRebalanceApplyValidationUniverse(parsed)
      : draft?.validationUniverse && Array.isArray(draft.validationUniverse.candidates)
      ? draft.validationUniverse
      : buildRebalanceApplyValidationUniverse(parsed);
    const applyRiskProfileResult = applyUserDirectedAllEquityToRiskProfile(
      investorDefaults?.result && typeof investorDefaults.result === 'object' ? investorDefaults.result : null,
      sanitizedInput
    );
    const effectiveApplyRiskProfileResult = applyPortfolioLiquidityPolicyToRiskProfile(
      applyRiskProfileResult,
      sanitizedInput
    );
    assertValidGeneratedPortfolioProposal(parsed, {
      executableUniverse,
      riskProfileResult: effectiveApplyRiskProfileResult,
      portfolioInput: sanitizedInput,
      allowEnrichedHoldings: true,
      enforceHoldingCount: false,
      technicalOnly: isDirectAdaptation,
      adaptationMaxEquityPct: isDirectAdaptation ? null : draft?.adaptationMaxEquityPct,
      baselineMaxEquityPct: isDirectAdaptation ? null : draft?.baselineMaxEquityPct,
    });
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
    throw error;
  }

  await writePortfolioAuditJson(portfolioAuditContext, 'validation.json', {
    valid: true,
    draftSource,
    wholeShareAmountIssues,
    incompleteHoldings,
  });

  const now = new Date();
  if (!isDirectAdaptation) {
    const contentLocale = typeof loadUserContentLocale === 'function' ? await loadUserContentLocale(db, emailNorm) : 'it';
    parsed = synchronizeRebalanceProposalNarrative(parsed, {
      currentHoldings: doc.result?.holdings,
      currentAllocation: doc.result?.asset_allocation,
      riskProfileResult: investorDefaults.result,
      contentLocale,
      trustedWarnings: parsed.warnings,
    });
  }

  await writePortfolioAuditJson(portfolioAuditContext, 'final-proposal.json', parsed);

  const existingPortfolioMeta = doc?.portfolioMeta && typeof doc.portfolioMeta === 'object' ? { ...doc.portfolioMeta } : {};
  const nextPortfolioMeta = { ...existingPortfolioMeta, lastAction: draftSource };
  if (draftSource === 'adaptation') {
    const historyEntry = buildAdaptationHistoryEntry(draft?.adjustmentRequest, now);
    const previousHistory = Array.isArray(existingPortfolioMeta.adaptationHistory)
      ? existingPortfolioMeta.adaptationHistory
      : [];
    nextPortfolioMeta.lastAdaptation = historyEntry;
    nextPortfolioMeta.adaptationHistory = [...previousHistory.slice(-19), historyEntry];
  }
  if (!isDirectAdaptation) {
    const currentContextIssue = getAiReallocationDraftIssue({
      investorDefaults: await loadInvestorDefaults(db, emailNorm),
      portfolioInput: sourceInput,
      draft,
    });
    if (currentContextIssue)
      return auditedServiceResult({
        status: currentContextIssue.status,
        body: { ...currentContextIssue.body, traceId, adjustmentRequest: draft.adjustmentRequest || null },
      });
  }
  const updateResult = await db.collection('portfolios').updateOne(
    {
      ...buildPortfolioContextWriteFilter(doc, emailNorm),
      'rebalanceDraft.tokenHash': expectedHash,
      'rebalanceDraft.expiresAt': { $gt: now },
    },
    {
      $set: {
        userEmail: emailNorm,
        portfolioInput: sanitizedInput,
        portfolioMeta: nextPortfolioMeta,
        result: parsed,
        updatedAt: now,
      },
      $unset: { rebalanceDraft: '' },
    }
  );
  if (updateResult.matchedCount === 0) {
    if (logger && typeof logger.info === 'function') {
      logger.info('[%s] rebalance/apply draft already applied, expired, or invalidated', traceId);
    }
    return auditedServiceResult({
      status: 409,
      body: {
        error: 'Rebalance draft already applied, expired, or no longer valid.',
        traceId,
      },
    });
  }
  const cleanupResult = await deleteStalePortfolioAiSnapshots(db, {
    emailNorm,
    portfolioDoc: {
      _id: doc._id,
      portfolioInput: sanitizedInput,
      result: parsed,
    },
  });
  if (cleanupResult.deletedCount && logger && typeof logger.info === 'function') {
    logger.info('[%s] rebalance/apply removed stale AI snapshots deleted=%d', traceId, cleanupResult.deletedCount);
  }

  if (logger && typeof logger.info === 'function') {
    logger.info(
      '[%s] rebalance/apply done=%s',
      traceId,
      JSON.stringify({
        holdingsCount: Array.isArray(parsed?.holdings) ? parsed.holdings.length : 0,
        draftSource,
        elapsedMs: Date.now() - startedAtMs,
      })
    );
  }

  const response = {
    status: 200,
    updatedPortfolio: parsed,
    body: { traceId, result: parsed, mode: draftSource },
  };
  await writePortfolioAuditJson(portfolioAuditContext, 'response.json', response.body);
  await writePersistedPortfolioAudit(portfolioAuditContext, db, { _id: doc._id, userEmail: emailNorm });
  await completePortfolioAudit(portfolioAuditContext, {
    status: 'applied',
    httpStatus: 200,
    portfolioId: doc._id,
    details: { draftSource, aiUsed: false },
  });
  return response;
}

module.exports = {
  applyRebalanceDraft,
};
