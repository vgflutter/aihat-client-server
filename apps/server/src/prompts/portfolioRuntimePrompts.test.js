const { decisionUsefulInsightsPrompt, interestRatesPrompt } = require('./portfolioRuntimePrompts');

describe('portfolio runtime prompts', () => {
  test('interestRatesPrompt stays diagnostic and non-operational', () => {
    const prompt = interestRatesPrompt(
      'ChatGPT',
      {
        assets: [{ isin: 'IE00B3F81R35', nome: 'Global Aggregate Bond ETF', importo: 5000 }],
      },
      { centralBanks: { CHF: { policyRate: 1 } } }
    );

    expect(prompt).toContain('This is an interest-rate diagnosis, NOT a portfolio proposal.');
    expect(prompt).toContain('Do NOT generate holdings.');
    expect(prompt).toContain('Do NOT generate a new asset allocation.');
    expect(prompt).toContain('Do NOT suggest ISINs, tickers, ETFs, funds, bonds, products or specific instruments.');
    expect(prompt).toContain('Do NOT write buy/sell instructions, trading orders or execution advice.');
    expect(prompt).toContain('Recommendations must be diagnostic observations');
    expect(prompt).toContain('the server will normalize empty/NA sections');
    expect(prompt).not.toContain('All recommendations MUST be implementable');
    expect(prompt).not.toContain('short-duration bond ETF');
    expect(prompt).not.toContain('currency-hedged equity ETF');
    expect(prompt).not.toContain('instead of "FX forwards"');
  });

  test('decisionUsefulInsightsPrompt remains a diagnosis prompt without proposal schema', () => {
    const prompt = decisionUsefulInsightsPrompt(
      'ChatGPT',
      [{ isin: 'IE00B4L5Y983', nome: 'World Equity ETF', importo: 10000 }],
      { asset_class: { Equities: 100 } }
    );

    expect(prompt).toContain('Your job is NOT to rewrite the portfolio proposal');
    expect(prompt).toContain('Do NOT provide a full rebalance proposal.');
    expect(prompt).toContain('Use ONLY the supplied portfolio data and precomputed statistics.');
    expect(prompt).toContain('Do NOT generate holdings or a final portfolio proposal.');
    expect(prompt).toContain('Do NOT suggest ISINs, tickers, products, funds, ETFs, bonds or replacement instruments.');
    expect(prompt).toContain('Do NOT write buy/sell language or execution wording');
    expect(prompt).toContain('not trading instructions');
    expect(prompt).toContain('"analysis_overview"');
    expect(prompt).not.toContain('"holdings": [');
    expect(prompt).not.toContain('"summary_en": string');
    expect(prompt).not.toContain('"strategy_en": string');
  });

  test('decisionUsefulInsightsPrompt uses requested narrative language', () => {
    const englishPrompt = decisionUsefulInsightsPrompt(
      'ChatGPT',
      [{ isin: 'IE00B4L5Y983', nome: 'World Equity ETF', importo: 10000 }],
      { asset_class: { Equities: 100 } },
      'en'
    );
    const italianPrompt = decisionUsefulInsightsPrompt(
      'ChatGPT',
      [{ isin: 'IE00B4L5Y983', nome: 'World Equity ETF', importo: 10000 }],
      { asset_class: { Equities: 100 } },
      'it'
    );

    expect(englishPrompt).toContain('Write all narrative text values in natural English.');
    expect(englishPrompt).not.toContain('Write all narrative text values in natural Italian.');
    expect(italianPrompt).toContain('Write all narrative text values in natural Italian.');
  });
});
