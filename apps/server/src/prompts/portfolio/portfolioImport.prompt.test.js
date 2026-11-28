const { portfolioImportPrompt } = require('./portfolioImport.prompt');

describe('portfolioImportPrompt', () => {
  function buildPrompt(overrides = {}) {
    return portfolioImportPrompt({
      portfolioInput: {
        baseCurrency: 'CHF',
        amount: 50000,
        yieldPreference: 'auto',
        ...(overrides.portfolioInput || {}),
      },
      existingPortfolio: {
        baseCurrency: 'CHF',
        totalAmount: 50000,
        holdings: [
          {
            isin: 'IE00B4L5Y983',
            name: 'Imported equity ETF',
            amount: 32000,
            weight: 64,
          },
        ],
      },
      diagnostics: {
        summary: 'Il portafoglio importato supera il limite azionario.',
        metrics: {
          assetAllocation: {
            equities: 64,
            bonds: 26,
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
      requestedChanges: overrides.requestedChanges,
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
      'Componente monetaria strategica: 0%; non inserirla in assenza di una richiesta o esigenza esplicita.'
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
    expect(prompt).toContain('"cap":40');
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
          l: 'Developed equity',
          cat: 'EQ_DEV_WORLD_CORE',
          mw: 1,
          cap: 30,
        },
        {
          i: 'IE00BKM4GZ66',
          k: 'ETF_EQ',
          l: 'Emerging equity',
          cat: 'EQ_EM_CORE',
          mw: 1,
          cap: 25,
        },
      ],
      {
        architecture: 'modular_core',
        architectureRequirements: [['EQ_DEV_WORLD_CORE'], ['EQ_EM_CORE']],
        aggregateBudgets: {
          tilts: 10,
        },
      }
    );
    const prompt = buildPrompt({
      universe,
    });
    expect(prompt).toContain('Selected equity architecture (MUST follow):');
    expect(prompt).toContain('architecture: modular_core');
    expect(prompt).toContain('requiredCategorySets: [["EQ_DEV_WORLD_CORE"],["EQ_EM_CORE"]]');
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
  it('does not add legacy guidance when portfolioInput is missing', () => {
    const prompt = buildPrompt({
      portfolioInput: null,
    });
    expect(prompt).not.toContain('portfolioInput.risk');
    expect(prompt).not.toContain('investorDefaults.horizonYears');
    expect(prompt).not.toMatch(/(?:65-70|75-85|80-90)%/);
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
  it('clarifies imported baseline versus candidate universe for the improved proposal', () => {
    const prompt = buildPrompt();
    expect(prompt).toContain("Il portafoglio importato e' una baseline diagnostica");
    expect(prompt).toContain('Le holdings importate possono contenere ISIN fuori universo investibile.');
    expect(prompt).toContain('Le holdings importate fuori universo possono essere analizzate');
    expect(prompt).toContain("La proposta finale deve usare solo strumenti presenti nell'universo candidato.");
    expect(prompt).toContain("Mantieni una holding importata solo se il suo ISIN e' presente");
    expect(prompt).toContain("Non dire che una posizione fuori universo e' stata mantenuta");
    expect(prompt).toContain('Se il portafoglio importato supera i limiti hard del profilo');
    expect(prompt).toContain('Non inserire automaticamente strumenti monetari per il solo profilo di rischio');
  });
  it('does not include the old generic yield warning when yieldPreference is unspecified', () => {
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
  it('keeps the improved-proposal explanation concise and tied to the imported portfolio', () => {
    const prompt = buildPrompt();
    expect(prompt).toContain('Mantieni per impostazione predefinita una posizione importata compatibile.');
    expect(prompt).toContain('un vincolo hard di costruzione, una sovrapposizione rilevante o una richiesta esplicita');
    expect(prompt).toContain("Non sostituire una posizione importata compatibile soltanto perche'");
    expect(prompt).toContain('strategy_en is the client-facing explanation shown above the portfolio');
    expect(prompt).toContain('one paragraph of at most 3 short sentences in plain Italian');
    expect(prompt).toContain('the main difference between the imported and proposed portfolios using actual allocation');
    expect(prompt).toContain("why that change fits the client's calculated profile, objective or stated constraints");
    expect(prompt).toContain('what was preserved');
    expect(prompt).toContain('only when the same ISIN is present in the final proposal');
    expect(prompt).toContain('identify the most important removal or replacement and its concrete reason');
    expect(prompt).toContain('Do not repeat the full diagnosis');
    expect(prompt).toContain('promise better returns');
    expect(prompt).not.toContain('strategy_en" as the single client-facing block');
    expect(prompt).not.toContain('80–150 words');
  });
  it('lists dynamic retention facts without hardcoded instrument names', () => {
    const prompt = buildPrompt({
      existingPortfolio: {
        baseCurrency: 'CHF',
        totalAmount: 50000,
        holdings: [
          { isin: 'IE00B4L5Y983', name: 'Imported equity ETF' },
          { isin: 'IE00B3YLTY66', name: 'Imported outside candidate ETF' },
        ],
      },
      requestedChanges: {
        excludeIsins: ['IE00B3YLTY66'],
      },
    });

    expect(prompt).toContain(
      'imported holdings present in the final candidate universe: [{"isin":"IE00B4L5Y983","name":"Imported equity ETF"}]'
    );
    expect(prompt).toContain(
      'imported holdings absent from the final candidate universe: [{"isin":"IE00B3YLTY66","name":"Imported outside candidate ETF"}]'
    );
    expect(prompt).toContain('explicit changes requested by the user: {"excludeIsins":["IE00B3YLTY66"]}');
    expect(prompt).toContain(
      'imported holdings that MUST remain in the final proposal when this list is non-empty: [{"isin":"IE00B4L5Y983","name":"Imported equity ETF"}]'
    );
    expect(prompt).toContain('Every ISIN in the MUST-remain list must appear in holdings[]');
    expect(prompt).toContain('never describe it as invalid, unresolved or outside the candidate universe');
    expect(prompt).toContain('If one was omitted without one of those supplied reasons, restore the same ISIN');
    expect(prompt).toContain('A different quote currency does not make a present holding technically ineligible');
    expect(prompt).toContain('broader, simpler or more diversified is not, by itself, a sufficient reason');
    expect(prompt).toContain('Never claim that a present imported holding fails technical eligibility');
  });
  it('supplies the exact reason when strategic cash may be omitted', () => {
    const prompt = buildPrompt({
      existingPortfolio: {
        baseCurrency: 'CHF',
        totalAmount: 50000,
        holdings: [{ isin: 'LU1230136894', name: 'Imported cash ETF' }],
      },
      investorDefaults: {
        riskProfile: {
          profile: { code: 'balanced', label: 'Balanced' },
          constructionPolicy: { limits: { maxEquityPct: 60 } },
          liquidityPolicy: { strategicCashAllowed: false },
        },
      },
    });

    expect(prompt).toContain(
      'present imported holdings with a supplied reason that permits omission: [{"isin":"LU1230136894","name":"Imported cash ETF","reason":"the request-level liquidity policy does not allow strategic cash"}]'
    );
    expect(prompt).toContain('use its supplied reason rather than inventing a different one');
  });
  it('applies the requested content locale to the concise import explanation', () => {
    const prompt = buildPrompt({ contentLocale: 'en' });
    expect(prompt).toContain('one paragraph of at most 3 short sentences in plain English');
    expect(prompt).toContain('The user\'s preferred content language is "en" (English).');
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
    expect(
      buildPrompt({
        portfolioInput: {
          horizonBucket: 'lt_12m',
        },
      })
    ).toContain(rule);
    expect(
      buildPrompt({
        portfolioInput: {
          horizonBucket: '1_3y',
        },
      })
    ).not.toContain(rule);
  });
});
