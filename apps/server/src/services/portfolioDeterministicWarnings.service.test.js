const {
  CAPITAL_PROTECTION_WARNINGS,
  WHOLE_SHARE_DRIFT_WARNINGS,
  addDeterministicPortfolioWarnings,
} = require('./portfolioDeterministicWarnings.service');

describe('addDeterministicPortfolioWarnings', () => {
  test('adds the Italian capital-protection warning deterministically', () => {
    const proposal = addDeterministicPortfolioWarnings(
      { warnings: ['Rischio cambio residuo.'] },
      { portfolioInput: { riskUsage: 'capital_protection' }, contentLocale: 'it' }
    );

    expect(proposal.warnings).toEqual([CAPITAL_PROTECTION_WARNINGS.it, 'Rischio cambio residuo.']);
  });

  test('replaces an equivalent generated warning with the canonical English copy', () => {
    const proposal = addDeterministicPortfolioWarnings(
      {
        warnings: ['Capital protection is not guaranteed.', 'Residual FX exposure remains.'],
      },
      { portfolioInput: { riskUsage: 'capital_protection' }, contentLocale: 'en' }
    );

    expect(proposal.warnings).toEqual([CAPITAL_PROTECTION_WARNINGS.en, 'Residual FX exposure remains.']);
  });

  test('adds exactly one warning for a capital-preservation objective', () => {
    const proposal = addDeterministicPortfolioWarnings(
      {
        warnings: [
          'La protezione del capitale è un obiettivo di costruzione e non rappresenta una garanzia contro perdite.',
        ],
      },
      { portfolioInput: { objective: 'capital_preservation', riskUsage: 'auto' }, contentLocale: 'it' }
    );

    expect(proposal.warnings).toEqual([CAPITAL_PROTECTION_WARNINGS.it]);
  });

  test('replaces a generated whole-share drift warning with the deterministic copy', () => {
    const proposal = addDeterministicPortfolioWarnings(
      {
        warnings: [
          'Con l’acquisto in quote intere, il peso effettivo dell’ETF azionario può risultare leggermente inferiore al 50% teorico.',
        ],
      },
      {
        portfolioInput: { riskUsage: 'auto' },
        contentLocale: 'it',
        executionIssues: [{ issueType: 'holding_weight_drift', weightDriftPct: -0.6 }],
      }
    );

    expect(proposal.warnings).toEqual([WHOLE_SHARE_DRIFT_WARNINGS.it]);
  });

  test('does not add a whole-share warning when execution has no drift issue', () => {
    const proposal = { warnings: ['Existing warning.'] };

    expect(
      addDeterministicPortfolioWarnings(proposal, {
        portfolioInput: { riskUsage: 'auto' },
        executionIssues: [],
      })
    ).toBe(proposal);
  });

  test('does not change proposals outside capital-protection mode', () => {
    const proposal = { warnings: ['Existing warning.'] };

    expect(
      addDeterministicPortfolioWarnings(proposal, {
        portfolioInput: { riskUsage: 'more_defensive' },
        contentLocale: 'en',
      })
    ).toBe(proposal);
  });
});
