const express = require('express');
const request = require('supertest');
const { ObjectId } = require('mongodb');
const { createPortfolioContextRouter } = require('./context.route');
const { normalizePortfolioObjectId } = require('../../../services/portfolioStore.service');
const { withCalculatedProfileEvidence } = require('../../../services/portfolioAiReallocationPolicy.testFixtures');

const id = '650000000000000000000001';
const context = { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: 'auto' };

function setup({
  profile = withCalculatedProfileEvidence(),
  input = { amount: 50000, baseCurrency: 'GBP' },
  email = 'owner@test.invalid',
} = {}) {
  const doc = {
    _id: new ObjectId(id),
    userEmail: 'owner@test.invalid',
    portfolioInput: input,
    result: { holdings: [{ isin: 'GB00BH4HKS39', qty: 100, weight: 100 }], execution: { investedAmount: 50000 } },
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-02-01'),
    rebalanceDraft: { source: 'rebalance', tokenHash: 'old-token', proposal: { holdings: [] } },
  };
  const findOne = jest.fn(async (filter) => (String(filter._id) === id && filter.userEmail === doc.userEmail ? doc : null));
  const updateOne = jest.fn(async () => ({ matchedCount: 1 }));
  const updateMany = jest.fn(async () => ({ modifiedCount: 2 }));
  const loadInvestorDefaults = jest.fn(async () => profile);
  const collection = jest.fn((name) => {
    if (name === 'portfolios') return { findOne, updateOne };
    if (name === 'portfolio_ai_snapshots') return { updateMany };
    throw new Error(`Unexpected collection ${name}`);
  });
  const app = express();
  app.use(express.json());
  app.locals.db = { collection };
  app.use(
    createPortfolioContextRouter({
      requireInternalJwt: (_req, _res, next) => next(),
      normalizeEmail: () => email,
      normalizePortfolioObjectId,
      loadInvestorDefaults,
      handleApiError: (res, error) => res.status(500).json({ error: error.message }),
    })
  );
  return { app, doc, profile, findOne, updateOne, updateMany, loadInvestorDefaults, collection };
}

async function version(app) {
  const response = await request(app).get('/context').query({ portfolioId: id });
  expect(response.status).toBe(200);
  return response.body.contextVersion;
}

describe('portfolio context read and completion', () => {
  test('completes a legacy null input without a Mongo dot-path error', async () => {
    const { app, updateOne } = setup({ input: null });
    const response = await request(app)
      .patch('/context')
      .send({ portfolioId: id, portfolioInput: context, expectedContextVersion: await version(app) });
    expect(response.status).toBe(200);
    expect(updateOne.mock.calls[0][0].portfolioInput).toBeNull();
    expect(updateOne.mock.calls[0][1].$set.portfolioInput).toEqual(context);
    expect(response.body.portfolioInput).toEqual(context);
  });
  test('returns legacy missing fields and existing values without inventing defaults or accessing market/AI services', async () => {
    const { app, doc, updateOne, updateMany, collection } = setup();
    const response = await request(app).get('/context').query({ portfolioId: id });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      portfolioId: id,
      portfolioInput: doc.portfolioInput,
      profile: { code: 'balanced' },
      contextStatus: {
        ready: false,
        missingFields: ['objective', 'horizonBucket', 'riskUsage'],
        nextSteps: ['complete_portfolio_context'],
      },
    });
    expect(response.body.contextVersion).toMatch(/^[a-f0-9]{64}$/);
    expect(updateOne).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
    expect(collection.mock.calls.every(([name]) => name === 'portfolios')).toBe(true);
  });

  test('allows saving context without a profile and returns the questionnaire next step', async () => {
    const { app, updateOne } = setup({ profile: null });
    const response = await request(app)
      .patch('/context')
      .send({ portfolioId: id, portfolioInput: context, expectedContextVersion: await version(app) });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      profile: null,
      contextStatus: { ready: false, missingFields: ['riskProfile'], nextSteps: ['complete_risk_profile'] },
    });
    expect(updateOne).toHaveBeenCalledTimes(1);
  });

  test.each(['get', 'patch'])(
    'checks ownership without revealing another owner or reading their profile (%s)',
    async (method) => {
      const { app, loadInvestorDefaults, updateOne } = setup({ email: 'other@test.invalid' });
      const response =
        method === 'get'
          ? await request(app).get('/context').query({ portfolioId: id })
          : await request(app).patch('/context').send({ portfolioId: id, portfolioInput: context });
      expect(response.status).toBe(404);
      expect(loadInvestorDefaults).not.toHaveBeenCalled();
      expect(updateOne).not.toHaveBeenCalled();
    }
  );

  test.each([undefined, '', 'invalid', '123456789012'])('rejects non-explicit/invalid ID %j', async (portfolioId) => {
    const { app, findOne } = setup();
    const response = await request(app).get('/context').query({ portfolioId });
    expect(response.status).toBe(400);
    expect(findOne).not.toHaveBeenCalled();
  });

  test('rejects unauthenticated requests', async () => {
    const { app, findOne } = setup({ email: null });
    expect((await request(app).get('/context').query({ portfolioId: id })).status).toBe(401);
    expect(findOne).not.toHaveBeenCalled();
  });

  test('only saves the three preferences and invalidates AI drafts/snapshots without changing financial state', async () => {
    const { app, doc, updateOne, updateMany } = setup();
    const original = JSON.stringify(doc);
    const oldVersion = await version(app);
    const response = await request(app)
      .patch('/context')
      .send({ portfolioId: id, portfolioInput: context, expectedContextVersion: oldVersion });
    expect(response.status).toBe(200);
    expect(response.body.contextStatus.ready).toBe(true);
    expect(response.body.contextVersion).not.toBe(oldVersion);
    expect(response.body.portfolioInput).toEqual({ ...doc.portfolioInput, ...context });
    expect(JSON.stringify(doc)).toBe(original);
    const [filter, update] = updateOne.mock.calls[0];
    expect(filter).toEqual({
      _id: doc._id,
      userEmail: doc.userEmail,
      portfolioInput: doc.portfolioInput,
      updatedAt: doc.updatedAt,
      contextRevision: { $exists: false },
    });
    expect(Object.keys(update.$set).sort()).toEqual(
      [
        'portfolioInput.objective',
        'portfolioInput.horizonBucket',
        'portfolioInput.riskUsage',
        'contextRevision',
        'contextUpdatedAt',
      ].sort()
    );
    expect(update.$unset).toEqual({ rebalanceDraft: '' });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ userEmail: doc.userEmail, portfolioId: id, status: 'completed' }),
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'invalidated', invalidationReason: 'portfolio_context_changed' }),
      })
    );
  });

  test('a no-op save keeps drafts, timestamps, quota and context version unchanged', async () => {
    const { app, updateOne, updateMany } = setup({ input: { ...context, amount: 50000 } });
    const oldVersion = await version(app);
    const response = await request(app)
      .patch('/context')
      .send({ portfolioId: id, portfolioInput: context, expectedContextVersion: oldVersion });
    expect(response.status).toBe(200);
    expect(response.body.contextVersion).toBe(oldVersion);
    expect(updateOne).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  test.each([
    [{ ...context, objective: 'invented' }, 'objective'],
    [{ ...context, horizonBucket: '10y' }, 'horizonBucket'],
    [{ ...context, riskUsage: 'balanced' }, 'riskUsage'],
    [{ ...context, objective: ' growth ' }, 'objective'],
    [{ ...context, amount: 1 }, 'amount'],
    [{ ...context, constructionOverride: {} }, 'constructionOverride'],
    [{ objective: 'growth' }, 'horizonBucket'],
    [[], 'portfolioInput'],
    [null, 'portfolioInput'],
    [{ ...context, riskUsage: 'all_equity' }, 'riskUsage'],
  ])('rejects invalid/extra input %j without writes', async (portfolioInput, field) => {
    const { app, updateOne, updateMany } = setup();
    const response = await request(app)
      .patch('/context')
      .send({ portfolioId: id, portfolioInput, expectedContextVersion: await version(app) });
    expect(response.status).toBe(400);
    expect(response.body.fields).toContain(field);
    expect(updateOne).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  test('rejects unapproved top-level updates', async () => {
    const { app, updateOne } = setup();
    const response = await request(app)
      .patch('/context')
      .send({
        portfolioId: id,
        portfolioInput: context,
        expectedContextVersion: await version(app),
        result: { holdings: [] },
      });
    expect(response.body.fields).toEqual(['result']);
    expect(updateOne).not.toHaveBeenCalled();
  });

  test.each(['missing', 'profile', 'context', 'write race'])('handles version conflict: %s', async (change) => {
    const { app, profile, doc, updateOne, updateMany } = setup();
    const oldVersion = await version(app);
    if (change === 'profile') profile.result.profile.score += 1;
    if (change === 'context') doc.portfolioInput.objective = 'income';
    if (change === 'write race') updateOne.mockResolvedValue({ matchedCount: 0 });
    const response = await request(app)
      .patch('/context')
      .send({
        portfolioId: id,
        portfolioInput: context,
        expectedContextVersion: change === 'missing' ? undefined : oldVersion,
      });
    expect(response.status).toBe(change === 'missing' ? 400 : 409);
    expect(response.body.error).toBe(
      change === 'missing' ? 'PORTFOLIO_CONTEXT_VERSION_REQUIRED' : 'PORTFOLIO_CONTEXT_CONFLICT'
    );
    expect(updateOne).toHaveBeenCalledTimes(change === 'write race' ? 1 : 0);
    expect(updateMany).not.toHaveBeenCalled();
  });

  test('preserves manual drafts without applying or clearing their holdings', async () => {
    const { app, doc, updateOne } = setup();
    doc.rebalanceDraft.source = 'adaptation_direct';
    const response = await request(app)
      .patch('/context')
      .send({ portfolioId: id, portfolioInput: context, expectedContextVersion: await version(app) });
    expect(response.status).toBe(200);
    expect(updateOne.mock.calls[0][1].$unset).toBeUndefined();
  });

  test('preserves a valid acknowledged all-equity override but cannot revoke it by changing a single field', async () => {
    const input = {
      amount: 50000,
      riskUsage: 'all_equity',
      allocation: { equities: 100, bonds: 0, cash: 0, commodities: 0 },
      constructionOverride: {
        version: 1,
        type: 'user_directed_all_equity',
        source: 'create',
        acknowledgedAt: '2026-01-01T00:00:00Z',
      },
    };
    const { app, updateOne } = setup({ input });
    const oldVersion = await version(app);
    const denied = await request(app)
      .patch('/context')
      .send({ portfolioId: id, portfolioInput: context, expectedContextVersion: oldVersion });
    expect(denied.status).toBe(400);
    const response = await request(app)
      .patch('/context')
      .send({
        portfolioId: id,
        portfolioInput: { ...context, riskUsage: 'all_equity' },
        expectedContextVersion: oldVersion,
      });
    expect(response.status).toBe(200);
    expect(response.body.portfolioInput.constructionOverride).toEqual(input.constructionOverride);
    expect(response.body.portfolioInput.allocation).toEqual(input.allocation);
    expect(updateOne).toHaveBeenCalledTimes(1);
  });
});
