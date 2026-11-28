const {
  BASELINE_EQUITY_MAX_INCREASE_PCT,
  PROFILE_LIMITS,
  applyBaselineEquityIncreaseGuardrail,
  buildConstructionPolicy,
  hasExplicitEquityIncreaseRequest,
} = require('./portfolioConstructionPolicy.service');

const PROFILES = ['very_conservative', 'conservative', 'balanced', 'dynamic', 'aggressive'];
const LOSSES = ['loss_5', 'loss_10', 'loss_20', 'loss_40'];

describe('portfolio construction policy', () => {
  test.each(PROFILES.flatMap((profile) => LOSSES.map((loss) => [profile, loss])))(
    'keeps profile identity and only restricts limits for %s + %s',
    (profile, loss) => {
      const policy = buildConstructionPolicy(profile, loss);

      for (const [field, base] of Object.entries(PROFILE_LIMITS[profile])) {
        expect(policy.limits[field]).toBeLessThanOrEqual(base);
      }
    }
  );

  test('AGGRESSIVE + STRONG keeps the profile and applies strong construction limits', () => {
    const policy = buildConstructionPolicy('aggressive', 'loss_5');

    expect(policy.guardrail.code).toBe('strong');
    expect(policy.limits.maxEquityPct).toBe(25);
    expect(policy.budgets).toEqual(
      expect.objectContaining({
        singleStocks: 0,
        crypto: 0,
        satellites: 0,
        highRiskBonds: 0,
      })
    );
  });

  test('VERY_PRUDENT + NONE leaves the base construction policy unchanged', () => {
    const policy = buildConstructionPolicy('very_conservative', 'loss_40');

    expect(policy.guardrail.code).toBe('none');
    expect(policy.limits).toEqual(PROFILE_LIMITS.very_conservative);
  });

  test('keeps product caps outside the profile policy and retains the aggregate single-stock budget', () => {
    const policy = buildConstructionPolicy('aggressive', 'loss_10');

    expect(policy.limits).not.toHaveProperty('maxSingleAssetPct');
    expect(policy.limits).not.toHaveProperty('minLiquidityPct');
    expect(policy.budgets.singleStocks).toBe(5);
  });

  test('caps a maintenance proposal at ten equity points above its baseline without changing profile identity', () => {
    const riskProfileResult = {
      profile: { code: 'aggressive', label: 'Aggressivo' },
      constructionPolicy: { limits: { maxEquityPct: 100, maxCommoditiesPct: 15 }, budgets: {} },
    };
    const result = applyBaselineEquityIncreaseGuardrail({ riskProfileResult, baselineEquityPct: 50 });

    expect(BASELINE_EQUITY_MAX_INCREASE_PCT).toBe(10);
    expect(result.riskProfileResult.profile).toEqual(riskProfileResult.profile);
    expect(result.riskProfileResult.constructionPolicy.limits.maxEquityPct).toBe(60);
    expect(result.review).toEqual(
      expect.objectContaining({
        code: 'baseline_equity_increase_guardrail',
        binding: true,
        baselineEquityPct: 50,
        allowedIncreasePct: 10,
        maxEquityPct: 60,
      })
    );
  });

  test('never expands a stricter profile policy', () => {
    const riskProfileResult = {
      profile: { code: 'balanced' },
      constructionPolicy: { limits: { maxEquityPct: 60 }, budgets: {} },
    };
    const result = applyBaselineEquityIncreaseGuardrail({ riskProfileResult, baselineEquityPct: 70 });

    expect(result.riskProfileResult.constructionPolicy.limits.maxEquityPct).toBe(60);
    expect(result.review.binding).toBe(false);
  });

  test.each([null, undefined, '', '  ', false, true, [], {}, NaN, Infinity, -1, 101])(
    'does not invent an equity baseline from %j',
    (baselineEquityPct) => {
      const result = applyBaselineEquityIncreaseGuardrail({
        riskProfileResult: null,
        baselineEquityPct,
        allowMissingProfile: true,
      });
      expect(result.riskProfileResult).toBeNull();
      expect(result.review).toEqual({ applied: false, reason: 'baseline_equity_unavailable' });
    }
  );

  test.each([0, '0'])('keeps an explicit zero baseline valid: %j', (baselineEquityPct) => {
    const result = applyBaselineEquityIncreaseGuardrail({
      riskProfileResult: null,
      baselineEquityPct,
      maxIncreasePct: 0,
      allowMissingProfile: true,
    });
    expect(result.review).toMatchObject({ applied: true, baselineEquityPct: 0, maxEquityPct: 0 });
  });

  test('recognizes only explicit growth requests and not profile_consistent', () => {
    expect(hasExplicitEquityIncreaseRequest({ portfolioInput: { riskUsage: 'profile_consistent' } })).toBe(false);
    expect(
      hasExplicitEquityIncreaseRequest({ requestedChanges: { objectives: ['less_concentration', 'more_growth'] } })
    ).toBe(true);
    expect(hasExplicitEquityIncreaseRequest({ portfolioInput: { riskUsage: 'all_equity' } })).toBe(true);
  });
});
