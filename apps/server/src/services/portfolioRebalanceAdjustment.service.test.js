const {
  annotateAdjustmentRequestWithUniverse,
  buildAdaptationHistoryEntry,
  filterUniverseForAdjustmentConstraints,
  getAdjustmentConstraintConflictIssue,
  getAdjustmentExcludedIsins,
  getGuidedAdaptationMaxEquityPct,
  getIsinFromUniverseRow,
  getProposalExcludedHoldings,
  normalizeAdjustmentConstraintAmounts,
  normalizeAdjustmentRequest,
} = require('./portfolioRebalanceAdjustment.service');

describe('portfolio rebalance adjustment helpers', () => {
  test.each(['keep', 'add'])('rejects %s plus exclude on the same ISIN', (action) => {
    const request = {
      objectives: ['more_prudent'],
      note: 'Una richiesta guidata valida salvo il conflitto.',
      isinConstraints: [
        { action, isin: 'IE00B4L5Y983' },
        { action: 'exclude', isin: 'IE00B4L5Y983' },
      ],
    };
    expect(getAdjustmentConstraintConflictIssue(request)).toEqual({
      status: 400,
      payload: {
        error: 'ADAPTATION_CONSTRAINTS_CONFLICT',
        code: 'ADAPTATION_CONSTRAINTS_CONFLICT',
        message: expect.any(String),
        conflictingConstraints: [{ isin: 'IE00B4L5Y983', actions: [action, 'exclude'].sort() }],
      },
    });
  });

  test('normalizes ISIN and action casing without changing the request', () => {
    const request = {
      isinConstraints: [
        { action: ' KEEP ', isin: ' ie00 b4l5 y983 ' },
        { action: 'Exclude', isin: 'IE00B4L5Y983' },
      ],
    };
    const before = JSON.parse(JSON.stringify(request));
    expect(getAdjustmentConstraintConflictIssue(request).payload.conflictingConstraints).toEqual([
      { isin: 'IE00B4L5Y983', actions: ['exclude', 'keep'] },
    ]);
    expect(request).toEqual(before);
  });

  test('allows notes, objectives, keep plus add, and exclusions of different instruments', () => {
    expect(
      getAdjustmentConstraintConflictIssue({
        objectives: ['more_prudent'],
        note: 'Mantieni il core e aumenta questo strumento.',
        isinConstraints: [
          { action: 'keep', isin: 'IE00B4L5Y983' },
          { action: 'add', isin: 'IE00B4L5Y983' },
          { action: 'exclude', isin: 'IE00B3F81R35' },
        ],
      })
    ).toBeNull();
    expect(getAdjustmentConstraintConflictIssue(null)).toBeNull();
  });

  test('normalizes objectives, notes, aliases and invalid ISIN constraints', () => {
    const normalized = normalizeAdjustmentRequest({
      objectives: ['more_prudent', 'unsupported'],
      preferenceTags: [],
      note: '  Riduci   il rischio.  ',
      isinConstraints: [
        { action: 'keep', isin: ' ie00 b4l5 y983 ', amount: '1200.505', currency: 'eur', name: ' Core World ' },
        { action: 'remove', isin: 'IE00B3F81R35' },
        { action: 'add', isin: 'BAD' },
      ],
    });

    expect(normalized).toEqual(
      expect.objectContaining({
        kind: 'proposal_adaptation',
        objectives: ['more_prudent'],
        preferenceTags: [],
        preferenceTagsProvided: true,
        note: 'Riduci il rischio.',
        hasRequest: true,
      })
    );
    expect(normalized.isinConstraints).toEqual([
      expect.objectContaining({
        action: 'keep',
        isin: 'IE00B4L5Y983',
        amount: 1200.51,
        currency: 'EUR',
        name: 'Core World',
        validFormat: true,
        validCheckDigit: true,
      }),
      expect.objectContaining({
        action: 'exclude',
        isin: 'IE00B3F81R35',
        validFormat: true,
        validCheckDigit: true,
      }),
    ]);
    expect(normalized.invalidIsinConstraints).toEqual([
      expect.objectContaining({ action: 'add', isin: 'BAD', validFormat: false, validCheckDigit: false }),
    ]);
  });

  test('converts constraint amounts into the portfolio base currency', async () => {
    const getFxRate = jest.fn(async (from, to) => ({ pair: `${from}${to}`, rate: 1.25, asOf: 'fixture' }));
    const adjustmentRequest = normalizeAdjustmentRequest({
      isinConstraints: [{ action: 'add', isin: 'LU0290358497', amount: 100, currency: 'USD' }],
    });

    const normalized = await normalizeAdjustmentConstraintAmounts({
      adjustmentRequest,
      baseCurrency: 'EUR',
      getFxRate,
    });

    expect(getFxRate).toHaveBeenCalledWith('USD', 'EUR', expect.any(Object));
    expect(normalized.isinConstraints).toEqual([
      expect.objectContaining({
        action: 'add',
        isin: 'LU0290358497',
        amount: 100,
        amountBase: 125,
        currency: 'USD',
        fx: { from: 'USD', to: 'EUR', pair: 'USDEUR', rate: 1.25, asOf: 'fixture' },
      }),
    ]);
  });

  test('filters excluded ISINs and detects excluded proposal holdings', () => {
    const adjustmentRequest = normalizeAdjustmentRequest({
      isinConstraints: [{ action: 'exclude', isin: 'IE00B3F81R35' }],
    });
    const universe = [
      { i: 'IE00B4L5Y983', l: 'Global equity' },
      { isin: 'IE00B3F81R35', name: 'Global bond' },
      { l: 'Row without ISIN' },
    ];

    expect(Array.from(getAdjustmentExcludedIsins(adjustmentRequest))).toEqual(['IE00B3F81R35']);
    expect(getIsinFromUniverseRow(universe[1])).toBe('IE00B3F81R35');
    expect(filterUniverseForAdjustmentConstraints(universe, adjustmentRequest)).toEqual({
      universe: [universe[0], universe[2]],
      excludedIsins: ['IE00B3F81R35'],
      removedCount: 1,
    });
    expect(
      getProposalExcludedHoldings(
        {
          holdings: [
            { isin: 'IE00B3F81R35', name: ' Global bond ' },
            { isin: 'IE00B4L5Y983', name: 'Global equity' },
          ],
        },
        adjustmentRequest
      )
    ).toEqual([{ isin: 'IE00B3F81R35', name: 'Global bond' }]);
  });

  test('annotates constraints with the matching prompt-universe metadata', () => {
    const adjustmentRequest = normalizeAdjustmentRequest({
      isinConstraints: [{ action: 'add', isin: 'LU0290358497' }],
    });
    const annotated = annotateAdjustmentRequestWithUniverse(adjustmentRequest, [
      {
        i: 'LU0290358497',
        l: ' Money market ETF ',
        k: ' ETF_MM ',
        providerResolved: true,
        source: ' runtime_db ',
      },
    ]);

    expect(annotated.isinConstraints).toEqual([
      expect.objectContaining({
        action: 'add',
        isin: 'LU0290358497',
        inUniverse: true,
        universeLabel: 'Money market ETF',
        universeKind: 'ETF_MM',
        providerResolved: true,
        providerSource: 'runtime_db',
      }),
    ]);
  });

  test('builds a compact adaptation history entry', () => {
    const appliedAt = new Date('2026-09-02T10:00:00.000Z');
    expect(
      buildAdaptationHistoryEntry(
        {
          objectives: ['less_concentration'],
          preferenceTags: ['defense_aerospace'],
          note: '  Mantieni il core. ',
          isinConstraints: [
            {
              action: 'keep',
              isin: 'IE00B4L5Y983',
              amount: 1000,
              currency: 'EUR',
              inUniverse: true,
            },
          ],
        },
        appliedAt
      )
    ).toEqual({
      appliedAt,
      objectives: ['less_concentration'],
      preferenceTags: ['defense_aerospace'],
      note: 'Mantieni il core.',
      isinConstraints: [{ action: 'keep', isin: 'IE00B4L5Y983', amount: 1000, currency: 'EUR' }],
    });
  });

  test('caps guided adaptations at the current equity level unless growth was requested', () => {
    const diagnostics = { metrics: { assetAllocation: { equities: 60.01 } } };

    expect(getGuidedAdaptationMaxEquityPct({ hasRequest: true, objectives: [] }, diagnostics)).toBe(61);
    expect(getGuidedAdaptationMaxEquityPct({ hasRequest: true, objectives: ['more_growth'] }, diagnostics)).toBeNull();
    expect(getGuidedAdaptationMaxEquityPct({ hasRequest: false, objectives: [] }, diagnostics)).toBeNull();
  });
});
