const {
  REBALANCE_NARRATIVE_VERSION,
  buildRebalanceNarrativeFacts,
  synchronizeRebalanceProposalNarrative: synchronize,
} = require('./portfolioRebalanceNarrative.service');
const { USER_DIRECTED_ALL_EQUITY_WARNINGS } = require('./portfolioDeterministicWarnings.service');

const profile = {
  profile: { code: 'aggressive', label: 'Aggressivo' },
  constructionPolicy: { limits: { maxEquityPct: 25 } },
};

function proposal(overrides = {}) {
  return {
    summary_en: 'La proposta riduce il peso del fondo globale.',
    strategy_en: 'La proposta è adatta a un profilo dinamico.',
    holdings: [
      { isin: 'GLOBAL', weight: 30 },
      { isin: 'BOND', weight: 70 },
    ],
    asset_allocation: { equities: 30, bonds: 70, commodities: 0, cash: 0 },
    strengths: ['La componente globale è stata ridotta.'],
    future_watchouts: ['Monitorare i costi di negoziazione.'],
    warnings: [],
    ...overrides,
  };
}

function visibleText(value) {
  return ['summary_en', 'strategy_en', 'strengths', 'future_watchouts', 'warnings']
    .map((key) => JSON.stringify(value[key]))
    .join(' ');
}

function cashExecution(overrides = {}) {
  return {
    complete: true,
    baseCurrency: 'USD',
    executionResidualCashPct: 6.32,
    executionResidualCashBase: 632,
    cashExecution: {
      targetWeightPct: 30,
      investedWeightPct: 26.46,
      residualContributionPct: 3.54,
      realizedWeightPct: 30,
      unallocatedResidualPct: 2.78,
    },
    ...overrides,
  };
}

describe('rebalance narrative facts', () => {
  test.each([
    'Il capitale resta al sicuro anche negli scenari peggiori.',
    'La volatilità e il rischio di credito sono inferiori rispetto alla situazione attuale.',
    'Il rendimento sarà superiore senza sacrificare stabilità.',
  ])('does not preserve unsupported financial assurances as qualitative strategy: %s', (strategy) => {
    const result = synchronize(proposal({ strategy_en: strategy }), {
      currentAllocation: { equities: 20, bonds: 80, commodities: 0, cash: 0 },
      sourceContentLocale: 'it',
    });
    expect(result.strategy_en).not.toContain(strategy);
    expect(result.strategy_en).toContain('quota maggiore');
  });
  test.each([
    [
      'it',
      'La crescita di lungo periodo può accompagnarsi a oscillazioni temporanee. Le strategie tematiche possono oscillare più del mercato globale.',
    ],
    [
      'en',
      'Long-term growth can involve temporary fluctuations. Thematic strategies can fluctuate more than the broad market.',
    ],
  ])('preserves concise qualitative prompt copy in its requested language (%s)', (contentLocale, strategy) => {
    const result = synchronize(proposal({ strategy_en: strategy }), { contentLocale, sourceContentLocale: contentLocale });
    expect(result.strategy_en).toBe(strategy);
    expect(result.strategy_en).not.toMatch(/GLOBAL|BOND|→|cashExecution/);
    expect(result.strategy_en.split(/\s+/).length).toBeLessThan(50);
  });
  test('distinguishes a fund increase from the reduction of the overall equity class', () => {
    const result = synchronize(proposal(), {
      currentHoldings: [
        { isin: 'APPLE', weight: 80 },
        { isin: 'GLOBAL', weight: 20 },
      ],
      currentAllocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
      riskProfileResult: profile,
    });
    expect(result.strategy_en).toContain('quota minore');
    expect(result.strategy_en).not.toMatch(/GLOBAL|APPLE|→/);
    expect(visibleText(result)).not.toMatch(/globale è stata ridotta|profilo dinamico/i);
    expect(result.narrativeFacts.holdings.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'GLOBAL',
          beforeWeightPct: 20,
          targetWeightPct: 30,
          deltaPct: 10,
          change: 'increased',
        }),
      ])
    );
    expect(result.narrativeNormalization.replaced.strategy_en).toBe('La proposta è adatta a un profilo dinamico.');
  });

  test('counts four to five distinct positive instruments without claiming an unchanged count', () => {
    const before = ['A', 'B', 'C', 'D'].map((isin) => ({ isin, weight: 25 }));
    const result = synchronize(
      proposal({
        holdings: ['A', 'B', 'C', 'D', 'E'].map((isin) => ({ isin, weight: 20 })),
        summary_en: 'Nessun aumento del numero di posizioni.',
        strategy_en: 'Cinque strumenti, senza aumentare il numero di posizioni.',
        strengths: ['Il numero di strumenti resta invariato.'],
        future_watchouts: ['Monitorare le quattro posizioni.'],
      }),
      { currentHoldings: before }
    );
    expect(result.summary_en).toContain('4 nella composizione iniziale e 5 nella proposta');
    expect(visibleText(result)).not.toMatch(/senza aumentare|resta invariato|quattro posizioni/);
    expect(result.narrativeFacts.holdings).toMatchObject({ beforeCount: 4, targetCount: 5 });
    expect(result.future_watchouts).toContain(
      'Più strumenti non dimostrano maggiore diversificazione degli investimenti sottostanti: verificare le sovrapposizioni.'
    );
  });

  test('reports the complete removal of one government bond position, not a partial sale', () => {
    const result = synchronize(
      proposal({
        holdings: [
          { isin: 'GLOBAL', weight: 25 },
          { isin: 'ULTRASHORT', weight: 35 },
          { isin: 'AGGH', weight: 35 },
          { isin: 'INFL', weight: 5 },
        ],
        strategy_en: 'Rimuove una parte della posizione governativa e conserva un profilo prudente.',
        warnings: ['Monitorare la rimozione parziale della posizione governativa.'],
      }),
      {
        currentHoldings: [
          { isin: 'GLOBAL', weight: 20 },
          { isin: 'GOV', weight: 35 },
          { isin: 'AGGH', weight: 40 },
          { isin: 'INFL', weight: 5 },
        ],
      }
    );
    expect(result.narrativeFacts.holdings.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ isin: 'GOV', targetWeightPct: 0, change: 'removed' }),
        expect.objectContaining({ isin: 'ULTRASHORT', beforeWeightPct: 0, change: 'added' }),
      ])
    );
    expect(visibleText(result)).not.toMatch(/parziale|profilo prudente/);
    expect(result.strategy_en).not.toMatch(/GOV|ULTRASHORT|Profilo investitore/);
  });

  test('uses saved Aggressivo identity independently of the 25% policy limit', () => {
    const result = synchronize(
      proposal({
        future_watchouts: ['Monitorare il profilo prudente.', 'Il cliente dinamico potrebbe reagire alle oscillazioni.'],
        warnings: ['Il profilo può perdere al massimo il 5%.'],
      }),
      { riskProfileResult: profile }
    );
    expect(result.strategy_en).not.toContain('Profilo investitore registrato');
    expect(result.narrativeFacts.profile).toEqual({
      available: true,
      code: 'aggressive',
      label: 'Aggressivo',
      maxEquityPct: 25,
    });
    expect(visibleText(result)).not.toMatch(/dinamico|prudente|massimo il 5%/);
  });

  test('does not infer a profile from a legacy risk number or a construction limit', () => {
    const facts = buildRebalanceNarrativeFacts(proposal(), {
      riskProfileResult: { risk: 2, constructionPolicy: { limits: { maxEquityPct: 30 } } },
    });
    expect(facts.profile).toEqual({ available: false, code: null, label: null, maxEquityPct: null });
  });

  test('distinguishes monetary target, actual investment, assigned and total residual cash', () => {
    const execution = cashExecution();
    const result = synchronize(
      proposal({
        summary_en: 'Il 30% è investito in strumenti monetari.',
        asset_allocation: { equities: 35, bonds: 35, commodities: 0, cash: 30 },
        execution,
      })
    );
    expect(result.summary_en).toContain('30% componente monetaria');
    expect(result.summary_en).not.toContain('investito');
    expect(result.strategy_en).not.toMatch(/26,46|3,54|2,78|6,32/);
    expect(result.strategy_en.length).toBeLessThan(600);
    expect(result.narrativeFacts.execution.cash).toEqual(execution.cashExecution);
    expect(result.execution).toBe(execution);
  });

  test.each([
    undefined,
    cashExecution({ complete: false }),
    cashExecution({ cashExecution: { targetWeightPct: 30, investedWeightPct: null } }),
  ])('does not turn missing or incomplete cash execution into zero actual investment (%#)', (execution) => {
    const result = synchronize(proposal({ execution }));
    expect(result.narrativeFacts.execution.cash).toBeNull();
    expect(result.strategy_en).not.toContain('investito effettivo');
    expect(result.strategy_en).not.toContain('investito effettivo 0%');
  });

  test.each([
    ['it', 'Importi e quantità di alcuni strumenti non sono ancora verificati.'],
    ['en', 'Amounts and quantities for some investments have not yet been verified.'],
  ])('keeps the incomplete execution warning visible and localized (%s)', (contentLocale, warning) => {
    const result = synchronize(proposal({ execution: cashExecution({ complete: false }) }), { contentLocale });
    expect(result.warnings[0]).toBe(warning);
    expect(result.execution.complete).toBe(false);
  });

  test.each(['it', 'en'])(
    'keeps one incomplete execution warning through repeated cache/resume rendering (%s)',
    (locale) => {
      const criticalWarning = USER_DIRECTED_ALL_EQUITY_WARNINGS[locale];
      const input = proposal({ warnings: [criticalWarning], execution: cashExecution({ complete: false }) });
      const original = JSON.parse(JSON.stringify(input));
      let result = synchronize(input, { contentLocale: locale, trustedWarnings: input.warnings });
      const executionWarning = result.warnings[0];
      for (let i = 0; i < 3; i += 1) {
        result = synchronize(result, { contentLocale: locale, trustedWarnings: result.warnings });
        expect(result.warnings).toEqual([executionWarning, criticalWarning]);
      }
      expect(input).toEqual(original);
      expect(result.execution).toBe(input.execution);
      expect(result.holdings).toBe(input.holdings);
      expect(result.narrativeNormalization.contentLocale).toBe(locale);
    }
  );

  test.each([
    ['it', 'en', 'Le strategie tematiche possono oscillare più del mercato globale.'],
    ['en', 'it', 'Thematic strategies can fluctuate more than the broad market.'],
  ])('replaces the strategy and execution warning after a language change (%s → %s)', (source, target, strategy) => {
    const criticalWarning = USER_DIRECTED_ALL_EQUITY_WARNINGS[source];
    const first = synchronize(
      proposal({
        strategy_en: strategy,
        future_watchouts: [strategy],
        warnings: [criticalWarning],
        execution: cashExecution({ complete: false }),
      }),
      {
        contentLocale: source,
        sourceContentLocale: source,
        trustedWarnings: [criticalWarning],
        riskProfileResult: profile,
      }
    );
    expect(first.strategy_en).toBe(strategy);
    expect(first.future_watchouts).toContain(strategy);
    const result = synchronize(first, {
      contentLocale: target,
      trustedWarnings: first.warnings,
      riskProfileResult: profile,
    });
    const expected = synchronize(proposal(), { contentLocale: target, riskProfileResult: profile });
    expect(result.strategy_en).toBe(expected.strategy_en);
    expect(result.strategy_en).not.toContain(strategy);
    expect(result.future_watchouts).toEqual(expected.future_watchouts);
    expect(result.warnings).not.toContain(first.warnings[0]);
    expect(result.warnings).not.toContain(first.warnings[2]);
    expect(result.warnings).toHaveLength(3);
    expect(result.warnings).toContain(criticalWarning);
    expect(result.warnings).toContain(expected.warnings[0]);
    expect(result.narrativeNormalization.omitted).toContainEqual({
      field: 'strategy_en',
      text: strategy,
      reason: 'source_language_changed',
    });
    const repeated = synchronize(result, {
      contentLocale: target,
      trustedWarnings: result.warnings,
      riskProfileResult: profile,
    });
    expect(repeated.strategy_en).toBe(result.strategy_en);
    expect(repeated.future_watchouts).toEqual(result.future_watchouts);
    expect(repeated.warnings).toEqual(result.warnings);
    expect(result.execution).toBe(first.execution);
    expect(result.holdings).toBe(first.holdings);
  });

  test.each([undefined, null, 'de'])('uses a safe fallback when legacy source language is unknown (%s)', (source) => {
    const strategy = 'Thematic strategies can fluctuate more than the broad market.';
    const result = synchronize(proposal({ strategy_en: strategy }), {
      contentLocale: 'it',
      ...(source !== undefined ? { sourceContentLocale: source } : {}),
    });
    expect(result.strategy_en).toContain('rischio di credito');
    expect(result.strategy_en).not.toContain(strategy);
    expect(result.narrativeNormalization.omitted).toContainEqual({
      field: 'strategy_en',
      text: strategy,
      reason: 'source_language_unknown',
    });
  });

  test('removes an obsolete execution warning after successful repricing without dropping a critical warning', () => {
    const criticalWarning = USER_DIRECTED_ALL_EQUITY_WARNINGS.it;
    const incomplete = synchronize(proposal({ execution: cashExecution({ complete: false }) }));
    const input = { ...incomplete, execution: cashExecution(), warnings: [...incomplete.warnings, criticalWarning] };
    const result = synchronize(input, { trustedWarnings: input.warnings });
    expect(result.warnings).toEqual([criticalWarning]);
    expect(result.execution).toBe(input.execution);
  });

  test('aggregates normalized duplicate ISINs, ignores zero weights, and accepts complete fractional weights', () => {
    const facts = buildRebalanceNarrativeFacts(
      proposal({
        holdings: [
          { isin: ' A ', weight: 20 },
          { isin: 'a', weight: 10 },
          { isin: 'B', weight: 70 },
          { isin: 'ZERO', weight: 0 },
        ],
      }),
      {
        currentHoldings: [
          { isin: 'a', weight: 0.2 },
          { isin: 'b', weight: 0.8 },
        ],
      }
    );
    expect(facts.holdings).toMatchObject({ beforeCount: 2, targetCount: 2, comparisonAvailable: true });
    expect(facts.holdings.changes.find((row) => row.isin === 'A')).toMatchObject({
      beforeWeightPct: 20,
      targetWeightPct: 30,
      deltaPct: 10,
    });
  });

  test('does not scale a partial 0.5% position or invent changes from missing weights', () => {
    const partial = buildRebalanceNarrativeFacts(proposal({ holdings: [{ isin: 'A', weight: 0.5 }] }), {
      currentHoldings: [{ isin: 'A', weight: 0.4 }],
    });
    expect(partial.holdings.changes[0]).toMatchObject({ beforeWeightPct: 0.4, targetWeightPct: 0.5, deltaPct: 0.1 });
    const missing = buildRebalanceNarrativeFacts(proposal(), { currentHoldings: [{ isin: 'A', weight: null }] });
    expect(missing.holdings).toMatchObject({ beforeCount: null, comparisonAvailable: false, changes: [] });
    expect(missing.allocation.before).toEqual({ equities: null, bonds: null, commodities: null, cash: null });
  });

  test('separates positive target instruments from those with executable whole shares', () => {
    const result = synchronize(
      proposal({
        execution: cashExecution({
          holdings: [
            { isin: 'GLOBAL', quantity: 0 },
            { isin: 'BOND', quantity: 10 },
          ],
        }),
      })
    );
    expect(result.narrativeFacts.holdings).toMatchObject({ targetCount: 2, executedCount: 1 });
    expect(result.summary_en).toContain('quote effettivamente acquistabili: 1');
  });

  test('retains qualitative prospective cautions without splitting decimal sentences into invented fragments', () => {
    const watchout = 'Monitorare i costi di negoziazione.';
    const result = synchronize(
      proposal({
        future_watchouts: [watchout, 'Il tasso reale del 3.8% potrebbe cambiare.', 'Review trading costs periodically.'],
      }),
      { sourceContentLocale: 'it' }
    );
    expect(result.future_watchouts).toEqual(expect.arrayContaining([watchout, 'Review trading costs periodically.']));
    expect(result.future_watchouts.some((text) => text.includes('rischio di credito'))).toBe(true);
    expect(result.narrativeNormalization.omitted).toContainEqual({
      field: 'future_watchouts',
      text: 'Il tasso reale del 3.8% potrebbe cambiare.',
      reason: 'numeric_claim',
    });
    expect(visibleText(result)).not.toContain('8%');
  });

  test('retains only explicitly trusted operational warnings, even when they contain numbers and profile wording', () => {
    const operational = USER_DIRECTED_ALL_EQUITY_WARNINGS.it;
    const aiWarning = 'Il profilo consente al massimo perdite del 5%.';
    const result = synchronize(proposal({ warnings: [operational, aiWarning] }), { trustedWarnings: [operational] });
    expect(result.warnings).toEqual([operational]);
    expect(result.narrativeNormalization.omitted).toContainEqual({
      field: 'warnings',
      text: aiWarning,
      reason: 'numeric_claim',
    });
    const untrusted = synchronize(proposal({ warnings: [operational] }));
    expect(untrusted.warnings).toEqual([]);
  });

  test('supports English and keeps the operational data identical without mutating the source', () => {
    const input = proposal({ execution: cashExecution(), validation: { accepted: true } });
    const original = JSON.parse(JSON.stringify(input));
    const options = {
      currentHoldings: [
        { isin: 'GLOBAL', weight: 20 },
        { isin: 'BOND', weight: 80 },
      ],
      riskProfileResult: profile,
      contentLocale: 'en',
    };
    const result = synchronize(input, options);
    expect(result.summary_en).toContain('Proposed target allocation: 30% equities');
    expect(result.strategy_en).toContain('The bond component');
    expect(result.strategy_en).not.toMatch(/GLOBAL|26.46|Profilo|liquidità/);
    expect(result.narrativeFacts.version).toBe(REBALANCE_NARRATIVE_VERSION);
    expect(input).toEqual(original);
    ['holdings', 'asset_allocation', 'execution', 'validation'].forEach((key) => expect(result[key]).toBe(input[key]));
    const repeated = synchronize(result, options);
    expect(visibleText(repeated)).toBe(visibleText(result));
    expect(repeated.narrativeFacts).toEqual(result.narrativeFacts);
  });

  test.each([null, undefined, [], 'invalid'])('leaves invalid proposals unchanged (%#)', (input) => {
    expect(synchronize(input)).toBe(input);
  });

  test('explains the equity tradeoff without claiming loss protection or duplicating ISIN deltas', () => {
    const result = synchronize(proposal(), {
      currentAllocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
      currentHoldings: [{ isin: 'GLOBAL', weight: 100 }],
      riskProfileResult: profile,
    });
    expect(result.strengths).toHaveLength(1);
    expect(result.strengths[0]).toContain('quota minore');
    expect(result.strengths.join(' ')).not.toContain('GLOBAL');
    expect(result.future_watchouts.join(' ')).toContain('partecipazione ai rialzi');
    expect(result.future_watchouts.join(' ')).toContain('non dimostra una perdita massima inferiore');
    expect(result.warnings.join(' ')).toContain('ordinario del profilo è 25%');
  });

  test('same allocation and an explicit equity override do not imply identical risk or apply the ordinary cap', () => {
    const result = synchronize(
      proposal({
        holdings: [{ isin: 'OTHER', weight: 100 }],
        asset_allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
      }),
      {
        currentHoldings: [{ isin: 'GLOBAL', weight: 100 }],
        currentAllocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
        riskProfileResult: profile,
        contentLocale: 'en',
      }
    );
    expect(result.future_watchouts.join(' ')).toContain('do not mean unchanged risk');
    expect(result.future_watchouts.join(' ')).not.toMatch(/bond component|monetary instruments/);
    expect(result.warnings.join(' ')).toContain('ordinary equity limit is 25%');
    expect(result.asset_allocation.equities).toBe(100);
  });
});
