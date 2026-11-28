const { buildRiskUsageIntensityGuide } = require('./riskUsageIntensityGuide');

describe('risk usage intensity guide', () => {
  it.each([
    ['it', 'fascia alta coerente', 'non usare maxEquityPct come target automatico'],
    ['en', 'upper coherent range', 'do not use maxEquityPct as an automatic target'],
  ])('keeps profile_consistent generic in %s', (variant, rangeText, ceilingText) => {
    const scenarios = [
      {
        input: { objective: 'moderate_growth', horizonBucket: '3_7y', riskUsage: 'profile_consistent' },
        profile: { profile: { code: 'aggressive' }, constructionPolicy: { limits: { maxEquityPct: 100 } } },
      },
      {
        input: { objective: 'long_term_growth', horizonBucket: 'gt_7y', riskUsage: 'profile_consistent' },
        profile: { profile: { code: 'balanced' }, constructionPolicy: { limits: { maxEquityPct: 60 } } },
      },
    ];

    scenarios.forEach(({ input, profile }) => {
      const guide = buildRiskUsageIntensityGuide(input, profile, { variant });
      expect(guide).toContain(rangeText);
      expect(guide).toContain(ceilingText);
      expect(guide).not.toMatch(/(?:65-70|75-85|80-90)%/);
    });
  });

  it.each([
    ['auto', 'fascia centrale coerente'],
    ['profile_consistent', 'fascia alta coerente'],
    ['more_defensive', 'fascia bassa coerente'],
    ['capital_protection', 'molto bassa o zero'],
  ])('describes %s without profile-specific allocation targets', (riskUsage, expectedText) => {
    const guide = buildRiskUsageIntensityGuide({ riskUsage }, null, { variant: 'it' });
    expect(guide).toContain(expectedText);
    expect(guide).not.toMatch(/(?:65-70|75-85|80-90)%/);
  });

  it('describes all-equity as an exact allocation without weakening diversification constraints', () => {
    const guide = buildRiskUsageIntensityGuide({ riskUsage: 'all_equity' }, null, { variant: 'en' });
    expect(guide).toContain('exactly 100% equities');
    expect(guide).toContain('do not use leverage');
    expect(guide).toContain('individual caps');
    expect(guide).toContain('aggregate budgets');
  });

  it('adds baseline subordination only for import and rebalance prompts', () => {
    const standard = buildRiskUsageIntensityGuide({ riskUsage: 'profile_consistent' }, null, { variant: 'en' });
    const managed = buildRiskUsageIntensityGuide({ riskUsage: 'profile_consistent' }, null, {
      variant: 'import_rebalance',
    });
    expect(standard).not.toContain('subordinate to hard limits');
    expect(managed).toContain('subordinate to hard limits');
    expect(managed).toContain('requestedKeep/requestedAdd/requestedExclude constraints');
  });
});
