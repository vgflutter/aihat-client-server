const express = require('express');
const {
  getAiReallocationContextIssue,
  getAiReallocationDraftIssue,
} = require('../../../services/portfolioAiReallocationPolicy.service');
const { synchronizeRebalanceProposalNarrative } = require('../../../services/portfolioRebalanceNarrative.service');
const {
  completePortfolioAudit,
  createPortfolioAuditContext,
  initializePortfolioAudit,
  writePersistedPortfolioAudit,
  writePortfolioAuditJson,
} = require('../../../utils/portfolioAuditExport');

const guidedAdaptationInFlight = new Set();
const constrainedAlternativeInFlight = new Set();

function createPortfolioRebalanceRouter({
  requireInternalJwt,
  normalizeEmail,
  getPortfolioSelectionFromRequest,
  handleApiError,
  logger,
  findRequestedPortfolio,
  loadUserContentLocale,
  getRequiredPortfolioBaseCurrencyFromDoc,
  buildDirectRebalanceSuggestion,
  resolvePortfolioAssetMap,
  getFxRate,
  resolveClassicUniverseMembershipFilter,
  DEFAULT_UNIVERSE_SET_ID,
  DEFAULT_UNIVERSE_TAXONOMY_ID,
  createRebalanceApplyTokenPayload,
  enrichProposalHoldings,
  getWholeShareAmountIssueHoldings,
  getIncompleteEnrichedHoldings,
  buildWholeShareAmountIssuePayload,
  normalizeAdjustmentRequest,
  buildConstrainedAlternativeSuggestion,
  buildGuidedRebalanceSuggestion,
  loadInvestorDefaults,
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
  portfolioConstrainedRebalancePrompt,
  generatePortfolioProposalWithWholeShareRetry,
  buildPortfolioAiFingerprint,
  findFreshAiSnapshot,
  findLatestFreshAiSnapshotForPortfolioState,
  getAdaptationAiUsageStatus,
  serializeAiSnapshotMeta,
  withAiSnapshotMeta,
  saveAiSnapshot,
  GUIDED_ADAPT_AI_TIMEOUT_MS,
  REBALANCE_AI_TIMEOUT_MS,
  applyRebalanceDraft,
  hashRebalanceApplyToken,
  inferImportedRiskFromAllocation,
  getPortfolioInputQualityIssue,
  deleteStalePortfolioAiSnapshots,
}) {
  const router = express.Router();

  router.post('/rebalance/constrained-alternative', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });
    const traceId = `rb-constrained-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const startedAtMs = Date.now();

    try {
      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req));
      if (!doc?.result || !Array.isArray(doc.result.holdings) || doc.result.holdings.length === 0) {
        return res.status(404).json({ error: 'No saved portfolio available for rebalance.', traceId });
      }

      const requestKey = `${emailNorm}:${String(doc._id)}`;
      if (constrainedAlternativeInFlight.has(requestKey)) {
        return res.status(409).json({
          error: 'CONSTRAINED_ALTERNATIVE_IN_PROGRESS',
          message: 'A constrained alternative is already being generated for this portfolio.',
          traceId,
        });
      }

      constrainedAlternativeInFlight.add(requestKey);
      let result;
      try {
        result = await buildConstrainedAlternativeSuggestion({
          app: req.app,
          db,
          emailNorm,
          doc,
          traceId,
          startedAtMs,
          logger,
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
          universeSetId: DEFAULT_UNIVERSE_SET_ID,
          universeTaxonomyId: DEFAULT_UNIVERSE_TAXONOMY_ID,
          rebalanceAiTimeoutMs: REBALANCE_AI_TIMEOUT_MS,
        });
      } finally {
        constrainedAlternativeInFlight.delete(requestKey);
      }

      return res.status(result.status).json(result.body);
    } catch (error) {
      logger.error('[%s] rebalance/constrained-alternative failed: %s', traceId, error?.message || String(error));
      return handleApiError(res, error, '/portfolio/rebalance/constrained-alternative');
    }
  });

  router.post('/rebalance/resume', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });
    const traceId = `rb-resume-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req));
      if (!doc?.result || !doc?.updatedAt) {
        return res.status(404).json({ error: 'No saved rebalance available.', traceId });
      }

      const investorDefaults = await loadInvestorDefaults(db, emailNorm);
      const contextIssue = getAiReallocationContextIssue({ investorDefaults, portfolioInput: doc.portfolioInput });
      if (contextIssue)
        return res
          .status(contextIssue.status)
          .json({ ...contextIssue.body, traceId, adjustmentRequest: doc.rebalanceDraft?.adjustmentRequest || null });
      const contentLocale = await loadUserContentLocale(db, emailNorm);

      const portfolioId = String(doc._id);
      const snapshot = await findLatestFreshAiSnapshotForPortfolioState(db, {
        emailNorm,
        portfolioId,
        type: 'rebalance',
        segment: 'suggestion',
        portfolioUpdatedAt: doc.updatedAt,
        portfolioContextRevision: doc.contextRevision || 0,
      });
      const snapshotValue = snapshot?.value && typeof snapshot.value === 'object' ? snapshot.value : null;
      if (!snapshotValue) {
        return res.status(404).json({ error: 'No saved rebalance available.', traceId });
      }
      const snapshotIssue = getAiReallocationDraftIssue({
        investorDefaults,
        portfolioInput: doc.portfolioInput,
        draft: snapshotValue,
      });
      if (snapshotIssue)
        return res
          .status(snapshotIssue.status)
          .json({ ...snapshotIssue.body, traceId, adjustmentRequest: snapshotValue.adjustmentRequest || null });

      let applyToken = null;
      const executionBlocked = snapshotValue?.diagnostics?.executionBlocked === true;
      if (snapshotValue.proposal && !executionBlocked) {
        const draft = doc.rebalanceDraft && typeof doc.rebalanceDraft === 'object' ? doc.rebalanceDraft : null;
        const snapshotMatchesDraft =
          !!draft &&
          ['maintenance', 'review'].includes(draft.mode) &&
          ['rebalance', 'ai_snapshot'].includes(draft.source) &&
          !!draft.proposal &&
          !!draft.validationUniverse &&
          ((draft.snapshotId && String(draft.snapshotId) === String(snapshot._id)) ||
            (!draft.snapshotId && draft.traceId && draft.traceId === snapshotValue.traceId));

        if (!snapshotMatchesDraft) {
          return res.status(404).json({ error: 'No saved rebalance available.', traceId });
        }

        const draftIssue = getAiReallocationDraftIssue({ investorDefaults, portfolioInput: doc.portfolioInput, draft });
        if (draftIssue)
          return res
            .status(draftIssue.status)
            .json({ ...draftIssue.body, traceId, adjustmentRequest: draft.adjustmentRequest || null });
        const tokenPayload = createRebalanceApplyTokenPayload();
        const updateResult = await db.collection('portfolios').updateOne(
          {
            _id: doc._id,
            userEmail: emailNorm,
            updatedAt: doc.updatedAt,
            'rebalanceDraft.traceId': draft.traceId,
          },
          {
            $set: {
              'rebalanceDraft.tokenHash': tokenPayload.applyTokenHash,
              'rebalanceDraft.createdAt': new Date(),
              'rebalanceDraft.expiresAt': tokenPayload.applyTokenExpiresAt,
              'rebalanceDraft.snapshotId': snapshot._id,
            },
          }
        );
        if (updateResult.matchedCount !== 1) {
          return res.status(409).json({ error: 'Saved rebalance is no longer current.', traceId });
        }
        applyToken = tokenPayload.applyToken;
      }

      const aiSnapshot = serializeAiSnapshotMeta(snapshot, {
        source: 'cache',
        type: 'rebalance',
        segment: 'suggestion',
        portfolioFingerprint: snapshot.portfolioFingerprint,
      });

      return res.json({
        ...snapshotValue,
        ...(snapshotValue.proposal
          ? {
              proposal: synchronizeRebalanceProposalNarrative(snapshotValue.proposal, {
                currentHoldings: doc.result.holdings,
                currentAllocation: doc.result.asset_allocation,
                riskProfileResult: investorDefaults.result,
                contentLocale,
                sourceContentLocale:
                  snapshotValue.proposal.narrativeNormalization?.contentLocale || snapshotValue.diagnostics?.locale || null,
                trustedWarnings: snapshotValue.proposal.warnings,
              }),
            }
          : {}),
        traceId,
        applyToken,
        aiSnapshot,
      });
    } catch (error) {
      logger.error('[%s] rebalance/resume failed: %s', traceId, error?.message || String(error));
      return handleApiError(res, error, '/portfolio/rebalance/resume');
    }
  });

  router.post('/rebalance/adaptation/resume', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });
    const traceId = `rb-resume-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req));
      if (!doc?.result || !doc?.updatedAt) {
        return res.status(404).json({ error: 'No saved adaptation available.', traceId });
      }
      if (doc.rebalanceDraft?.source === 'adaptation_direct') {
        return res.status(404).json({ error: 'No saved AI adaptation available.', traceId });
      }

      const investorDefaults = await loadInvestorDefaults(db, emailNorm);
      const contextIssue = getAiReallocationContextIssue({ investorDefaults, portfolioInput: doc.portfolioInput });
      if (contextIssue)
        return res
          .status(contextIssue.status)
          .json({ ...contextIssue.body, traceId, adjustmentRequest: doc.rebalanceDraft?.adjustmentRequest || null });
      const contentLocale = await loadUserContentLocale(db, emailNorm);

      const portfolioId = String(doc._id);
      const snapshot = await findLatestFreshAiSnapshotForPortfolioState(db, {
        emailNorm,
        portfolioId,
        type: 'adaptation',
        segment: 'suggestion',
        portfolioUpdatedAt: doc.updatedAt,
        portfolioContextRevision: doc.contextRevision || 0,
      });
      const draft = doc.rebalanceDraft && typeof doc.rebalanceDraft === 'object' ? doc.rebalanceDraft : null;
      const snapshotValue = snapshot?.value && typeof snapshot.value === 'object' ? snapshot.value : null;
      const executionBlocked = snapshotValue?.diagnostics?.executionBlocked === true;
      const snapshotMatchesDraft =
        !!snapshot &&
        !!draft &&
        draft.mode === 'adaptation' &&
        draft.source === 'adaptation' &&
        !!draft.proposal &&
        !!draft.validationUniverse &&
        ((draft.snapshotId && String(draft.snapshotId) === String(snapshot._id)) ||
          (!draft.snapshotId && draft.traceId && draft.traceId === snapshotValue?.traceId));

      if (!snapshotValue?.proposal || (!executionBlocked && !snapshotMatchesDraft)) {
        if (draft?.mode === 'adaptation' && draft?.expiresAt && new Date(draft.expiresAt).getTime() <= Date.now()) {
          await db
            .collection('portfolios')
            .updateOne(
              { _id: doc._id, userEmail: emailNorm, 'rebalanceDraft.traceId': draft.traceId },
              { $unset: { rebalanceDraft: '' } }
            );
        }
        return res.status(404).json({ error: 'No saved adaptation available.', traceId });
      }
      const snapshotIssue = getAiReallocationDraftIssue({
        investorDefaults,
        portfolioInput: doc.portfolioInput,
        draft: snapshotValue,
      });
      if (snapshotIssue)
        return res.status(snapshotIssue.status).json({
          ...snapshotIssue.body,
          traceId,
          adjustmentRequest: snapshotValue.adjustmentRequest || draft?.adjustmentRequest || null,
        });

      let applyToken = null;
      if (!executionBlocked) {
        const draftIssue = getAiReallocationDraftIssue({ investorDefaults, portfolioInput: doc.portfolioInput, draft });
        if (draftIssue)
          return res
            .status(draftIssue.status)
            .json({ ...draftIssue.body, traceId, adjustmentRequest: draft.adjustmentRequest || null });
        const tokenPayload = createRebalanceApplyTokenPayload();
        const updateResult = await db.collection('portfolios').updateOne(
          {
            _id: doc._id,
            userEmail: emailNorm,
            updatedAt: doc.updatedAt,
            'rebalanceDraft.traceId': draft.traceId,
          },
          {
            $set: {
              'rebalanceDraft.tokenHash': tokenPayload.applyTokenHash,
              'rebalanceDraft.createdAt': new Date(),
              'rebalanceDraft.expiresAt': tokenPayload.applyTokenExpiresAt,
              'rebalanceDraft.snapshotId': snapshot._id,
            },
          }
        );
        if (updateResult.matchedCount !== 1) {
          return res.status(409).json({ error: 'Saved adaptation is no longer current.', traceId });
        }
        applyToken = tokenPayload.applyToken;
      }

      const adaptationUsage = await getAdaptationAiUsageStatus(db, { emailNorm, portfolioId });
      const aiSnapshot = serializeAiSnapshotMeta(snapshot, {
        source: 'cache',
        type: 'adaptation',
        segment: 'suggestion',
        portfolioFingerprint: snapshot.portfolioFingerprint,
      });

      return res.json({
        ...snapshotValue,
        ...(snapshotValue.proposal
          ? {
              proposal: synchronizeRebalanceProposalNarrative(snapshotValue.proposal, {
                currentHoldings: doc.result.holdings,
                currentAllocation: doc.result.asset_allocation,
                riskProfileResult: investorDefaults.result,
                contentLocale,
                sourceContentLocale:
                  snapshotValue.proposal.narrativeNormalization?.contentLocale || snapshotValue.diagnostics?.locale || null,
                trustedWarnings: snapshotValue.proposal.warnings,
              }),
            }
          : {}),
        traceId,
        applyToken,
        adaptationUsage,
        aiSnapshot,
      });
    } catch (error) {
      logger.error('[%s] rebalance/adaptation/resume failed: %s', traceId, error?.message || String(error));
      return handleApiError(res, error, '/portfolio/rebalance/adaptation/resume');
    }
  });

  router.post('/rebalance/adaptation/discard', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });
    const traceId = `rb-discard-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req));
      if (!doc?.result) {
        return res.status(404).json({ error: 'No saved portfolio available.', traceId });
      }

      const draft = doc.rebalanceDraft && typeof doc.rebalanceDraft === 'object' ? doc.rebalanceDraft : null;
      if (draft?.mode !== 'adaptation') {
        return res.json({ discarded: false, traceId });
      }

      const draftIdentity = draft.traceId
        ? { 'rebalanceDraft.traceId': draft.traceId }
        : { 'rebalanceDraft.tokenHash': draft.tokenHash };
      const updateResult = await db.collection('portfolios').updateOne(
        {
          _id: doc._id,
          userEmail: emailNorm,
          'rebalanceDraft.mode': 'adaptation',
          ...draftIdentity,
        },
        { $unset: { rebalanceDraft: '' } }
      );

      if (updateResult.matchedCount !== 1) {
        return res.status(409).json({ error: 'Saved adaptation is no longer current.', traceId });
      }

      return res.json({ discarded: true, traceId });
    } catch (error) {
      logger.error('[%s] rebalance/adaptation/discard failed: %s', traceId, error?.message || String(error));
      return handleApiError(res, error, '/portfolio/rebalance/adaptation/discard');
    }
  });

  router.post('/rebalance/direct-suggest', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });
    const traceId = `rb-direct-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const startedAtMs = Date.now();
    let portfolioAuditContext = null;

    try {
      logger.info('[%s] rebalance/direct-suggest start', traceId);
      const body = req.body && typeof req.body === 'object' ? req.body : {};

      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req));
      if (!doc?.result || !Array.isArray(doc?.result?.holdings) || doc.result.holdings.length === 0) {
        logger.info('[%s] rebalance/direct-suggest no portfolio found', traceId);
        return res.status(404).json({ error: 'No saved portfolio available for adaptation.', traceId });
      }

      portfolioAuditContext = createPortfolioAuditContext({
        flow: 'portfolio_rebalance_direct_suggest',
        traceId,
        userEmail: emailNorm,
        portfolioId: doc._id,
      });
      await initializePortfolioAudit(portfolioAuditContext, { aiUsed: false });
      await writePortfolioAuditJson(portfolioAuditContext, 'input.json', {
        savedPortfolio: doc,
        adjustmentRequest: body.adjustmentRequest,
      });
      await writePortfolioAuditJson(portfolioAuditContext, 'risk-profile.json', {
        used: false,
        reason: 'direct instrument edits are user-directed and use technical validation only',
      });
      await writePortfolioAuditJson(portfolioAuditContext, 'universe.json', {
        used: false,
        reason: 'direct adaptation validates only the submitted instruments and current holdings',
      });

      const contentLocale = await loadUserContentLocale(db, emailNorm);
      const baseCurrency = getRequiredPortfolioBaseCurrencyFromDoc(doc);
      const result = await buildDirectRebalanceSuggestion({
        db,
        doc,
        adjustmentRequestInput: body.adjustmentRequest,
        contentLocale,
        baseCurrency,
        portfolioInput: doc.portfolioInput,
        traceId,
        resolvePortfolioAssetMap,
        getFxRate,
        resolveClassicUniverseMembershipFilter,
        universeSetId: DEFAULT_UNIVERSE_SET_ID,
        universeTaxonomyId: DEFAULT_UNIVERSE_TAXONOMY_ID,
        createRebalanceApplyTokenPayload,
        enrichProposalHoldings,
        getWholeShareAmountIssueHoldings,
        getIncompleteEnrichedHoldings,
        buildWholeShareAmountIssuePayload,
      });

      if (result.status !== 200) {
        await writePortfolioAuditJson(portfolioAuditContext, 'response.json', result.body);
        await completePortfolioAudit(portfolioAuditContext, {
          status: result.status >= 500 ? 'failed' : 'rejected',
          httpStatus: result.status,
          details: { aiUsed: false, error: result.body?.error || null },
        });
        return res.status(result.status).json(result.body);
      }

      if (result.rebalanceDraft) {
        await db.collection('portfolios').updateOne(
          { _id: doc._id, userEmail: emailNorm },
          {
            $set: {
              rebalanceDraft: result.rebalanceDraft,
            },
          }
        );
      } else {
        await db
          .collection('portfolios')
          .updateOne({ _id: doc._id, userEmail: emailNorm }, { $unset: { rebalanceDraft: '' } });
      }
      await writePortfolioAuditJson(portfolioAuditContext, 'final-proposal.json', result.body?.proposal || null);
      await writePortfolioAuditJson(portfolioAuditContext, 'response.json', result.body);
      await writePersistedPortfolioAudit(portfolioAuditContext, db, { _id: doc._id, userEmail: emailNorm });
      await completePortfolioAudit(portfolioAuditContext, {
        status: result.body?.diagnostics?.noAction === true ? 'no_action' : 'proposal_ready',
        httpStatus: 200,
        portfolioId: doc._id,
        details: {
          aiUsed: false,
          applyRequired: result.body?.diagnostics?.noAction !== true,
          ...(result.body?.diagnostics?.reason ? { reason: result.body.diagnostics.reason } : {}),
        },
      });

      logger.info(
        '[%s] rebalance/direct-suggest done=%s',
        traceId,
        JSON.stringify({
          ...result.logContext,
          elapsedMs: Date.now() - startedAtMs,
        })
      );

      return res.json({
        ...result.body,
        asOf: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[%s] rebalance/direct-suggest failed: %s', traceId, error?.message || String(error));
      await writePortfolioAuditJson(portfolioAuditContext, 'error.json', {
        code: error?.code || null,
        message: error?.message || String(error),
      });
      await completePortfolioAudit(portfolioAuditContext, {
        status: 'failed',
        details: { aiUsed: false, error: error?.code || null },
      });
      return handleApiError(res, error, '/portfolio/rebalance/direct-suggest');
    }
  });

  router.post('/rebalance/suggest', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });
    const traceId = `rb-suggest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const startedAtMs = Date.now();

    try {
      logger.info('[%s] rebalance/suggest start', traceId);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const adjustmentRequest = normalizeAdjustmentRequest(body.adjustmentRequest);
      const isAdaptationRequest = adjustmentRequest.hasRequest === true || body.mode === 'adapt';
      if (body.mode === 'adapt' && !adjustmentRequest.hasRequest) {
        return res.status(400).json({
          error: 'ADAPTATION_REQUEST_EMPTY',
          message: 'Provide at least one valid preference, note, or ISIN constraint.',
          adjustmentRequest,
          traceId,
        });
      }

      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req));
      if (!doc?.result || !Array.isArray(doc?.result?.holdings) || doc.result.holdings.length === 0) {
        logger.info('[%s] rebalance/suggest no portfolio found', traceId);
        return res.status(404).json({ error: 'No saved portfolio available for rebalance.', traceId });
      }

      const adaptationRequestKey = isAdaptationRequest ? `${emailNorm}:${String(doc._id)}` : null;
      if (adaptationRequestKey && guidedAdaptationInFlight.has(adaptationRequestKey)) {
        return res.status(409).json({
          error: 'ADAPTATION_AI_REQUEST_IN_PROGRESS',
          message: 'A guided modification is already being generated for this portfolio.',
          traceId,
        });
      }

      if (adaptationRequestKey) guidedAdaptationInFlight.add(adaptationRequestKey);
      let result;
      try {
        result = await buildGuidedRebalanceSuggestion({
          app: req.app,
          db,
          emailNorm,
          doc,
          adjustmentRequest,
          isAdaptationRequest,
          traceId,
          startedAtMs,
          logger,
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
          enrichProposalHoldings,
          getWholeShareAmountIssueHoldings,
          buildWholeShareAmountIssuePayload,
          getIncompleteEnrichedHoldings,
          buildPortfolioAiFingerprint,
          findFreshAiSnapshot,
          getAdaptationAiUsageStatus,
          serializeAiSnapshotMeta,
          withAiSnapshotMeta,
          createRebalanceApplyTokenPayload,
          saveAiSnapshot,
          resolvePortfolioAssetMap,
          resolveClassicUniverseMembershipFilter,
          getFxRate,
          universeSetId: DEFAULT_UNIVERSE_SET_ID,
          universeTaxonomyId: DEFAULT_UNIVERSE_TAXONOMY_ID,
          guidedAdaptAiTimeoutMs: GUIDED_ADAPT_AI_TIMEOUT_MS,
          rebalanceAiTimeoutMs: REBALANCE_AI_TIMEOUT_MS,
        });
      } finally {
        if (adaptationRequestKey) guidedAdaptationInFlight.delete(adaptationRequestKey);
      }

      return res.status(result.status).json(result.body);
    } catch (error) {
      logger.error('[%s] rebalance/suggest failed: %s', traceId, error?.message || String(error));
      return handleApiError(res, error, '/portfolio/rebalance/suggest');
    }
  });

  router.post('/rebalance/apply', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });
    const traceId = `rb-apply-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const startedAtMs = Date.now();

    try {
      logger.info('[%s] rebalance/apply start', traceId);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const applyToken = typeof body.applyToken === 'string' ? body.applyToken.trim() : '';
      if (!applyToken) {
        logger.info('[%s] rebalance/apply missing token', traceId);
        return res.status(400).json({ error: 'Missing apply token.', traceId });
      }

      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req));
      if (!doc) {
        logger.info('[%s] rebalance/apply portfolio not found', traceId);
        return res.status(404).json({ error: 'Portfolio not found.', traceId });
      }

      const result = await applyRebalanceDraft({
        db,
        emailNorm,
        doc,
        applyToken,
        traceId,
        startedAtMs,
        logger,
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
      });

      return res.status(result.status).json(result.body);
    } catch (error) {
      logger.error('[%s] rebalance/apply failed: %s', traceId, error?.message || String(error));
      return handleApiError(res, error, '/portfolio/rebalance/apply');
    }
  });

  return router;
}

module.exports = {
  createPortfolioRebalanceRouter,
};
