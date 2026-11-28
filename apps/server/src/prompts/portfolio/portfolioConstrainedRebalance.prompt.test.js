const { portfolioConstrainedRebalancePrompt } = require('./portfolioConstrainedRebalance.prompt');

describe('portfolio constrained rebalance prompt', () => {
  test('keeps the frozen sleeve immutable while preferring continuity in the modifiable sleeve', () => {
    const prompt = portfolioConstrainedRebalancePrompt({
      portfolioInput: {
        risk: 'balanced',
      },
      investorDefaults: {
        constructionPolicy: {
          limits: {
            maxEquityPct: 60,
          },
        },
      },
      frozenHoldings: [
        {
          isin: 'CH0000000001',
          weight: 20,
        },
      ],
      modifiableHoldings: [
        {
          isin: 'IE00B3YLTY66',
          weight: 80,
          assetClass: 'equity',
        },
      ],
      candidateUniverse: [
        {
          i: 'IE00B14X4S71',
          ac: 'bonds',
        },
      ],
      frozenWeightPct: 20,
      modifiableWeightPct: 80,
      equityArchitecture: 'global_core',
      architectureRequirements: [['EQ_ALL_WORLD_CORE']],
      contentLocale: 'it',
    });
    expect(prompt).toMatch(/Frozen holdings are immutable/i);
    expect(prompt).toMatch(/Minimize unnecessary turnover/i);
    expect(prompt).toMatch(/prefer a candidate with a similar verified asset class/i);
    expect(prompt).toMatch(/continuity is a preference, not an excuse/i);
    expect(prompt).toMatch(/Never claim that the total portfolio is fully aligned/i);
    expect(prompt).toMatch(/Treat turnover as a cost/i);
    expect(prompt).toMatch(/dominant diversified equity core/i);
    expect(prompt).toMatch(/Diversify the bond sleeve by economic function/i);
    expect(prompt).toMatch(/Do not expose compact taxonomy codes/i);
    expect(prompt).toMatch(/"none" is not, by itself, a zero-equity constraint/i);
    expect(prompt).toMatch(/When the server still supplies eligible equity candidates/i);
    expect(prompt).toMatch(/Do not reintroduce ineligible equities or override an explicit zero-equity constraint/i);
    const payload = JSON.parse(prompt.split('INPUT DATA\n')[1]);
    expect(payload.architectureRequirements).toEqual([['EQ_ALL_WORLD_CORE']]);
    expect(prompt).toMatch(/at least one holding from each.*architectureRequirements/i);
  });
});
