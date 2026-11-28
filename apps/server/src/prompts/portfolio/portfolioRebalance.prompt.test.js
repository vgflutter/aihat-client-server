const { portfolioRebalancePrompt } = require('./portfolioRebalance.prompt');

describe('portfolioRebalancePrompt', () => {
  function buildPrompt(overrides = {}) {
    return portfolioRebalancePrompt({
      portfolioInput: {
        objective: 'capital_protection',
        horizonBucket: 'lt_12m',
        riskUsage: 'profile_consistent',
        amount: 50000,
        baseCurrency: 'CHF',
        geos: ['global'],
        yieldPreference: 'auto',
        ...(overrides.portfolioInput || {}),
      },
      existingPortfolio: {
        baseCurrency: 'CHF',
        totalAmount: 50000,
        holdings: [
          {
            isin: 'IE00B4L5Y983',
            name: 'Current equity ETF',
            amount: 35000,
            weight: 70,
            assetClass: 'equity',
          },
          {
            isin: 'IE00B3F81R35',
            name: 'Current bond ETF',
            amount: 10000,
            weight: 20,
            assetClass: 'bonds',
          },
          {
            isin: 'IE00B579F325',
            name: 'Current gold ETC',
            amount: 5000,
            weight: 10,
            assetClass: 'commodities',
          },
        ],
      },
      diagnostics: {
        summary: 'Il portafoglio corrente supera i limiti Prudente.',
        metrics: {
          assetAllocation: {
            equities: 70,
            bonds: 20,
            commodities: 10,
            cash: 0,
          },
        },
      },
      investorDefaults: {
        riskProfile: {
          profileSummary: 'Profilo Prudente.',
          portfolioPromptText: 'Profilo Prudente: rispettare i limiti operativi e ridurre concentrazione.',
          profile: {
            code: 'conservative',
            label: 'Prudente',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 35,
              maxCommoditiesPct: 5,
              minLiquidityPct: 5,
              maxSingleAssetPct: 15,
            },
          },
        },
      },
      universe: [
        {
          i: 'IE00B4L5Y983',
          k: 'ETF_EQ',
          l: 'World equity ETF',
          x: 4,
          mw: 1,
          cap: 70,
        },
        {
          i: 'IE00B3F81R35',
          k: 'ETF_BD',
          l: 'Global bond ETF',
          x: 2,
          mw: 1,
          cap: 40,
        },
        {
          i: 'LU1230136894',
          k: 'ETF_MM',
          l: 'CHF money market ETF',
          x: 1,
          mw: 1,
          cap: 40,
        },
      ],
      macro: '',
      contentLocale: 'it',
      rebalanceContext: {
        portfolioAgeDays: 45,
        recentlyCreated: false,
      },
      ...overrides,
    });
  }

  it('renders an explicit client risk profile block with hard limits and interpretation', () => {
    const prompt = buildPrompt();
    expect(prompt).toContain('PROFILO RISCHIO CLIENTE');
    expect(prompt).toContain('Profilo calcolato: Prudente.');
    expect(prompt).toContain('Sintesi operativa:');
    expect(prompt).toContain('Profilo Prudente: rispettare i limiti operativi e ridurre concentrazione.');
    expect(prompt).toContain('Limiti da rispettare:');
    expect(prompt).toContain('Azionario massimo: 35%.');
    expect(prompt).toContain('Materie prime massimo: 5%.');
    expect(prompt).toContain(
      "Componente monetaria strategica: ammessa per l'esigenza dichiarata (short_horizon); minimo 0%."
    );
    expect(prompt).toContain("I cap specifici per strumento sono indicati nel campo cap dell'universo candidato.");
    expect(prompt).not.toContain('Peso massimo per singolo strumento: 15%.');
    expect(prompt).toContain('Interpretazione:');
    expect(prompt).toContain("Il profilo calcolato descrive l'investitore");
    expect(prompt).toContain('il tetto base della construction policy associata al profilo');
    expect(prompt).toContain("Il portafoglio puo' essere piu prudente dei limiti.");
    expect(prompt).toContain('Non ricalcolare il profilo.');
    expect(prompt).toContain('Non reinterpretare il questionario.');
  });
  it('describes near-term withdrawal coverage as capital reserved for the planned withdrawal', () => {
    const prompt = buildPrompt({
      portfolioInput: {
        amount: 30000,
        baseCurrency: 'EUR',
        plannedWithdrawals: [
          {
            amount: 8000,
            date: '2026-12',
            probability: 'certain',
          },
        ],
      },
    });
    expect(prompt).toContain('Capitale riservato al prelievo programmato: minimo 27%.');
    expect(prompt).toContain('non presentarlo come liquidita difensiva generica');
  });
  it('keeps candidate caps authoritative when risk profile is provided as investorDefaults.result', () => {
    const prompt = buildPrompt({
      investorDefaults: {
        result: {
          portfolioPromptText: 'Profilo Bilanciato.',
          profile: {
            code: 'balanced',
            label: 'Bilanciato',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 60,
              maxCommoditiesPct: 10,
              minLiquidityPct: 5,
              maxSingleAssetPct: 20,
            },
          },
        },
      },
    });
    expect(prompt).toContain('"cap":70');
    expect(prompt).not.toContain('Peso massimo per singolo strumento: 20%.');
    expect(prompt).not.toContain('"maxSingleAssetPct"');
  });
  it('removes a legacy uniform single-instrument cap from the risk narrative', () => {
    const prompt = buildPrompt({
      investorDefaults: {
        riskProfile: {
          profileSummary: 'Profilo Prudente.',
          portfolioPromptText: 'Profilo Prudente; peso massimo per singolo strumento 20%; privilegiare strumenti semplici.',
          profile: {
            code: 'conservative',
            label: 'Prudente',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 35,
              maxCommoditiesPct: 5,
              minLiquidityPct: 5,
            },
          },
        },
      },
    });
    expect(prompt).toContain('Profilo Prudente; privilegiare strumenti semplici.');
    expect(prompt).not.toContain('peso massimo per singolo strumento 20%');
    expect(prompt).toContain('I cap specifici per strumento sono indicati nel campo cap');
  });
  it('renders the selected architecture and aggregate requirements', () => {
    const universe = Object.assign(
      [
        {
          i: 'IE00B4L5Y983',
          k: 'ETF_EQ',
          l: 'World equity',
          cat: 'EQ_ALL_WORLD_CORE',
          mw: 1,
          cap: 40,
        },
        {
          i: 'LU1230136894',
          k: 'ETF_MM',
          l: 'Money market',
          cat: 'CASH_MMF_CORE',
          mw: 1,
          cap: 40,
        },
      ],
      {
        architecture: 'global_core',
        architectureRequirements: [['EQ_ALL_WORLD_CORE']],
        aggregateBudgets: {
          tilts: 10,
        },
      }
    );
    const prompt = buildPrompt({
      universe,
    });
    expect(prompt).toContain('Selected equity architecture (MUST follow):');
    expect(prompt).toContain('architecture: global_core');
    expect(prompt).toContain('requiredCategorySets: [["EQ_ALL_WORLD_CORE"]]');
    expect(prompt).toContain('Core holdings sharing the same budgetGroup are implementation alternatives');
  });
  it('renders generic profile_consistent equity intensity guidance', () => {
    const prompt = buildPrompt({
      portfolioInput: {
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        plannedWithdrawals: [
          {
            amount: 5000,
            date: '2027-06',
            probability: 'probable',
          },
          {
            amount: 8000,
            date: '2028-12',
            probability: 'possible',
          },
        ],
        amount: 10000,
        baseCurrency: 'EUR',
        riskUsage: 'profile_consistent',
      },
      investorDefaults: {
        result: {
          portfolioPromptText: 'Profilo Aggressivo.',
          profile: {
            code: 'aggressive',
            label: 'Aggressivo',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 95,
              maxCommoditiesPct: 15,
              minLiquidityPct: 0,
              maxSingleAssetPct: 20,
            },
          },
        },
      },
    });
    expect(prompt).toContain('profile_consistent = upper coherent range');
    expect(prompt).toContain('do not use maxEquityPct as an automatic target');
    expect(prompt).toContain('materially closer to the upper limit than auto');
    expect(prompt).not.toMatch(/(?:65-70|75-85|80-90)%/);
    expect(prompt).toContain('subordinate to hard limits, feasibility, the baseline portfolio');
    expect(prompt).toContain('requestedKeep/requestedAdd/requestedExclude constraints');
    expect(prompt.match(/Equity intensity guidance:/g)).toHaveLength(1);
    expect(prompt).not.toContain('portfolioInput.risk');
    expect(prompt).not.toContain('investorDefaults.horizonYears');
    expect(prompt).toContain('"amount":5000,"date":"2027-06"');
    expect(prompt).toContain('"amount":8000,"date":"2028-12"');
  });
  it('does not render profile-specific allocation targets for any risk usage mode', () => {
    const buildRiskUsagePrompt = ({ riskUsage, riskProfileOverrides = {} }) =>
      buildPrompt({
        portfolioInput: {
          objective: 'moderate_growth',
          horizonBucket: '3_7y',
          amount: 10000,
          baseCurrency: 'EUR',
          riskUsage,
        },
        investorDefaults: {
          result: {
            portfolioPromptText: 'Profilo Aggressivo.',
            profile: {
              code: 'aggressive',
              label: 'Aggressivo',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 95,
                maxCommoditiesPct: 15,
                minLiquidityPct: 0,
                maxSingleAssetPct: 20,
              },
            },
            ...riskProfileOverrides,
          },
        },
      });

    expect(
      buildRiskUsagePrompt({
        riskUsage: 'auto',
      })
    ).not.toMatch(/(?:65-70|75-85|80-90)%/);
    expect(
      buildRiskUsagePrompt({
        riskUsage: 'more_defensive',
      })
    ).not.toMatch(/(?:65-70|75-85|80-90)%/);
    expect(
      buildRiskUsagePrompt({
        riskUsage: 'capital_protection',
      })
    ).not.toMatch(/(?:65-70|75-85|80-90)%/);
    expect(
      buildRiskUsagePrompt({
        riskUsage: 'profile_consistent',
        riskProfileOverrides: {
          constructionPolicy: {
            limits: {
              maxEquityPct: 80,
              maxCommoditiesPct: 15,
              minLiquidityPct: 0,
              maxSingleAssetPct: 20,
            },
          },
        },
      })
    ).not.toMatch(/(?:65-70|75-85|80-90)%/);
    expect(
      buildRiskUsagePrompt({
        riskUsage: 'profile_consistent',
        riskProfileOverrides: {
          profile: {
            code: 'balanced',
            label: 'Bilanciato',
          },
        },
      })
    ).not.toMatch(/(?:65-70|75-85|80-90)%/);
  });
  it('clarifies current portfolio baseline versus candidate universe for rebalance', () => {
    const prompt = buildPrompt();
    expect(prompt).toContain("Il portafoglio corrente e' una baseline diagnostica, non un vincolo rigido.");
    expect(prompt).toContain("La proposta finale deve usare solo strumenti presenti nell'universo candidato.");
    expect(prompt).toContain(
      'Mantieni una posizione corrente solo se compatibile con profilo, orizzonte e universo candidato.'
    );
    expect(prompt).toContain('Se una posizione corrente supera i limiti del profilo, deve essere ridotta o sostituita.');
    expect(prompt).toContain("Se il portafoglio corrente e' troppo concentrato, la proposta deve diversificare.");
    expect(prompt).toContain('Non inserire automaticamente strumenti monetari per il solo profilo di rischio');
  });
  it('does not include the old generic yield warning and clarifies unspecified yieldPreference', () => {
    const promptWithAuto = buildPrompt({
      portfolioInput: {
        yieldPreference: 'auto',
      },
    });
    const promptWithoutYieldPreference = buildPrompt({
      portfolioInput: {
        yieldPreference: undefined,
      },
    });
    expect(promptWithAuto).not.toContain('Yield preference not fully guaranteed without a verified universe');
    expect(promptWithoutYieldPreference).not.toContain('Yield preference not fully guaranteed without a verified universe');
    expect(promptWithAuto).toContain(
      'If portfolioInput.yieldPreference is missing, auto, dont_know, unknown or otherwise not specified'
    );
    expect(promptWithAuto).toContain(
      'do not generate warnings, operational notes, or attention phrases only for this reason'
    );
    expect(promptWithAuto).toContain('If portfolioInput does not contain yieldPreference, treat it as not specified.');
  });
  it('uses only the portfolio-specific horizon for rebalance guidance', () => {
    const prompt = buildPrompt();
    expect(prompt).toContain('portfolioInput descrive la richiesta specifica del rebalance.');
    expect(prompt).toContain('Usare portfolioInput.horizonBucket');
    expect(prompt).not.toContain("investorDefaults e' contesto di fallback.");
    expect(prompt).not.toContain('investorDefaults.horizonYears');
    expect(prompt).not.toContain('Durata esplicita:');
    expect(prompt).toContain('Objective disponibile nel portfolioInput: capital_protection.');
  });
  it('keeps adaptation requests subordinate to profile limits and feasibility', () => {
    const prompt = buildPrompt({
      rebalanceContext: {
        adjustmentRequest: {
          hasRequest: true,
          requestedKeep: ['IE00B4L5Y983'],
          requestedExclude: ['IE00B3F81R35'],
          requestedAdd: ['LU1230136894'],
        },
      },
    });
    expect(prompt).toContain('"requestedKeep":["IE00B4L5Y983"]');
    expect(prompt).toContain('"requestedExclude":["IE00B3F81R35"]');
    expect(prompt).toContain('"requestedAdd":["LU1230136894"]');
    expect(prompt).toContain('Respect user constraints only when compatible with portfolio quality, investor profile');
    expect(prompt).toContain(
      'For a direction-only adaptation with no ISIN constraints, preserve the current ISINs and change their weights first.'
    );
    expect(prompt).toContain('Briefly explain every structural change.');
  });
  it('states the current equity ceiling for an adaptation without a growth request', () => {
    const prompt = buildPrompt({
      rebalanceContext: {
        adaptationMaxEquityPct: 50,
        adjustmentRequest: {
          hasRequest: true,
          objectives: ['other'],
          preferenceTags: ['luxury'],
        },
      },
    });

    expect(prompt).toContain('asset_allocation.equities MUST NOT exceed 50%');
    expect(prompt).toContain('Finance any new thematic equity holding by reducing other equity holdings.');
  });
  it('keeps the portfolio proposal output schema unchanged', () => {
    const prompt = buildPrompt();
    expect(prompt).toContain('"summary_en": string,');
    expect(prompt).toContain('"strategy_en": string,');
    expect(prompt).toContain(
      '"asset_allocation": { "equities": number, "bonds": number, "commodities": number, "cash": number }'
    );
    expect(prompt).toContain('"holdings": [ { "isin": string, "name": string, "weight": number } ],');
    expect(prompt).toContain('"strengths": string[],');
    expect(prompt).toContain('"future_watchouts": string[],');
    expect(prompt).toContain('"warnings": string[],');
    expect(prompt).toContain('"error": null | { "code": string, "message": string }');
    expect(prompt).toContain('Each holdings[] item MUST contain ONLY: { "isin", "name", "weight" }');
  });
  it('includes the shared same-category rank preference exactly once', () => {
    const prompt = buildPrompt();
    const rule = 'Tra strumenti della stessa categoria, preferisci il rank più basso';
    expect(prompt.split(rule)).toHaveLength(2);
    expect(prompt).toContain('una holding da mantenere');
  });
  it('prefers explicitly shorter maturities only for a sub-12-month horizon', () => {
    const rule =
      'per protezione del capitale, parcheggio liquidità o prelievi certi/probabili preferisci la più breve prima di rank e fee';
    expect(buildPrompt()).toContain(rule);
    expect(
      buildPrompt({
        portfolioInput: {
          horizonBucket: '1_3y',
        },
      })
    ).not.toContain(rule);
  });
});
