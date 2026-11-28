const {
  ADAPTATION_AI_GENERATION_LIMIT,
  AI_SNAPSHOT_SCHEMA_VERSION,
  REBALANCE_RECOMMENDED_PORTFOLIO_AGE_DAYS,
  buildPortfolioAiFingerprint,
  deletePortfolioAiSnapshots,
  findFreshAiSnapshot,
  findLatestFreshAiSnapshotForPortfolioState,
  getAdaptationAiUsageStatus,
  getRebalanceAvailability,
  normalizeAdaptationRequestForFingerprint,
  saveAiSnapshot,
} = require('./portfolioAiSnapshot.service');
const { buildAiReallocationContextEvidence } = require('./portfolioAiReallocationPolicy.service');
const { withCalculatedProfileEvidence } = require('./portfolioAiReallocationPolicy.testFixtures');

function portfolio(overrides = {}) {
  return {
    _id: overrides._id || 'portfolio-a',
    portfolioInput: {
      objective: 'moderate_growth',
      horizonBucket: '3_7y',
      riskUsage: 'auto',
      plannedWithdrawals: [],
      baseCurrency: 'EUR',
      amount: 50000,
      ...(overrides.portfolioInput || {}),
    },
    result: {
      holdings: overrides.holdings || [
        {
          isin: 'ie00b4l5y983',
          weight: 60,
        },
        {
          isin: 'lu0290358497',
          weight: 40,
        },
      ],
    },
  };
}

function context(overrides = {}) {
  return {
    flow: 'rebalance_suggest',
    policyMode: 'enabled',
    universeSetId: 'set-v1',
    taxonomyId: 'taxonomy-v1',
    universeIsins: ['IE00B4L5Y983', 'LU0290358497'],
    requestedKeep: [],
    requestedExclude: [],
    requestedAdd: [],
    constructionPolicy: {
      limits: {
        maxEquityPct: 80,
        maxSingleAssetPct: 20,
      },
    },
    ...overrides,
  };
}

describe('rebalance recommendation for recent portfolios', () => {
  test('keeps rebalance available but recommends waiting for 60 days', () => {
    const availability = getRebalanceAvailability(
      new Date('2026-07-01T12:00:00.000Z'),
      new Date('2026-07-15T12:00:00.000Z')
    );
    expect(REBALANCE_RECOMMENDED_PORTFOLIO_AGE_DAYS).toBe(60);
    expect(availability).toEqual({
      isAvailable: true,
      isRecommended: false,
      recommendedAt: '2026-08-30T12:00:00.000Z',
      daysUntilRecommended: 46,
    });
  });
  test('marks rebalance as recommended exactly 60 days after creation', () => {
    expect(getRebalanceAvailability(new Date('2026-07-01T12:00:00.000Z'), new Date('2026-08-30T12:00:00.000Z'))).toEqual({
      isAvailable: true,
      isRecommended: true,
      recommendedAt: '2026-08-30T12:00:00.000Z',
      daysUntilRecommended: 0,
    });
  });
  test('keeps legacy portfolios without a valid creation date available', () => {
    expect(getRebalanceAvailability(null, new Date('2026-07-15T12:00:00.000Z'))).toEqual({
      isAvailable: true,
      isRecommended: true,
      recommendedAt: null,
      daysUntilRecommended: 0,
    });
  });
});
describe('portfolio AI snapshot fingerprint', () => {
  test('does not reuse a proposal in another language or with legacy untranslated diagnostics', () => {
    const english = buildPortfolioAiFingerprint(portfolio(), context({ contentLocale: 'en' }));
    const italian = buildPortfolioAiFingerprint(portfolio(), context({ contentLocale: 'it' }));
    expect(english).not.toBe(italian);
    expect(english).not.toBe(buildPortfolioAiFingerprint(portfolio(), context()));
    expect(english).toBe(buildPortfolioAiFingerprint(portfolio(), context({ contentLocale: 'en' })));
  });
  test('does not reuse a proposal after questionnaire changes even when construction limits remain identical', () => {
    const doc = portfolio();
    const profile = withCalculatedProfileEvidence();
    const evidence = () =>
      buildAiReallocationContextEvidence({ investorDefaults: profile, portfolioInput: doc.portfolioInput });
    const first = buildPortfolioAiFingerprint(doc, context({ aiReallocationContext: evidence() }));
    profile.answers.incomeStability.answerId =
      profile.answers.incomeStability.answerId === 'variable' ? 'stable' : 'variable';
    const second = buildPortfolioAiFingerprint(doc, context({ aiReallocationContext: evidence() }));
    expect(second).not.toBe(first);
  });
  test.each(['narrativeVersion', 'rebalanceDecisionPolicy'])('invalidates cached proposals when %s changes', (field) => {
    expect(buildPortfolioAiFingerprint(portfolio(), context({ [field]: 'v1' }))).not.toBe(
      buildPortfolioAiFingerprint(portfolio(), context({ [field]: 'v2' }))
    );
    expect(buildPortfolioAiFingerprint(portfolio(), context({ [field]: 'v1' }))).not.toBe(
      buildPortfolioAiFingerprint(portfolio(), context())
    );
  });
  test('uses schema version 3 after the GPT-5.6 model migration', () => {
    expect(AI_SNAPSHOT_SCHEMA_VERSION).toBe(3);
  });
  test('a context round trip cannot overwrite an invalidated quota record', () => {
    const doc = portfolio();
    expect(buildPortfolioAiFingerprint({ ...doc, contextRevision: 1 }, context())).not.toBe(
      buildPortfolioAiFingerprint({ ...doc, contextRevision: 3 }, context())
    );
  });
  test('is stable for the same portfolio and decision context', () => {
    expect(buildPortfolioAiFingerprint(portfolio(), context())).toBe(buildPortfolioAiFingerprint(portfolio(), context()));
  });
  test.each([
    [
      'portfolioId',
      () =>
        portfolio({
          _id: 'portfolio-b',
        }),
      context(),
    ],
    [
      'riskUsage',
      () =>
        portfolio({
          portfolioInput: {
            riskUsage: 'more_defensive',
          },
        }),
      context(),
    ],
    [
      'horizonBucket',
      () =>
        portfolio({
          portfolioInput: {
            horizonBucket: 'gt_7y',
          },
        }),
      context(),
    ],
    [
      'saved portfolio preference tags',
      () =>
        portfolio({
          portfolioInput: {
            preferenceTags: ['defense_aerospace'],
          },
        }),
      context(),
    ],
    [
      'construction policy limits',
      () => portfolio(),
      context({
        constructionPolicy: {
          limits: {
            maxEquityPct: 60,
          },
        },
      }),
    ],
    [
      'policyMode',
      () => portfolio(),
      context({
        policyMode: 'disabled',
      }),
    ],
    [
      'analysisVersion',
      () => portfolio(),
      context({
        analysisVersion: 'diagnosis_fx_v2',
      }),
    ],
    [
      'universeSetId',
      () => portfolio(),
      context({
        universeSetId: 'set-v2',
      }),
    ],
    [
      'universe members',
      () => portfolio(),
      context({
        universeIsins: ['IE00B4L5Y983'],
      }),
    ],
    [
      'baseline weights',
      () =>
        portfolio({
          holdings: [
            {
              isin: 'IE00B4L5Y983',
              weight: 100,
            },
          ],
        }),
      context(),
    ],
    [
      'requestedKeep',
      () => portfolio(),
      context({
        requestedKeep: ['IE00B4L5Y983'],
      }),
    ],
    [
      'requestedExclude',
      () => portfolio(),
      context({
        requestedExclude: ['IE00B4L5Y983'],
      }),
    ],
    [
      'requestedAdd',
      () => portfolio(),
      context({
        requestedAdd: ['US0378331005'],
      }),
    ],
    [
      'adaptation request',
      () => portfolio(),
      context({
        adaptationRequest: {
          objectives: ['more_growth'],
          note: 'Increase growth.',
        },
      }),
    ],
    [
      'adaptation preference tags',
      () => portfolio(),
      context({
        adaptationRequest: {
          preferenceTags: ['defense_aerospace'],
        },
      }),
    ],
  ])('changes when %s changes', (_label, buildDoc, changedContext) => {
    expect(buildPortfolioAiFingerprint(buildDoc(), changedContext)).not.toBe(
      buildPortfolioAiFingerprint(portfolio(), context())
    );
  });
  test('normalizes adaptation preference tags without collapsing distinct requests', () => {
    const defence = buildPortfolioAiFingerprint(
      portfolio(),
      context({ adaptationRequest: { preferenceTags: ['  DEFENSE_AEROSPACE  '] } })
    );
    const normalizedDefence = buildPortfolioAiFingerprint(
      portfolio(),
      context({ adaptationRequest: { preferenceTags: ['defense_aerospace'] } })
    );
    const healthcare = buildPortfolioAiFingerprint(
      portfolio(),
      context({ adaptationRequest: { preferenceTags: ['healthcare'] } })
    );

    expect(defence).toBe(normalizedDefence);
    expect(defence).not.toBe(healthcare);
  });
  test('keeps the same user foreign-currency budget fingerprint after a live FX change', () => {
    const adjustment = {
      note: 'Add emerging markets for the requested USD budget.',
      isinConstraints: [{ action: 'add', isin: 'IE00BKM4GZ66', amount: 2500, currency: 'USD' }],
    };
    const fingerprint = (amountBase, rate) =>
      buildPortfolioAiFingerprint(
        portfolio(),
        context({
          flow: 'rebalance_adapt',
          adaptationRequest: {
            ...adjustment,
            isinConstraints: [{ ...adjustment.isinConstraints[0], amountBase, fx: { rate } }],
          },
        })
      );

    // Real campaign regression: a EUR0.25 conversion change consumed a second AI quota.
    expect(fingerprint(2180, 0.872)).toBe(fingerprint(2179.75, 0.8719));
    expect(fingerprint(2180, 0.872)).toBe(
      buildPortfolioAiFingerprint(portfolio(), context({ flow: 'rebalance_adapt', adaptationRequest: adjustment }))
    );
  });
  test('distinguishes changes to the original amount or currency even if the converted amount is equal', () => {
    const fingerprint = (amount, currency) =>
      buildPortfolioAiFingerprint(
        portfolio(),
        context({
          adaptationRequest: {
            isinConstraints: [{ action: 'add', isin: 'IE00BKM4GZ66', amount, currency, amountBase: 2180 }],
          },
        })
      );

    expect(fingerprint(2500, 'USD')).not.toBe(fingerprint(2600, 'USD'));
    expect(fingerprint(2500, 'USD')).not.toBe(fingerprint(2500, 'CHF'));
    expect(fingerprint(' 2500 ', ' usd ')).toBe(fingerprint(2500, 'USD'));
  });
  test.each([undefined, null, '', '  ', 'invalid', NaN, Infinity, 0, -1, true, {}])(
    'retains the legacy base amount when the original amount is invalid: %p',
    (amount) => {
      expect(
        normalizeAdaptationRequestForFingerprint({
          isinConstraints: [{ action: 'add', isin: 'IE00BKM4GZ66', amount, currency: 'EUR', amountBase: 2180 }],
        }).isinConstraints
      ).toEqual([{ action: 'add', isin: 'IE00BKM4GZ66', amount: 2180, currency: 'EUR' }]);
    }
  );
  test('separates original same-currency budgets from legacy base-only fingerprints', () => {
    const fingerprint = (constraint) =>
      buildPortfolioAiFingerprint(
        portfolio(),
        context({
          adaptationRequest: { isinConstraints: [{ action: 'add', isin: 'IE00BKM4GZ66', currency: 'EUR', ...constraint }] },
        })
      );

    expect(fingerprint({ amount: 2180, amountBase: 2180 })).not.toBe(fingerprint({ amountBase: 2180 }));
    expect(fingerprint({ amountBase: 2180 })).not.toBe(fingerprint({ amountBase: 2200 }));
  });
  test('cannot collide with a legacy converted budget for a different original USD request', () => {
    const fingerprint = (constraint) =>
      buildPortfolioAiFingerprint(
        portfolio(),
        context({
          flow: 'rebalance_adapt',
          adaptationRequest: {
            isinConstraints: [{ action: 'add', isin: 'IE00BKM4GZ66', currency: 'USD', ...constraint }],
          },
        })
      );
    // Legacy normalization of USD2500 converted to EUR2180 used only 2180 + USD.
    // The retained base-only fallback preserves that exact old normalized form.
    const legacy2500UsdFingerprint = fingerprint({ amountBase: 2180 });
    expect(fingerprint({ amount: 2180, amountBase: 1900.96 })).not.toBe(legacy2500UsdFingerprint);
    expect(fingerprint({ amount: 2500, amountBase: 2180 })).not.toBe(legacy2500UsdFingerprint);
  });
  test('does not change the normalized identity of constraints without a budget', () => {
    expect(
      normalizeAdaptationRequestForFingerprint({
        isinConstraints: [{ action: 'keep', isin: 'IE00BKM4GZ66' }],
      }).isinConstraints
    ).toEqual([{ action: 'keep', isin: 'IE00BKM4GZ66', amount: null, currency: null }]);
  });
  test('does not reuse a fingerprint across enabled and disabled policy modes', async () => {
    const enabledFingerprint = buildPortfolioAiFingerprint(
      portfolio(),
      context({
        policyMode: 'enabled',
      })
    );
    const disabledFingerprint = buildPortfolioAiFingerprint(
      portfolio(),
      context({
        policyMode: 'disabled',
      })
    );
    const findOne = jest.fn(async (filter) =>
      filter.portfolioFingerprint === disabledFingerprint
        ? {
            portfolioFingerprint: disabledFingerprint,
          }
        : null
    );
    const db = {
      collection: jest.fn(() => ({
        findOne,
      })),
    };
    expect(enabledFingerprint).not.toBe(disabledFingerprint);
    await expect(
      findFreshAiSnapshot(db, {
        emailNorm: 'user@example.com',
        portfolioId: 'portfolio-a',
        type: 'rebalance',
        segment: 'suggestion',
        portfolioFingerprint: enabledFingerprint,
      })
    ).resolves.toBeNull();
  });
});
describe('guided adaptation usage limit', () => {
  function usageDb(snapshots) {
    const toArray = jest.fn(async () => snapshots);
    const sort = jest.fn(() => ({
      toArray,
    }));
    const find = jest.fn(() => ({
      sort,
    }));
    return {
      db: {
        collection: jest.fn(() => ({
          find,
        })),
      },
      find,
    };
  }

  test('allows two completed guided adaptations in a rolling 30-day window', async () => {
    const now = new Date('2026-07-24T12:00:00.000Z');
    const { db, find } = usageDb([
      {
        expiresAt: new Date('2026-08-10T12:00:00.000Z'),
        portfolioFingerprint: 'adaptation-a',
      },
    ]);
    const status = await getAdaptationAiUsageStatus(db, {
      emailNorm: 'user@example.com',
      portfolioId: 'portfolio-a',
      now,
    });
    expect(ADAPTATION_AI_GENERATION_LIMIT).toBe(2);
    expect(status).toEqual({
      isAvailable: true,
      used: 1,
      limit: 2,
      remaining: 1,
      nextAvailableAt: null,
      daysRemaining: 0,
    });
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        userEmail: 'user@example.com',
        portfolioId: 'portfolio-a',
        type: 'adaptation',
        status: { $in: ['completed', 'invalidated'] },
        expiresAt: {
          $gt: now,
        },
      }),
      expect.any(Object)
    );
  });
  test('blocks a third generation until the oldest snapshot expires', async () => {
    const now = new Date('2026-07-24T12:00:00.000Z');
    const { db } = usageDb([
      {
        expiresAt: new Date('2026-08-01T12:00:00.000Z'),
      },
      {
        expiresAt: new Date('2026-08-10T12:00:00.000Z'),
      },
    ]);
    await expect(
      getAdaptationAiUsageStatus(db, {
        emailNorm: 'user@example.com',
        portfolioId: 'portfolio-a',
        now,
      })
    ).resolves.toEqual({
      isAvailable: false,
      used: 2,
      limit: 2,
      remaining: 0,
      nextAvailableAt: '2026-08-01T12:00:00.000Z',
      daysRemaining: expect.any(Number),
    });
  });
});
describe('portfolio AI snapshot isolation', () => {
  test('binds snapshot state reads to the context revision even when financial updatedAt is unchanged', async () => {
    const findOne = jest.fn(async () => null);
    const replaceOne = jest.fn(async () => ({}));
    const db = { collection: () => ({ findOne, replaceOne }) };
    const portfolioUpdatedAt = new Date('2026-01-01');
    await saveAiSnapshot(db, {
      emailNorm: 'user@example.com',
      portfolioId: 'portfolio-a',
      type: 'rebalance',
      segment: 'suggestion',
      portfolioFingerprint: 'revision-three',
      value: {},
      portfolioUpdatedAt,
      portfolioContextRevision: 3,
    });
    expect(replaceOne.mock.calls[0][1]).toMatchObject({ contextRevision: 3, portfolioUpdatedAt });
    await findLatestFreshAiSnapshotForPortfolioState(db, {
      emailNorm: 'user@example.com',
      portfolioId: 'portfolio-a',
      type: 'rebalance',
      segment: 'suggestion',
      portfolioUpdatedAt,
      portfolioContextRevision: 3,
    });
    expect(findOne.mock.calls[0][0]).toMatchObject({ contextRevision: 3, portfolioUpdatedAt, status: 'completed' });
  });
  test('resumes a fresh legacy adaptation by portfolio state without recalculating its fingerprint', async () => {
    const portfolioUpdatedAt = new Date('2026-09-21T20:33:00.000Z');
    const legacySnapshot = { portfolioFingerprint: 'legacy-fx-sensitive-fingerprint', portfolioUpdatedAt };
    const findOne = jest.fn(async () => legacySnapshot);
    const db = { collection: jest.fn(() => ({ findOne })) };

    await expect(
      findLatestFreshAiSnapshotForPortfolioState(db, {
        emailNorm: 'user@example.com',
        portfolioId: 'portfolio-a',
        type: 'adaptation',
        segment: 'suggestion',
        portfolioUpdatedAt,
      })
    ).resolves.toBe(legacySnapshot);
    expect(findOne.mock.calls[0][0]).toEqual({
      userEmail: 'user@example.com',
      portfolioId: 'portfolio-a',
      snapshotSchemaVersion: AI_SNAPSHOT_SCHEMA_VERSION,
      type: 'adaptation',
      segment: 'suggestion',
      status: 'completed',
      portfolioUpdatedAt,
      contextRevision: { $in: [null, 0] },
      expiresAt: { $gt: expect.any(Date) },
    });
  });
  test('requires current schema version and portfolioId on reads', async () => {
    const findOne = jest.fn(async () => null);
    const db = {
      collection: jest.fn(() => ({
        findOne,
      })),
    };
    await findFreshAiSnapshot(db, {
      emailNorm: 'user@example.com',
      portfolioId: 'portfolio-a',
      type: 'rebalance',
      segment: 'suggestion',
      portfolioFingerprint: 'fingerprint',
    });
    expect(findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        userEmail: 'user@example.com',
        portfolioId: 'portfolio-a',
        snapshotSchemaVersion: AI_SNAPSHOT_SCHEMA_VERSION,
      })
    );
  });
  test('invalidates only the selected portfolio', async () => {
    const deleteMany = jest.fn(async () => ({
      deletedCount: 1,
    }));
    const db = {
      collection: jest.fn(() => ({
        deleteMany,
      })),
    };
    await deletePortfolioAiSnapshots(db, {
      emailNorm: 'user@example.com',
      portfolioId: 'portfolio-a',
    });
    expect(deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        userEmail: 'user@example.com',
        portfolioId: 'portfolio-a',
        type: {
          $in: ['diagnosis', 'rebalance', 'adaptation'],
        },
      })
    );
  });
  test('writes the authenticated user and portfolio ownership fields', async () => {
    const replaceOne = jest.fn(async () => ({
      acknowledged: true,
    }));
    const db = {
      collection: jest.fn(() => ({
        replaceOne,
      })),
    };
    await saveAiSnapshot(db, {
      emailNorm: 'user@example.com',
      portfolioId: 'portfolio-a',
      type: 'rebalance',
      segment: 'suggestion',
      portfolioFingerprint: 'fingerprint',
      value: {
        ok: true,
      },
    });
    expect(replaceOne.mock.calls[0][1]).toEqual(
      expect.objectContaining({
        userEmail: 'user@example.com',
        portfolioId: 'portfolio-a',
      })
    );
  });
  test('does not share an identical fingerprint between authenticated users', async () => {
    const snapshots = [
      {
        userEmail: 'a@example.com',
        portfolioId: 'portfolio-a',
        portfolioFingerprint: 'same-fingerprint',
      },
      {
        userEmail: 'b@example.com',
        portfolioId: 'portfolio-a',
        portfolioFingerprint: 'same-fingerprint',
      },
    ];
    const findOne = jest.fn(async (filter) => snapshots.find((snapshot) => snapshot.userEmail === filter.userEmail));
    const db = {
      collection: jest.fn(() => ({
        findOne,
      })),
    };
    const snapshot = await findFreshAiSnapshot(db, {
      emailNorm: 'b@example.com',
      portfolioId: 'portfolio-a',
      type: 'rebalance',
      segment: 'suggestion',
      portfolioFingerprint: 'same-fingerprint',
    });
    expect(snapshot.userEmail).toBe('b@example.com');
    expect(findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        userEmail: 'b@example.com',
      })
    );
  });
  test('invalidation for user A preserves user B snapshots', async () => {
    const snapshots = [
      {
        userEmail: 'a@example.com',
        portfolioId: 'portfolio-a',
      },
      {
        userEmail: 'b@example.com',
        portfolioId: 'portfolio-a',
      },
    ];
    const deleteMany = jest.fn(async (filter) => {
      const deleted = snapshots.filter(
        (snapshot) => snapshot.userEmail === filter.userEmail && snapshot.portfolioId === filter.portfolioId
      );
      deleted.forEach((snapshot) => snapshots.splice(snapshots.indexOf(snapshot), 1));
      return {
        deletedCount: deleted.length,
      };
    });
    const db = {
      collection: jest.fn(() => ({
        deleteMany,
      })),
    };
    await deletePortfolioAiSnapshots(db, {
      emailNorm: 'a@example.com',
      portfolioId: 'portfolio-a',
    });
    expect(snapshots).toEqual([
      {
        userEmail: 'b@example.com',
        portfolioId: 'portfolio-a',
      },
    ]);
  });
});
