const {
  buildCandidatePreferencePriorityIndex,
  enrichExecutableCandidatesWithClassificationMetadata,
  prepareExecutablePromptUniverse,
  reorderCandidatesWithinCategorySlots,
} = require('./portfolioCandidatePriority.service');

function row(isin, category, rank, overrides = {}) {
  return {
    i: isin,
    k: 'ETF_EQ',
    l: isin,
    cat: category,
    rank,
    mw: 1,
    ...overrides,
  };
}

describe('portfolioCandidatePriority', () => {
  test('uses membership rank inside the crypto category after eligibility', () => {
    const result = reorderCandidatesWithinCategorySlots({
      promptUniverse: [
        row('ETH_ETP', 'ALT_CRYPTO_ETP_SAT', 2, { k: 'ETC', x: 5, risk: 'high' }),
        row('BTC_ETP', 'ALT_CRYPTO_ETP_SAT', 1, { k: 'ETC', x: 5, risk: 'high' }),
      ],
    });

    expect(result.map((candidate) => candidate.i)).toEqual(['BTC_ETP', 'ETH_ETP']);
  });

  test('reorders only the existing slots of the same category', () => {
    const result = reorderCandidatesWithinCategorySlots({
      promptUniverse: [
        row('IE00B3RBWM25', 'EQ_ALL_WORLD_CORE', 2),
        row('IE00B5BMR087', 'EQ_EM_CORE', 1),
        row('IE00B4L5Y983', 'EQ_ALL_WORLD_CORE', 1),
      ],
    });

    expect(result.map((candidate) => candidate.i)).toEqual(['IE00B4L5Y983', 'IE00B5BMR087', 'IE00B3RBWM25']);
    expect(result.map((candidate) => candidate.cat)).toEqual(['EQ_ALL_WORLD_CORE', 'EQ_EM_CORE', 'EQ_ALL_WORLD_CORE']);
  });

  test('explicit CHF hedge can precede rank 1 only inside the same category', () => {
    const candidates = [
      row('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', 1, { h: false }),
      row('IE00B3RBWM25', 'EQ_EM_CORE', 1),
      row('IE00B5BMR087', 'EQ_DEV_WORLD_CORE', 2, { h: true, ht: 'CHF' }),
    ];

    const preferred = reorderCandidatesWithinCategorySlots({
      promptUniverse: candidates,
      portfolioInput: { baseCurrency: 'CHF', currencyHedge: 'all' },
    });
    const noPreference = reorderCandidatesWithinCategorySlots({
      promptUniverse: candidates,
      portfolioInput: { baseCurrency: 'CHF', currencyHedge: 'none' },
    });
    const unknownPreference = reorderCandidatesWithinCategorySlots({
      promptUniverse: candidates,
      portfolioInput: { baseCurrency: 'CHF', currencyHedge: 'dont_know' },
    });

    expect(preferred.map((candidate) => candidate.i)).toEqual(['IE00B5BMR087', 'IE00B3RBWM25', 'IE00B4L5Y983']);
    expect(noPreference.map((candidate) => candidate.i)).toEqual(['IE00B4L5Y983', 'IE00B3RBWM25', 'IE00B5BMR087']);
    expect(unknownPreference).toEqual(noPreference);
  });

  test.each(['USD', 'EUR', 'CHF', 'GBP'])(
    'currency compatibility prevents a third-currency equity hedge from winning for %s',
    (baseCurrency) => {
      const candidates = [
        row(`${baseCurrency}_UNHEDGED`, 'EQ_ALL_WORLD_CORE', 2, {
          h: false,
          y: 'accumulating',
        }),
        row(`${baseCurrency}_WRONG_HEDGE`, 'EQ_ALL_WORLD_CORE', 1, {
          h: true,
          ht: baseCurrency === 'GBP' ? 'CHF' : 'GBP',
          y: 'distributing',
        }),
      ];

      for (const currencyHedge of ['none', 'all', 'bonds_only']) {
        const result = reorderCandidatesWithinCategorySlots({
          promptUniverse: candidates,
          portfolioInput: {
            baseCurrency,
            currencyHedge,
            yieldPreference: 'distribution',
          },
        });
        expect(result[0].i).toBe(`${baseCurrency}_UNHEDGED`);
      }
    }
  );

  test('an explicit currency preference takes precedence over continuity inside the same category', () => {
    const wrongExistingHedge = row('WRONG_EXISTING_HEDGE', 'EQ_DEV_WORLD_CORE', 1, {
      h: true,
      ht: 'GBP',
    });
    const matchingHedge = row('MATCHING_HEDGE', 'EQ_DEV_WORLD_CORE', 2, {
      h: true,
      ht: 'CHF',
    });
    const unhedged = row('UNHEDGED', 'EQ_DEV_WORLD_CORE', 3, { h: false });

    expect(
      reorderCandidatesWithinCategorySlots({
        promptUniverse: [wrongExistingHedge, matchingHedge, unhedged],
        portfolioInput: { baseCurrency: 'CHF', currencyHedge: 'all' },
        existingHoldings: [{ isin: 'WRONG_EXISTING_HEDGE' }],
      })[0].i
    ).toBe('MATCHING_HEDGE');
    expect(
      reorderCandidatesWithinCategorySlots({
        promptUniverse: [wrongExistingHedge, matchingHedge, unhedged],
        portfolioInput: { baseCurrency: 'CHF', currencyHedge: 'none' },
        existingHoldings: [{ isin: 'WRONG_EXISTING_HEDGE' }],
      })[0].i
    ).toBe('UNHEDGED');
    expect(
      reorderCandidatesWithinCategorySlots({
        promptUniverse: [wrongExistingHedge, matchingHedge, unhedged],
        portfolioInput: { baseCurrency: 'CHF', currencyHedge: 'dont_know' },
        existingHoldings: [{ isin: 'WRONG_EXISTING_HEDGE' }],
      })[0].i
    ).toBe('MATCHING_HEDGE');
  });

  test('third-currency hedge cannot outrank a compatible core when FX preference is unspecified', () => {
    const result = reorderCandidatesWithinCategorySlots({
      promptUniverse: [
        row('GBP_HEDGED_DISTRIBUTING', 'EQ_ALL_WORLD_CORE', 1, {
          h: true,
          ht: 'GBP',
          y: 'distributing',
        }),
        row('EUR_UNHEDGED_ACCUMULATING', 'EQ_ALL_WORLD_CORE', 2, {
          h: false,
          y: 'accumulating',
        }),
      ],
      portfolioInput: {
        baseCurrency: 'EUR',
        currencyHedge: 'dont_know',
        yieldPreference: 'distribution',
      },
    });

    expect(result.map((candidate) => candidate.i)).toEqual(['EUR_UNHEDGED_ACCUMULATING', 'GBP_HEDGED_DISTRIBUTING']);
  });

  test.each(['USD', 'EUR', 'CHF', 'GBP'])(
    'all prefers a matching hedge while none prefers unhedged equity for %s',
    (baseCurrency) => {
      const candidates = [
        row(`${baseCurrency}_UNHEDGED`, 'EQ_ALL_WORLD_CORE', 1, { h: false }),
        row(`${baseCurrency}_HEDGED`, 'EQ_ALL_WORLD_CORE', 2, {
          h: true,
          ht: baseCurrency,
        }),
      ];

      expect(
        reorderCandidatesWithinCategorySlots({
          promptUniverse: candidates,
          portfolioInput: { baseCurrency, currencyHedge: 'all' },
        })[0].i
      ).toBe(`${baseCurrency}_HEDGED`);
      expect(
        reorderCandidatesWithinCategorySlots({
          promptUniverse: candidates,
          portfolioInput: { baseCurrency, currencyHedge: 'none' },
        })[0].i
      ).toBe(`${baseCurrency}_UNHEDGED`);
    }
  );

  test.each(['USD', 'EUR', 'CHF', 'GBP'])(
    'bonds_only prefers matching bond and cash hedges but unhedged equity for %s',
    (baseCurrency) => {
      for (const [kind, category] of [
        ['ETF_BD', 'BD_GLOBAL_AGG_CORE'],
        ['ETF_MM', 'CASH_MMF_CORE'],
      ]) {
        const defensive = [
          row(`${baseCurrency}_${kind}_UNHEDGED`, category, 1, { k: kind, h: false }),
          row(`${baseCurrency}_${kind}_HEDGED`, category, 2, {
            k: kind,
            h: true,
            ht: baseCurrency,
          }),
        ];
        expect(
          reorderCandidatesWithinCategorySlots({
            promptUniverse: defensive,
            portfolioInput: { baseCurrency, currencyHedge: 'bonds_only' },
          })[0].i
        ).toBe(`${baseCurrency}_${kind}_HEDGED`);
      }

      const equity = [
        row(`${baseCurrency}_EQ_UNHEDGED`, 'EQ_ALL_WORLD_CORE', 2, { h: false }),
        row(`${baseCurrency}_EQ_HEDGED`, 'EQ_ALL_WORLD_CORE', 1, {
          h: true,
          ht: baseCurrency,
        }),
      ];
      expect(
        reorderCandidatesWithinCategorySlots({
          promptUniverse: equity,
          portfolioInput: { baseCurrency, currencyHedge: 'bonds_only' },
        })[0].i
      ).toBe(`${baseCurrency}_EQ_UNHEDGED`);
    }
  );

  test('bonds_only applies hedge priority to bonds but not equity', () => {
    const equity = [
      row('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', 1, { h: false }),
      row('IE00B3RBWM25', 'EQ_DEV_WORLD_CORE', 2, { h: true, ht: 'CHF' }),
    ];
    const bonds = [
      row('IE00B5BMR087', 'BD_GLOBAL_AGG_CORE', 1, { k: 'ETF_BD', h: false }),
      row('US0378331005', 'BD_GLOBAL_AGG_CORE', 2, { k: 'ETF_BD', h: true, ht: 'CHF' }),
    ];
    const portfolioInput = { baseCurrency: 'CHF', currencyHedge: 'bonds_only' };

    expect(
      reorderCandidatesWithinCategorySlots({ promptUniverse: equity, portfolioInput }).map((candidate) => candidate.i)
    ).toEqual(['IE00B4L5Y983', 'IE00B3RBWM25']);
    expect(
      reorderCandidatesWithinCategorySlots({ promptUniverse: bonds, portfolioInput }).map((candidate) => candidate.i)
    ).toEqual(['US0378331005', 'IE00B5BMR087']);
  });

  test('prefers matching quote currency before rank for bond and cash candidates only', () => {
    const cash = [
      row('EUR_CASH', 'CASH_MMF_CORE', 1, { k: 'ETF_MM', qc: 'EUR' }),
      row('GBP_CASH', 'CASH_MMF_CORE', 6, { k: 'ETF_MM', qc: 'GBP' }),
    ];
    const bonds = [
      row('EUR_BOND', 'BD_GOV_SHORT_CORE', 1, { k: 'ETF_BD', qc: 'EUR' }),
      row('USD_BOND', 'BD_GOV_SHORT_CORE', 4, { k: 'ETF_BD', qc: 'USD' }),
    ];
    const equity = [
      row('EUR_EQUITY', 'EQ_DEV_WORLD_CORE', 1, { qc: 'EUR' }),
      row('GBP_EQUITY', 'EQ_DEV_WORLD_CORE', 2, { qc: 'GBP' }),
    ];

    expect(
      reorderCandidatesWithinCategorySlots({
        promptUniverse: cash,
        portfolioInput: { baseCurrency: 'GBP', currencyHedge: 'none' },
      }).map((candidate) => candidate.i)
    ).toEqual(['GBP_CASH', 'EUR_CASH']);
    expect(
      reorderCandidatesWithinCategorySlots({
        promptUniverse: bonds,
        portfolioInput: { baseCurrency: 'USD', currencyHedge: 'none' },
      }).map((candidate) => candidate.i)
    ).toEqual(['USD_BOND', 'EUR_BOND']);
    expect(
      reorderCandidatesWithinCategorySlots({
        promptUniverse: equity,
        portfolioInput: { baseCurrency: 'GBP', currencyHedge: 'none' },
      }).map((candidate) => candidate.i)
    ).toEqual(['EUR_EQUITY', 'GBP_EQUITY']);
  });

  test('keeps an explicit bond or cash hedge ahead of quote currency and rank', () => {
    const candidates = [
      row('RANK_ONE_EUR', 'CASH_MMF_CORE', 1, { k: 'ETF_MM', qc: 'EUR', h: false }),
      row('QUOTED_CHF', 'CASH_MMF_CORE', 2, { k: 'ETF_MM', qc: 'CHF', h: false }),
      row('HEDGED_CHF', 'CASH_MMF_CORE', 5, { k: 'ETF_MM', qc: 'EUR', h: true, ht: 'CHF' }),
    ];

    expect(
      reorderCandidatesWithinCategorySlots({
        promptUniverse: candidates,
        portfolioInput: { baseCurrency: 'CHF', currencyHedge: 'bonds_only' },
      }).map((candidate) => candidate.i)
    ).toEqual(['HEDGED_CHF', 'QUOTED_CHF', 'RANK_ONE_EUR']);
  });

  test('yield preference is explicit and otherwise leaves rank first', () => {
    const candidates = [
      row('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', 1, { y: 'distributing' }),
      row('IE00B3RBWM25', 'EQ_DEV_WORLD_CORE', 2, { y: 'accumulating' }),
    ];

    expect(
      reorderCandidatesWithinCategorySlots({
        promptUniverse: candidates,
        portfolioInput: { yieldPreference: 'accumulation' },
      }).map((candidate) => candidate.i)
    ).toEqual(['IE00B3RBWM25', 'IE00B4L5Y983']);
    expect(
      reorderCandidatesWithinCategorySlots({
        promptUniverse: [
          row('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', 1, { y: 'accumulating' }),
          row('IE00B3RBWM25', 'EQ_DEV_WORLD_CORE', 2, { y: 'distributing' }),
        ],
        portfolioInput: { yieldPreference: 'distribution' },
      }).map((candidate) => candidate.i)
    ).toEqual(['IE00B3RBWM25', 'IE00B4L5Y983']);
    expect(
      reorderCandidatesWithinCategorySlots({
        promptUniverse: candidates,
        portfolioInput: { yieldPreference: 'dont_know' },
      }).map((candidate) => candidate.i)
    ).toEqual(['IE00B4L5Y983', 'IE00B3RBWM25']);
  });

  test('promotes explicit 0-1 year maturity before catalog rank only for the narrow defensive withdrawal context', () => {
    const candidates = [
      row('EUR_GOV_1_3', 'BD_GOV_SHORT_CORE', 1, {
        k: 'ETF_BD',
        l: 'Euro Government Bond 1-3 Years Acc',
        qc: 'EUR',
        y: 'accumulating',
      }),
      row('EUR_GOV_0_1', 'BD_GOV_SHORT_CORE', 2, {
        k: 'ETF_BD',
        l: 'Euro Government Bond 0-1Y Acc',
        qc: 'EUR',
        y: 'accumulating',
      }),
    ];
    const portfolioInput = {
      baseCurrency: 'EUR',
      horizonBucket: 'lt_12m',
      objective: 'capital_preservation',
      riskUsage: 'capital_protection',
      yieldPreference: 'accumulation',
      plannedWithdrawals: [{ amount: 3000, date: '2027-03-15', probability: 'certain' }],
    };

    const result = reorderCandidatesWithinCategorySlots({ promptUniverse: candidates, portfolioInput });

    expect(result.map((candidate) => candidate.i)).toEqual(['EUR_GOV_0_1', 'EUR_GOV_1_3']);
    expect(result.map((candidate) => candidate.contextualRank)).toEqual([1, 2]);
  });

  test('does not override rank for short horizon without a certain or probable withdrawal', () => {
    const candidates = [
      row('EUR_GOV_1_3', 'BD_GOV_SHORT_CORE', 1, {
        k: 'ETF_BD',
        l: 'Euro Government Bond 1-3 Years Acc',
        qc: 'EUR',
      }),
      row('EUR_GOV_0_1', 'BD_GOV_SHORT_CORE', 2, {
        k: 'ETF_BD',
        l: 'Euro Government Bond 0-1Y Acc',
        qc: 'EUR',
      }),
    ];

    const result = reorderCandidatesWithinCategorySlots({
      promptUniverse: candidates,
      portfolioInput: {
        baseCurrency: 'EUR',
        horizonBucket: 'lt_12m',
        riskUsage: 'capital_protection',
        plannedWithdrawals: [{ amount: 3000, date: '2027-03-15', probability: 'possible' }],
      },
    });

    expect(result.map((candidate) => candidate.i)).toEqual(['EUR_GOV_1_3', 'EUR_GOV_0_1']);
    expect(result.every((candidate) => candidate.contextualRank === undefined)).toBe(true);
  });

  test('keeps currency, hedge, yield and existing-holding priorities ahead of short maturity', () => {
    const candidates = [
      row('EXISTING_EUR_1_3', 'BD_GOV_SHORT_CORE', 1, {
        k: 'ETF_BD',
        l: 'Euro Government Bond 1-3 Years Acc',
        qc: 'EUR',
        y: 'accumulating',
      }),
      row('EUR_0_1_DIST', 'BD_GOV_SHORT_CORE', 2, {
        k: 'ETF_BD',
        l: 'Euro Government Bond 0-1Y Dist',
        qc: 'EUR',
        y: 'distributing',
      }),
      row('USD_0_1_ACC', 'BD_GOV_SHORT_CORE', 3, {
        k: 'ETF_BD',
        l: 'US Treasury 0-1Y Acc',
        qc: 'USD',
        y: 'accumulating',
      }),
    ];

    const result = reorderCandidatesWithinCategorySlots({
      promptUniverse: candidates,
      portfolioInput: {
        baseCurrency: 'EUR',
        horizonBucket: 'lt_12m',
        riskUsage: 'capital_protection',
        yieldPreference: 'accumulation',
        plannedWithdrawals: [{ amount: 3000, date: '2027-03-15', probability: 'probable' }],
      },
      existingHoldings: [{ isin: 'EXISTING_EUR_1_3' }],
    });

    expect(result.map((candidate) => candidate.i)).toEqual(['EXISTING_EUR_1_3', 'EUR_0_1_DIST', 'USD_0_1_ACC']);
  });

  test('writes the contextual maturity order into effective prompt ranks for import and rebalance preparation', () => {
    const candidates = [
      row('EUR_GOV_1_3', 'BD_GOV_SHORT_CORE', 1, {
        k: 'ETF_BD',
        l: 'Euro Government Bond 1-3 Years Acc',
        qc: 'EUR',
        y: 'accumulating',
      }),
      row('EUR_GOV_0_1', 'BD_GOV_SHORT_CORE', 2, {
        k: 'ETF_BD',
        l: 'Euro Government Bond 0-1Y Acc',
        qc: 'EUR',
        y: 'accumulating',
      }),
    ];

    const result = prepareExecutablePromptUniverse({
      promptUniverse: candidates,
      classificationUniverse: candidates,
      portfolioInput: {
        baseCurrency: 'EUR',
        horizonBucket: 'lt_12m',
        objective: 'capital_preservation',
        riskUsage: 'capital_protection',
        yieldPreference: 'accumulation',
        plannedWithdrawals: [{ amount: 3000, date: '2027-03-15', probability: 'certain' }],
      },
    });

    expect(result.promptUniverse.map((candidate) => [candidate.i, candidate.rank])).toEqual([
      ['EUR_GOV_0_1', 1],
      ['EUR_GOV_1_3', 2],
    ]);
    expect(result.promptUniverse.every((candidate) => candidate.contextualRank === undefined)).toBe(true);
  });

  test('existing, keep and add protections precede ordinary rank priority', () => {
    const candidates = [
      row('IE00B4L5Y983', 'EQ_THEME_SAT', 1),
      row('IE00B3RBWM25', 'EQ_THEME_SAT', 4),
      row('IE00B5BMR087', 'EQ_THEME_SAT', 3),
      row('US0378331005', 'EQ_THEME_SAT', 2),
    ];

    const result = reorderCandidatesWithinCategorySlots({
      promptUniverse: candidates,
      existingHoldings: [{ isin: 'IE00B3RBWM25' }],
      requestedChanges: {
        isinConstraints: [
          { action: 'keep', isin: 'IE00B5BMR087' },
          { action: 'add', isin: 'US0378331005' },
        ],
      },
    });

    expect(result.map((candidate) => candidate.i)).toEqual(['IE00B3RBWM25', 'IE00B5BMR087', 'US0378331005', 'IE00B4L5Y983']);
  });

  test('a canonical preference theme receives contextual priority over the catalog rank', () => {
    const candidates = [
      row('IE00B4L5Y983', 'EQ_THEME_SAT', 1, {
        l: 'Generic thematic ETF',
        preferenceThemeIds: [],
      }),
      row('IE00BLR6Q544', 'EQ_THEME_SAT', 12, {
        l: 'Video Games & Esports',
        preferenceThemeIds: ['gaming'],
      }),
    ];

    const result = reorderCandidatesWithinCategorySlots({
      promptUniverse: candidates,
      portfolioInput: { preferenceTags: ['gaming'] },
    });

    expect(result.map((candidate) => candidate.i)).toEqual(['IE00BLR6Q544', 'IE00B4L5Y983']);
    expect(buildCandidatePreferencePriorityIndex(candidates, { preferenceTags: ['gaming'] }).matchesByIsin).toEqual(
      new Map([['IE00BLR6Q544', expect.objectContaining({ matchType: 'canonical_theme', matchedTags: ['gaming'] })]])
    );
  });

  test('never derives a product preference from the free note, labels or descriptions', () => {
    const candidates = [
      row('IE000D8FCSD8', 'EQ_THEME_SAT', 1, {
        l: 'Listed Private Equity',
        description: 'Capitale privato quotato.',
        preferenceThemeIds: ['private_equity'],
      }),
      row('FR001400WSZ3', 'BD_GOV_SHORT_CORE', 2, {
        l: 'Amundi Prime Bond',
        preferenceThemeIds: [],
      }),
    ];

    const priorityIndex = buildCandidatePreferencePriorityIndex(candidates, {
      note: 'Capitale da investire nel lungo periodo, senza forzare duration; considero le materie prime.',
    });

    expect(priorityIndex.matchType).toBeNull();
    expect(priorityIndex.matchesByIsin.size).toBe(0);
  });

  test('accepts only supported canonical theme identifiers', () => {
    const candidates = [
      row('IE000D8FCSD8', 'EQ_THEME_SAT', 1, {
        preferenceThemeIds: ['private_equity'],
      }),
    ];

    expect(buildCandidatePreferencePriorityIndex(candidates, { preferenceTags: ['capitale'] }).matchesByIsin.size).toBe(0);
    expect(
      buildCandidatePreferencePriorityIndex(candidates, { preferenceTags: ['private_equity'] }).matchesByIsin.size
    ).toBe(1);
  });

  test('a requested preference tag overrides saved tags for a guided modification', () => {
    const candidates = [
      row('DEFENCE', 'EQ_THEME_SAT', 2, { preferenceThemeIds: ['defense_aerospace'] }),
      row('GOLD', 'CM_GOLD_OPT', 1, { k: 'ETC', preferenceThemeIds: ['gold'] }),
    ];

    const result = reorderCandidatesWithinCategorySlots({
      promptUniverse: candidates,
      portfolioInput: { preferenceTags: ['gold'] },
      requestedChanges: { preferenceTags: ['defense_aerospace'] },
    });

    expect(result.map((candidate) => candidate.i)).toEqual(['DEFENCE', 'GOLD']);
  });

  test('an explicitly cleared preference list does not reuse saved tags', () => {
    const candidates = [
      row('DEFENCE', 'EQ_THEME_SAT', 2, { preferenceThemeIds: ['defense_aerospace'] }),
      row('GOLD', 'EQ_THEME_SAT', 1, { preferenceThemeIds: ['gold'] }),
    ];

    const result = reorderCandidatesWithinCategorySlots({
      promptUniverse: candidates,
      portfolioInput: { preferenceTags: ['defense_aerospace'] },
      requestedChanges: { preferenceTags: [], preferenceTagsProvided: true },
    });

    expect(result.map((candidate) => candidate.i)).toEqual(['GOLD', 'DEFENCE']);
  });

  test('an explicit preference does not displace an existing holding protected by rebalance semantics', () => {
    const candidates = [
      row('IE00B4L5Y983', 'EQ_THEME_SAT', 1, { l: 'Existing theme' }),
      row('IE00BLR6Q544', 'EQ_THEME_SAT', 12, {
        l: 'Generic theme',
        preferenceThemeIds: ['gaming'],
      }),
    ];

    const result = reorderCandidatesWithinCategorySlots({
      promptUniverse: candidates,
      portfolioInput: { preferenceTags: ['gaming'] },
      existingHoldings: [{ isin: 'IE00B4L5Y983' }],
    });

    expect(result.map((candidate) => candidate.i)).toEqual(['IE00B4L5Y983', 'IE00BLR6Q544']);
  });

  test('uses minimum weight and ISIN only as final deterministic tie-breakers', () => {
    const result = reorderCandidatesWithinCategorySlots({
      promptUniverse: [
        row('IE00B5BMR087', 'EQ_HOME_BIAS_OPT', 1, { mw: 2 }),
        row('IE00B4L5Y983', 'EQ_HOME_BIAS_OPT', 1, { mw: 1 }),
        row('IE00B3RBWM25', 'EQ_HOME_BIAS_OPT', 1, { mw: 1 }),
      ],
    });

    expect(result.map((candidate) => candidate.i)).toEqual(['IE00B3RBWM25', 'IE00B4L5Y983', 'IE00B5BMR087']);
  });

  test('unique membership enriches compact metadata and preserves h false', () => {
    const result = prepareExecutablePromptUniverse({
      promptUniverse: [{ i: 'IE00B4L5Y983', k: 'ETF_EQ', l: 'World', p: 110, mw: 1.1 }],
      classificationUniverse: [
        {
          i: 'IE00B4L5Y983',
          k: 'ETF_EQ',
          l: 'World',
          cat: 'EQ_DEV_WORLD_CORE',
          rank: 1,
          y: 'accumulating',
          qc: 'EUR',
          h: false,
          ht: null,
          p: 110,
          mw: 1.1,
        },
      ],
    });

    expect(result.promptUniverse).toEqual([
      {
        i: 'IE00B4L5Y983',
        k: 'ETF_EQ',
        l: 'World',
        cat: 'EQ_DEV_WORLD_CORE',
        rank: 1,
        y: 'accumulating',
        qc: 'EUR',
        h: false,
        p: 110,
        mw: 1.1,
      },
    ]);
    expect(result.diagnostics).toEqual({
      ambiguousMembershipCount: 0,
      ambiguousMembershipIsins: [],
    });
  });

  test('uses the pre-shaping classification universe to resolve tag priority for import and rebalance', () => {
    const result = prepareExecutablePromptUniverse({
      promptUniverse: [
        row('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', 1, { l: 'World Dev' }),
        row('IE00B8BVCK12', 'EQ_DEV_WORLD_CORE', 2, { l: 'World Dev CHF-H' }),
      ],
      classificationUniverse: [
        row('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', 1, { l: 'World Dev' }),
        row('IE00B8BVCK12', 'EQ_DEV_WORLD_CORE', 2, {
          l: 'World Dev CHF-H',
          preferenceThemeIds: ['technology'],
        }),
      ],
      portfolioInput: { preferenceTags: ['technology'] },
    });

    expect(result.promptUniverse.map((candidate) => candidate.i)).toEqual(['IE00B8BVCK12', 'IE00B4L5Y983']);
    expect(result.promptUniverse[0]).toEqual(expect.objectContaining({ i: 'IE00B8BVCK12', rank: 1 }));
  });

  test('does not promote any candidate from a free note during prompt preparation', () => {
    const result = prepareExecutablePromptUniverse({
      promptUniverse: [
        row('IE00B4L5Y983', 'EQ_THEME_SAT', 1, { l: 'Ordinary first choice' }),
        row('IE00BLR6Q544', 'EQ_THEME_SAT', 12, {
          l: 'Generic theme',
          description: 'Video gaming companies.',
        }),
      ],
      classificationUniverse: [
        row('IE00B4L5Y983', 'EQ_THEME_SAT', 1, { l: 'Ordinary first choice' }),
        row('IE00BLR6Q544', 'EQ_THEME_SAT', 12, {
          l: 'Generic theme',
          description: 'Video gaming companies.',
        }),
        row('IE00B3RBWM25', 'EQ_THEME_SAT', 3, { l: 'Video Games & Esports' }),
      ],
      portfolioInput: { note: 'Vorrei includere Video Games & Esports.' },
    });

    expect(result.promptUniverse.map((candidate) => candidate.i)).toEqual(['IE00B4L5Y983', 'IE00BLR6Q544']);
    expect(result.promptUniverse[1]).toEqual(expect.objectContaining({ i: 'IE00BLR6Q544', rank: 12 }));
  });

  test('multiple memberships preserve the candidate without arbitrary cat or rank', () => {
    const result = enrichExecutableCandidatesWithClassificationMetadata({
      promptUniverse: [{ i: 'IE00B4L5Y983', k: 'ETF_EQ', l: 'World', p: 110, mw: 1.1 }],
      classificationUniverse: [
        {
          i: 'IE00B4L5Y983',
          cat: 'EQ_DEV_WORLD_CORE',
          rank: 1,
          y: 'accumulating',
          qc: 'CHF',
          h: false,
          p: 110,
          mw: 1.1,
          fee: 0.2,
        },
        {
          i: 'IE00B4L5Y983',
          cat: 'EQ_HOME_BIAS_OPT',
          rank: 2,
          y: 'accumulating',
          qc: 'CHF',
          h: false,
          p: 110,
          mw: 1.1,
          fee: 0.2,
        },
      ],
    });

    expect(result.promptUniverse).toHaveLength(1);
    expect(result.promptUniverse[0]).toEqual(
      expect.objectContaining({
        i: 'IE00B4L5Y983',
        y: 'accumulating',
        qc: 'CHF',
        h: false,
        p: 110,
        mw: 1.1,
        fee: 0.2,
      })
    );
    expect(result.promptUniverse[0]).not.toHaveProperty('cat');
    expect(result.promptUniverse[0]).not.toHaveProperty('rank');
    expect(result.diagnostics).toEqual({
      ambiguousMembershipCount: 1,
      ambiguousMembershipIsins: ['IE00B4L5Y983'],
    });
  });
});
