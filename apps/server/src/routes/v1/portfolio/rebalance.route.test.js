const express = require('express');
const request = require('supertest');

const { buildAiReallocationContextEvidence } = require('../../../services/portfolioAiReallocationPolicy.service');

const { getRiskProfileQuestionnaire, scoreRiskProfileAnswers } = require('../../../services/investorRiskProfile.service');

function savedProfile() {
  const answers = Object.fromEntries(
    getRiskProfileQuestionnaire().sections.flatMap((section) =>
      section.questions.map((q) => [q.id, q.type === 'multi_select' ? [q.answers[0].id] : q.answers[0].id])
    )
  );
  const scored = scoreRiskProfileAnswers(answers);
  return { answers: scored.answers, scores: scored.scores, result: scored.deterministicResult };
}

const { createPortfolioRebalanceRouter } = require('./rebalance.route');

function createApp({
  buildGuidedRebalanceSuggestionImpl = async () => ({
    status: 200,
    body: { proposal: { holdings: [] } },
  }),
  buildConstrainedAlternativeSuggestionImpl = async () => ({
    status: 200,
    body: { mode: 'constrained_alternative', applyToken: null },
  }),
} = {}) {
  const doc = {
    _id: 'portfolio-1',
    createdAt: new Date('2026-07-01T00:00:00.000Z'),
    result: { holdings: [{ isin: 'IE00B4L5Y983', weight: 100 }] },
  };
  const buildGuidedRebalanceSuggestion = jest.fn(buildGuidedRebalanceSuggestionImpl);
  const buildConstrainedAlternativeSuggestion = jest.fn(buildConstrainedAlternativeSuggestionImpl);
  const normalizeAdjustmentRequest = jest.fn((value) => ({
    hasRequest: Boolean(value?.note),
    note: value?.note || '',
  }));
  const app = express();
  app.use(express.json());
  app.locals.db = {};
  app.use(
    createPortfolioRebalanceRouter({
      requireInternalJwt: (_req, _res, next) => next(),
      normalizeEmail: () => 'user@example.com',
      getPortfolioSelectionFromRequest: () => ({ portfolioId: 'portfolio-1' }),
      handleApiError: jest.fn(),
      logger: { info: jest.fn(), error: jest.fn() },
      findRequestedPortfolio: jest.fn(async () => doc),
      normalizeAdjustmentRequest,
      buildConstrainedAlternativeSuggestion,
      buildGuidedRebalanceSuggestion,
    })
  );

  return {
    app,
    buildConstrainedAlternativeSuggestion,
    buildGuidedRebalanceSuggestion,
    doc,
  };
}

describe('portfolio rebalance availability', () => {
  test('allows a standard rebalance for a recent portfolio after frontend confirmation', async () => {
    const { app, buildGuidedRebalanceSuggestion } = createApp();

    const response = await request(app).post('/rebalance/suggest').send({});

    expect(response.status).toBe(200);
    expect(buildGuidedRebalanceSuggestion).toHaveBeenCalledTimes(1);
  });

  test('keeps the explicit adaptation flow unchanged', async () => {
    const { app, buildGuidedRebalanceSuggestion } = createApp();

    const response = await request(app)
      .post('/rebalance/suggest')
      .send({ mode: 'adapt', adjustmentRequest: { note: 'Riduci una posizione.' } });

    expect(response.status).toBe(200);
    expect(buildGuidedRebalanceSuggestion).toHaveBeenCalledTimes(1);
  });

  test('exposes the constrained alternative through an isolated endpoint', async () => {
    const { app, buildConstrainedAlternativeSuggestion, buildGuidedRebalanceSuggestion } = createApp();

    const response = await request(app).post('/rebalance/constrained-alternative').send({});

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ mode: 'constrained_alternative', applyToken: null });
    expect(buildConstrainedAlternativeSuggestion).toHaveBeenCalledTimes(1);
    expect(buildGuidedRebalanceSuggestion).not.toHaveBeenCalled();
  });

  test('blocks a concurrent guided adaptation for the same user and portfolio', async () => {
    let finishFirstRequest;
    const firstResult = new Promise((resolve) => {
      finishFirstRequest = resolve;
    });
    const { app, buildGuidedRebalanceSuggestion } = createApp({
      buildGuidedRebalanceSuggestionImpl: () => firstResult,
    });

    const firstRequest = request(app)
      .post('/rebalance/suggest')
      .send({ mode: 'adapt', adjustmentRequest: { note: 'Riduci una posizione.' } });
    const firstResponsePromise = firstRequest.then((response) => response);
    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    const secondResponse = await request(app)
      .post('/rebalance/suggest')
      .send({ mode: 'adapt', adjustmentRequest: { note: 'Aumenta la crescita.' } });

    expect(secondResponse.status).toBe(409);
    expect(secondResponse.body.error).toBe('ADAPTATION_AI_REQUEST_IN_PROGRESS');
    expect(buildGuidedRebalanceSuggestion).toHaveBeenCalledTimes(1);

    finishFirstRequest({
      status: 200,
      body: { proposal: { holdings: [] } },
    });
    await expect(firstResponsePromise).resolves.toEqual(expect.objectContaining({ status: 200 }));
  });
});

describe('portfolio adaptation preview resume', () => {
  function createResumeApp({ snapshot = null, investorDefaults = savedProfile(), contentLocale = 'it' } = {}) {
    const updateOne = jest.fn(async () => ({ matchedCount: 1 }));
    const doc = {
      _id: 'portfolio-1',
      updatedAt: new Date('2026-07-25T19:47:42.575Z'),
      portfolioInput: { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: 'auto' },
      result: { holdings: [{ isin: 'IE00B4L5Y983', weight: 100 }] },
      rebalanceDraft: {
        mode: 'adaptation',
        source: 'adaptation',
        traceId: 'rb-suggest-1',
        proposal: { holdings: [{ isin: 'IE00B4L5Y983', weight: 100 }] },
        validationUniverse: [{ isin: 'IE00B4L5Y983' }],
      },
    };
    doc.rebalanceDraft.aiReallocationContext = buildAiReallocationContextEvidence({
      investorDefaults,
      portfolioInput: doc.portfolioInput,
    });
    const snapshotValue = snapshot?.value;
    if (snapshotValue) snapshotValue.aiReallocationContext = doc.rebalanceDraft.aiReallocationContext;
    const db = {
      collection: jest.fn(() => ({ updateOne })),
    };
    const findLatestFreshAiSnapshotForPortfolioState = jest.fn(async () => snapshot);
    const createRebalanceApplyTokenPayload = jest.fn(() => ({
      applyToken: 'raw-apply-token',
      applyTokenHash: 'hashed-apply-token',
      applyTokenExpiresAt: new Date('2026-07-25T20:40:00.000Z'),
    }));
    const app = express();
    app.use(express.json());
    app.locals.db = db;
    app.use(
      createPortfolioRebalanceRouter({
        requireInternalJwt: (_req, _res, next) => next(),
        normalizeEmail: () => 'user@example.com',
        getPortfolioSelectionFromRequest: () => ({ portfolioId: 'portfolio-1' }),
        handleApiError: jest.fn(),
        logger: { info: jest.fn(), error: jest.fn() },
        findRequestedPortfolio: jest.fn(async () => doc),
        findLatestFreshAiSnapshotForPortfolioState,
        loadInvestorDefaults: jest.fn(async () => investorDefaults),
        loadUserContentLocale: jest.fn(async () => contentLocale),
        createRebalanceApplyTokenPayload,
        getAdaptationAiUsageStatus: jest.fn(async () => ({
          isAvailable: true,
          used: 1,
          limit: 2,
          remaining: 1,
        })),
        serializeAiSnapshotMeta: jest.fn(() => ({
          type: 'adaptation',
          source: 'cache',
        })),
      })
    );
    return { app, db, doc, findLatestFreshAiSnapshotForPortfolioState, createRebalanceApplyTokenPayload, updateOne };
  }

  test('rejects resume without a calculated questionnaire before reading cache or rotating a token', async () => {
    const { app, findLatestFreshAiSnapshotForPortfolioState, updateOne } = createResumeApp({ investorDefaults: null });
    const response = await request(app).post('/rebalance/adaptation/resume').send({ portfolioId: 'portfolio-1' });
    expect(response.status).toBe(409);
    expect(response.body.error).toBe('PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED');
    expect(findLatestFreshAiSnapshotForPortfolioState).not.toHaveBeenCalled();
    expect(updateOne).not.toHaveBeenCalled();
  });
  test('does not treat a manual draft as an AI recovery requiring a questionnaire', async () => {
    const { app, doc, updateOne, findLatestFreshAiSnapshotForPortfolioState } = createResumeApp({ investorDefaults: null });
    doc.rebalanceDraft.source = 'adaptation_direct';
    doc.rebalanceDraft.adjustmentRequest = { note: 'Manual position update' };
    const response = await request(app).post('/rebalance/adaptation/resume').send({ portfolioId: 'portfolio-1' });
    expect(response.status).toBe(404);
    expect(response.body.adjustmentRequest).toBeUndefined();
    expect(updateOne).not.toHaveBeenCalled();
    expect(findLatestFreshAiSnapshotForPortfolioState).not.toHaveBeenCalled();
  });

  test('restores the latest current adaptation and rotates only the apply token', async () => {
    const snapshot = {
      _id: 'snapshot-1',
      portfolioFingerprint: 'fingerprint-1',
      value: {
        traceId: 'rb-suggest-1',
        mode: 'adapt',
        proposal: {
          asset_allocation: { equities: 75, bonds: 25, commodities: 0, cash: 0 },
          holdings: [{ isin: 'IE00B4L5Y983', weight: 75 }],
        },
      },
    };
    const { app, findLatestFreshAiSnapshotForPortfolioState, updateOne } = createResumeApp({ snapshot });

    const response = await request(app).post('/rebalance/adaptation/resume').send({ portfolioId: 'portfolio-1' });

    expect(response.status).toBe(200);
    expect(response.body.applyToken).toBe('raw-apply-token');
    expect(response.body.proposal.asset_allocation.equities).toBe(75);
    expect(findLatestFreshAiSnapshotForPortfolioState).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        emailNorm: 'user@example.com',
        portfolioId: 'portfolio-1',
        type: 'adaptation',
        segment: 'suggestion',
      })
    );
    expect(updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: 'portfolio-1',
        userEmail: 'user@example.com',
        'rebalanceDraft.traceId': 'rb-suggest-1',
      }),
      expect.objectContaining({
        $set: expect.objectContaining({
          'rebalanceDraft.tokenHash': 'hashed-apply-token',
          'rebalanceDraft.snapshotId': 'snapshot-1',
        }),
      })
    );
  });

  test('does not expose a draft when no current snapshot exists', async () => {
    const { app, updateOne } = createResumeApp();

    const response = await request(app).post('/rebalance/adaptation/resume').send({ portfolioId: 'portfolio-1' });

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('No saved adaptation available.');
    expect(updateOne).not.toHaveBeenCalled();
  });

  test.each([
    ['it', 'en', 'Le strategie tematiche possono oscillare più del mercato globale.'],
    ['en', 'it', 'Thematic strategies can fluctuate more than the broad market.'],
    [null, 'en', 'Le strategie tematiche possono oscillare più del mercato globale.'],
  ])('resumes an adaptation in the current language with saved source %s → %s', async (source, target, strategy) => {
    const criticalWarning = 'Execution must respect the acknowledged all-equity override.';
    const snapshot = {
      _id: 'snapshot-1',
      value: {
        traceId: 'rb-suggest-1',
        diagnostics: { locale: source },
        proposal: {
          strategy_en: strategy,
          holdings: [{ isin: 'IE00B4L5Y983', weight: 75 }],
          asset_allocation: { equities: 75, bonds: 25, commodities: 0, cash: 0 },
          execution: { complete: false },
          warnings: [
            criticalWarning,
            'Importi e quantità di alcuni strumenti non sono ancora verificati.',
            'Amounts and quantities for some investments have not yet been verified.',
          ],
        },
      },
    };
    const { app, doc, updateOne } = createResumeApp({ snapshot, contentLocale: target });
    const financialState = JSON.parse(JSON.stringify(doc.result));
    const savedProposal = JSON.parse(JSON.stringify(snapshot.value.proposal));
    const warning =
      target === 'en'
        ? 'Amounts and quantities for some investments have not yet been verified.'
        : 'Importi e quantità di alcuni strumenti non sono ancora verificati.';

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await request(app).post('/rebalance/adaptation/resume').send({ portfolioId: 'portfolio-1' });
      expect(response.status).toBe(200);
      expect(response.body.proposal.strategy_en).not.toContain(strategy);
      expect(response.body.proposal.strategy_en).toContain(target === 'en' ? 'credit risk' : 'rischio di credito');
      expect(response.body.proposal.warnings.filter((text) => /verificati|verified/.test(text))).toEqual([warning]);
      expect(response.body.proposal.warnings).toContain(criticalWarning);
      expect(response.body.proposal.narrativeNormalization.contentLocale).toBe(target);
      expect(response.body.proposal.holdings).toEqual(savedProposal.holdings);
      expect(response.body.proposal.execution).toEqual(savedProposal.execution);
      expect(response.body.adaptationUsage).toMatchObject({ used: 1, limit: 2, remaining: 1 });
      expect(response.body.applyToken).toBe('raw-apply-token');
    }
    expect(doc.result).toEqual(financialState);
    expect(snapshot.value.proposal).toEqual(savedProposal);
    for (const [, update] of updateOne.mock.calls) {
      expect(Object.keys(update.$set).sort()).toEqual([
        'rebalanceDraft.createdAt',
        'rebalanceDraft.expiresAt',
        'rebalanceDraft.snapshotId',
        'rebalanceDraft.tokenHash',
      ]);
    }
  });

  test.each(['adaptation', null])(
    'restores a blocked adaptation without a token or writes when saved draft source is %s',
    async (draftSource) => {
      const snapshot = {
        _id: 'snapshot-blocked',
        portfolioFingerprint: 'fingerprint-blocked',
        value: {
          traceId: 'rb-suggest-1',
          diagnostics: { mode: 'adaptation', executionBlocked: true },
          proposal: { holdings: [{ isin: 'IE00B4L5Y983', weight: 100 }] },
        },
      };
      const { app, doc, updateOne, createRebalanceApplyTokenPayload } = createResumeApp({ snapshot });
      if (draftSource) doc.rebalanceDraft.source = draftSource;
      else delete doc.rebalanceDraft;
      const draftBefore = doc.rebalanceDraft;

      const response = await request(app).post('/rebalance/adaptation/resume').send({ portfolioId: 'portfolio-1' });

      expect(response.status).toBe(200);
      expect(response.body.applyToken).toBeNull();
      expect(response.body.diagnostics.executionBlocked).toBe(true);
      expect(response.body.proposal.holdings).toEqual(snapshot.value.proposal.holdings);
      expect(response.body.proposal.narrativeFacts.version).toBe('rebalance_narrative_facts_v4');
      expect(response.body.aiSnapshot.source).toBe('cache');
      expect(response.body.adaptationUsage.used).toBe(1);
      expect(createRebalanceApplyTokenPayload).not.toHaveBeenCalled();
      expect(updateOne).not.toHaveBeenCalled();
      expect(doc.rebalanceDraft).toBe(draftBefore);
    }
  );
});

describe('portfolio adaptation preview discard', () => {
  function createDiscardApp({ draftMode = 'adaptation', portfolioExists = true } = {}) {
    const updateOne = jest.fn(async () => ({ matchedCount: 1 }));
    const doc = portfolioExists
      ? {
          _id: 'portfolio-1',
          result: { holdings: [{ isin: 'IE00B4L5Y983', weight: 100 }] },
          rebalanceDraft: {
            mode: draftMode,
            source: draftMode === 'adaptation' ? 'adaptation' : 'ai_snapshot',
            traceId: 'rb-suggest-1',
            tokenHash: 'hashed-apply-token',
            proposal: { holdings: [{ isin: 'IE00B4L5Y983', weight: 100 }] },
          },
        }
      : null;
    const db = {
      collection: jest.fn(() => ({ updateOne })),
    };
    const app = express();
    app.use(express.json());
    app.locals.db = db;
    app.use(
      createPortfolioRebalanceRouter({
        requireInternalJwt: (_req, _res, next) => next(),
        normalizeEmail: () => 'user@example.com',
        getPortfolioSelectionFromRequest: () => ({ portfolioId: 'portfolio-1' }),
        handleApiError: jest.fn(),
        logger: { info: jest.fn(), error: jest.fn() },
        findRequestedPortfolio: jest.fn(async () => doc),
      })
    );
    return { app, updateOne };
  }

  test('removes only the pending adaptation draft', async () => {
    const { app, updateOne } = createDiscardApp();

    const response = await request(app).post('/rebalance/adaptation/discard').send({ portfolioId: 'portfolio-1' });

    expect(response.status).toBe(200);
    expect(response.body.discarded).toBe(true);
    expect(updateOne).toHaveBeenCalledWith(
      {
        _id: 'portfolio-1',
        userEmail: 'user@example.com',
        'rebalanceDraft.mode': 'adaptation',
        'rebalanceDraft.traceId': 'rb-suggest-1',
      },
      { $unset: { rebalanceDraft: '' } }
    );
  });

  test('does not remove a standard rebalance draft', async () => {
    const { app, updateOne } = createDiscardApp({ draftMode: 'review' });

    const response = await request(app).post('/rebalance/adaptation/discard').send({ portfolioId: 'portfolio-1' });

    expect(response.status).toBe(200);
    expect(response.body.discarded).toBe(false);
    expect(updateOne).not.toHaveBeenCalled();
  });

  test('returns not found without altering data when the portfolio is missing', async () => {
    const { app, updateOne } = createDiscardApp({ portfolioExists: false });

    const response = await request(app).post('/rebalance/adaptation/discard').send({ portfolioId: 'portfolio-1' });

    expect(response.status).toBe(404);
    expect(updateOne).not.toHaveBeenCalled();
  });
});

describe('portfolio rebalance preview resume', () => {
  function createResumeApp({
    snapshot = null,
    proposal = true,
    investorDefaults = savedProfile(),
    contentLocale = 'it',
  } = {}) {
    const updateOne = jest.fn(async () => ({ matchedCount: 1 }));
    const doc = {
      _id: 'portfolio-1',
      updatedAt: new Date('2026-07-25T19:47:42.575Z'),
      portfolioInput: { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: 'auto' },
      result: { holdings: [{ isin: 'IE00B4L5Y983', weight: 100 }] },
      rebalanceDraft: {
        mode: 'review',
        source: 'rebalance',
        traceId: 'rb-suggest-1',
        proposal: { holdings: [{ isin: 'IE00B4L5Y983', weight: 75 }] },
        validationUniverse: [{ isin: 'IE00B4L5Y983' }],
      },
    };
    doc.rebalanceDraft.aiReallocationContext = buildAiReallocationContextEvidence({
      investorDefaults,
      portfolioInput: doc.portfolioInput,
    });
    const snapshotValue = snapshot?.value;
    if (snapshotValue) snapshotValue.aiReallocationContext = doc.rebalanceDraft.aiReallocationContext;
    const db = {
      collection: jest.fn(() => ({ updateOne })),
    };
    const findLatestFreshAiSnapshotForPortfolioState = jest.fn(async () => snapshot);
    const app = express();
    app.use(express.json());
    app.locals.db = db;
    app.use(
      createPortfolioRebalanceRouter({
        requireInternalJwt: (_req, _res, next) => next(),
        normalizeEmail: () => 'user@example.com',
        getPortfolioSelectionFromRequest: () => ({ portfolioId: 'portfolio-1' }),
        handleApiError: jest.fn(),
        logger: { info: jest.fn(), error: jest.fn() },
        findRequestedPortfolio: jest.fn(async () => doc),
        findLatestFreshAiSnapshotForPortfolioState,
        loadInvestorDefaults: jest.fn(async () => investorDefaults),
        loadUserContentLocale: jest.fn(async () => contentLocale),
        createRebalanceApplyTokenPayload: jest.fn(() => ({
          applyToken: 'raw-apply-token',
          applyTokenHash: 'hashed-apply-token',
          applyTokenExpiresAt: new Date('2026-07-25T20:40:00.000Z'),
        })),
        serializeAiSnapshotMeta: jest.fn(() => ({
          isFresh: true,
          type: 'rebalance',
          source: 'cache',
          portfolioFingerprint: 'fingerprint-1',
          createdAt: '2026-07-25T19:50:00.000Z',
          expiresAt: '2026-08-24T19:50:00.000Z',
        })),
      })
    );
    return { app, doc, findLatestFreshAiSnapshotForPortfolioState, updateOne, proposal };
  }

  test.each([false, true])(
    'requires fresh profile evidence even for non-applicable snapshots (blocked=%s)',
    async (blocked) => {
      const investorDefaults = savedProfile();
      const snapshot = {
        _id: 'snapshot-1',
        value: {
          traceId: 'rb-suggest-1',
          proposal: blocked ? { holdings: [] } : null,
          diagnostics: { executionBlocked: blocked },
        },
      };
      const { app, updateOne } = createResumeApp({ snapshot, investorDefaults });
      investorDefaults.result.profile.score += 1;
      const response = await request(app).post('/rebalance/resume').send({ portfolioId: 'portfolio-1' });
      expect(response.status).toBe(409);
      expect(response.body.error).toBe('PORTFOLIO_AI_REALLOCATION_REFRESH_REQUIRED');
      expect(updateOne).not.toHaveBeenCalled();
    }
  );
  test('requires regeneration for legacy no-action snapshots without server context evidence', async () => {
    const snapshot = { _id: 'snapshot-1', value: { proposal: null, diagnostics: { mode: 'no_action' } } };
    const { app, updateOne } = createResumeApp({ snapshot });
    delete snapshot.value.aiReallocationContext;
    const response = await request(app).post('/rebalance/resume').send({ portfolioId: 'portfolio-1' });
    expect(response.status).toBe(409);
    expect(response.body.reason).toBe('legacy_draft_without_context_evidence');
    expect(updateOne).not.toHaveBeenCalled();
  });

  test('rejects resume without a calculated questionnaire before reading cache or rotating a token', async () => {
    const { app, findLatestFreshAiSnapshotForPortfolioState, updateOne } = createResumeApp({ investorDefaults: null });
    const response = await request(app).post('/rebalance/resume').send({ portfolioId: 'portfolio-1' });
    expect(response.status).toBe(409);
    expect(response.body.error).toBe('PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED');
    expect(findLatestFreshAiSnapshotForPortfolioState).not.toHaveBeenCalled();
    expect(updateOne).not.toHaveBeenCalled();
  });

  test('reopens the saved rebalance and rotates the apply token without generating it again', async () => {
    const snapshot = {
      _id: 'snapshot-1',
      portfolioFingerprint: 'fingerprint-1',
      value: {
        traceId: 'rb-suggest-1',
        mode: 'rebalance',
        proposal: {
          asset_allocation: { equities: 75, bonds: 25, commodities: 0, cash: 0 },
          holdings: [{ isin: 'IE00B4L5Y983', weight: 75 }],
        },
      },
    };
    const { app, findLatestFreshAiSnapshotForPortfolioState, updateOne } = createResumeApp({ snapshot });

    const response = await request(app).post('/rebalance/resume').send({ portfolioId: 'portfolio-1' });

    expect(response.status).toBe(200);
    expect(response.body.applyToken).toBe('raw-apply-token');
    expect(response.body.proposal.asset_allocation.equities).toBe(75);
    expect(response.body.aiSnapshot.source).toBe('cache');
    expect(findLatestFreshAiSnapshotForPortfolioState).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        emailNorm: 'user@example.com',
        portfolioId: 'portfolio-1',
        type: 'rebalance',
        segment: 'suggestion',
      })
    );
    expect(updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: 'portfolio-1',
        userEmail: 'user@example.com',
        'rebalanceDraft.traceId': 'rb-suggest-1',
      }),
      expect.objectContaining({
        $set: expect.objectContaining({
          'rebalanceDraft.tokenHash': 'hashed-apply-token',
          'rebalanceDraft.snapshotId': 'snapshot-1',
        }),
      })
    );
  });

  test('reopens a saved no-action result without creating an apply token', async () => {
    const snapshot = {
      _id: 'snapshot-1',
      portfolioFingerprint: 'fingerprint-1',
      value: {
        traceId: 'rb-suggest-1',
        mode: 'rebalance',
        diagnostics: { mode: 'no_action', noAction: true },
        proposal: null,
      },
    };
    const { app, updateOne } = createResumeApp({ snapshot });

    const response = await request(app).post('/rebalance/resume').send({ portfolioId: 'portfolio-1' });

    expect(response.status).toBe(200);
    expect(response.body.proposal).toBeNull();
    expect(response.body.applyToken).toBeNull();
    expect(updateOne).not.toHaveBeenCalled();
  });

  test.each([
    ['it', 'en', false],
    ['en', 'en', true],
    [undefined, undefined, false],
  ])(
    'resumes rebalance using proposal locale %s before snapshot locale %s (preserve=%s)',
    async (proposalLocale, snapshotLocale, preserve) => {
      const strategy = 'Thematic strategies can fluctuate more than the broad market.';
      const snapshot = {
        _id: 'snapshot-1',
        value: {
          traceId: 'rb-suggest-1',
          diagnostics: { locale: snapshotLocale },
          proposal: {
            strategy_en: strategy,
            narrativeNormalization: { contentLocale: proposalLocale },
            holdings: [{ isin: 'IE00B4L5Y983', weight: 75 }],
            asset_allocation: { equities: 75, bonds: 25, commodities: 0, cash: 0 },
          },
        },
      };
      const { app, doc, updateOne } = createResumeApp({ snapshot, contentLocale: 'en' });
      const financialState = JSON.parse(JSON.stringify(doc.result));
      const response = await request(app).post('/rebalance/resume').send({ portfolioId: 'portfolio-1' });
      expect(response.status).toBe(200);
      expect(response.body.proposal.strategy_en === strategy).toBe(preserve);
      expect(response.body.proposal.strategy_en.includes('credit risk')).toBe(!preserve);
      expect(response.body.proposal.narrativeNormalization.contentLocale).toBe('en');
      expect(response.body.proposal.holdings).toEqual(snapshot.value.proposal.holdings);
      expect(response.body.applyToken).toBe('raw-apply-token');
      expect(doc.result).toEqual(financialState);
      expect(updateOne).toHaveBeenCalledTimes(1);
    }
  );

  test('reopens a suspended rebalance without requiring or creating an apply draft', async () => {
    const snapshot = {
      _id: 'snapshot-blocked',
      portfolioFingerprint: 'fingerprint-blocked',
      value: {
        traceId: 'rb-suggest-blocked',
        diagnostics: { mode: 'review', executionBlocked: true },
        proposal: { holdings: [{ isin: 'IE00B4L5Y983', weight: 100 }] },
      },
    };
    const { app, updateOne } = createResumeApp({ snapshot });

    const response = await request(app).post('/rebalance/resume').send({ portfolioId: 'portfolio-1' });

    expect(response.status).toBe(200);
    expect(response.body.applyToken).toBeNull();
    expect(response.body.diagnostics.executionBlocked).toBe(true);
    expect(updateOne).not.toHaveBeenCalled();
  });

  test('does not expose a rebalance when no current snapshot exists', async () => {
    const { app, updateOne } = createResumeApp();

    const response = await request(app).post('/rebalance/resume').send({ portfolioId: 'portfolio-1' });

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('No saved rebalance available.');
    expect(updateOne).not.toHaveBeenCalled();
  });
});
