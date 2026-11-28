jest.mock('axios', () => ({
  get: jest.fn(),
}));

const { toInvestorDefaultsForLLM } = require('../../routes/v1/portfolio/portfolioRoute.helpers');

const { buildCandidateUniverseForPromptV1 } = require('../../services/candidateUniverse.service');

const {
  PORTFOLIO_CREATE_PROMPT_TEMPLATE_V3,
  buildCandidateUniversePromptBlock,
  renderPromptTemplate,
} = require('./portfolioCreatePromptV3');

const { portfolioGeneratePrompt } = require('./portfolioGenerate.prompt');

describe('portfolioGeneratePrompt risk profile context', () => {
  it('explains a requested whole-share exclusion without calling the product unavailable', () => {
    const block = buildCandidateUniversePromptBlock({
      candidates: [],
      explicitPreferenceExclusions: [
        {
          isin: 'IE00B53SZB19',
          label: 'Nasdaq 100',
          reason: 'whole_share_minimum_exceeds_candidate_cap',
          minimumWeightPct: 35,
          capPct: 10,
        },
      ],
    });

    expect(block).toContain('una quota intera richiederebbe almeno 35% del capitale');
    expect(block).toContain('oltre il peso massimo consentito del 10%');
    expect(block).toContain("non dire che lo strumento non esiste o non e' disponibile");
  });

  function buildInvestorDefaults() {
    return toInvestorDefaultsForLLM({
      email: 'user@example.com',
      answers: {
        instrumentExperience: {
          answerIds: ['single_stocks'],
        },
      },
      scores: {
        finalScore: 40,
      },
      result: {
        description_en: 'Profilo Prudente sintetico.',
        profileSummary: 'Profilo Prudente: sintesi dashboard.',
        portfolioPromptText: 'Massimo profilo da rispettare: Prudente.',
        error: null,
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
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  function buildCandidateUniverse() {
    return {
      candidates: [
        {
          i: 'IE00B4L5Y983',
          k: 'ETF_MM',
          l: 'CHF Money Market ETF',
          ac: 'cash',
          cat: 'CASH_MMF_CORE',
          role: 'core',
          rank: 1,
          risk: 'low',
          x: 1,
          y: 'accumulating',
          qc: 'CHF',
          h: false,
          p: 100,
          mw: 1,
          cap: 40,
        },
      ],
      selectionSummary: `SELEZIONE UNIVERSO

L'universo candidato e' stato filtrato lato server prima del prompt.`,
      stats: {
        finalCandidateCount: 1,
      },
      aggregateBudgets: {
        singleStocks: 0,
        satellites: 0,
        tilts: 5,
        highRiskBonds: 0,
      },
    };
  }

  it('renders the selected equity architecture from canonical universe metadata', () => {
    const universe = buildCandidateUniverse();
    universe.candidates[0] = {
      ...universe.candidates[0],
      i: 'IE00B4L5Y983',
      k: 'ETF_EQ',
      l: 'World equity ETF',
      ac: 'equity',
      cat: 'EQ_ALL_WORLD_CORE',
    };
    universe.architecture = 'global_core';
    universe.architectureRequirements = [['EQ_ALL_WORLD_CORE']];
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
      },
      investorDefaults: buildInvestorDefaults(),
      universe,
      macro: '',
      contentLocale: 'it',
    });
    expect(prompt).toContain('Selected equity architecture (MUST follow):');
    expect(prompt).toContain('architecture: global_core');
    expect(prompt).toContain('requiredCategorySets: [["EQ_ALL_WORLD_CORE"]]');
    expect(prompt).toContain('Core holdings sharing the same budgetGroup are implementation alternatives');
  });
  it('requires an explicit narrative outcome when a macro context is present', () => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
      },
      investorDefaults: buildInvestorDefaults(),
      universe: buildCandidateUniverse(),
      macro: 'Contesto controllato senza priorità rispetto al profilo.',
      contentLocale: 'it',
    });
    expect(prompt).toContain("Puo' fungere da criterio secondario tra soluzioni gia' idonee");
    expect(prompt).toContain('Non usarlo per market timing');
    expect(prompt).toContain("Se non esiste una conseguenza coerente e disponibile nell'universo");
  });

  function computeIsinCheckDigit(body) {
    const expanded = body
      .split('')
      .map((ch) => {
        if (/[A-Z]/.test(ch)) return String(ch.charCodeAt(0) - 55);
        return ch;
      })
      .join('');
    let sum = 0;
    let shouldDouble = true;

    for (let i = expanded.length - 1; i >= 0; i -= 1) {
      let digit = Number(expanded[i]);

      if (shouldDouble) {
        digit *= 2;
        if (digit > 9) digit = Math.floor(digit / 10) + (digit % 10);
      }

      sum += digit;
      shouldDouble = !shouldDouble;
    }

    return String((10 - (sum % 10)) % 10);
  }

  function makeTestIsin(index) {
    const body = `IE${String(index).padStart(9, '0')}`;
    return `${body}${computeIsinCheckDigit(body)}`;
  }

  function sourceAsset(row, index) {
    let x = 3;
    if (row.x) x = row.x;
    else if (row.risk === 'low') x = 1;
    else if (row.risk === 'high') x = 4;
    return {
      _id: row.isin,
      isin: row.isin,
      k: row.k,
      l: row.label || `${row.cat} ${index + 1}`,
      x,
      yield: row.yield || 'accumulating',
      quoteCurrency: 'CHF',
      hedged: false,
    };
  }

  function sourceMembership(row, index) {
    return {
      isin: row.isin,
      categoryId: row.cat,
      rank: index + 1,
      riskLabel: row.risk || 'medium',
      enabled: true,
    };
  }

  function sourceCategory(row) {
    return {
      id: row.cat,
      name: row.label || row.cat,
      assetClass: row.ac,
      role: row.role || 'core',
      description_en: row.description || `${row.cat} category`,
    };
  }

  function buildRuntimeCandidateUniverse({ rows, portfolioInput, riskProfile }) {
    return buildCandidateUniverseForPromptV1({
      universeAssets: rows.map(sourceAsset),
      universeMemberships: rows.map(sourceMembership),
      taxonomy: {
        categories: rows.map(sourceCategory),
      },
      portfolioInput,
      riskProfileResult: riskProfile,
      pricesByIsin: new Map(
        rows.map((row, index) => [
          row.isin,
          {
            p: 100 + index,
            mw: row.mw || 1,
          },
        ])
      ),
      amount: portfolioInput.amount || 50000,
    });
  }

  function renderRuntimePrompt({ portfolioInput, riskProfile, rows, contentLocale = 'it' }) {
    return portfolioGeneratePrompt({
      portfolioInput,
      investorDefaults: {
        riskProfile,
      },
      universe: buildRuntimeCandidateUniverse({
        rows,
        portfolioInput,
        riskProfile,
      }),
      macro: '',
      contentLocale,
    });
  }

  function extractPromptCandidateRows(prompt) {
    const startMarker = '\nstrumenti:\n';
    const start = prompt.lastIndexOf(startMarker);
    const end = prompt.indexOf('\n\nCONTESTO MACRO', start);
    if (start < 0 || end < 0) throw new Error('Candidate universe block not found in rendered prompt.');
    return JSON.parse(prompt.slice(start + startMarker.length, end));
  }

  function extractSection(prompt, title, nextTitle) {
    const start = prompt.indexOf(title);
    const end = prompt.indexOf(nextTitle, start + title.length);
    if (start < 0 || end < 0) throw new Error(`Prompt section not found: ${title}`);
    return prompt.slice(start, end);
  }

  function makeRiskProfileResult(overrides = {}) {
    return {
      profileSummary: 'Profilo Prudente.',
      portfolioPromptText: 'Massimo profilo da rispettare: Prudente.',
      ...overrides,
      profile: {
        code: overrides.profile?.code ?? 'conservative',
        label: overrides.profile?.label ?? 'Prudente',
      },
      constructionPolicy: {
        ...(overrides.constructionPolicy || {}),
        limits: {
          maxEquityPct: 35,
          maxCommoditiesPct: 5,
          minLiquidityPct: 5,
          maxSingleAssetPct: 15,
          ...(overrides.constructionPolicy?.limits || {}),
        },
      },
    };
  }

  function buildPrompt(contentLocale = 'it') {
    return portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'capital_preservation',
        horizonBucket: 'lt_12m',
        incomeNeed: 'nice_to_have',
        amount: 50000,
        periodicFrequency: 'none',
        baseCurrency: 'CHF',
        currencyHedge: 'dont_know',
        geos: ['global'],
        instruments: 'etf_only',
        yieldPreference: 'distribution',
        risk: 'dont_know',
        allocation: {
          equities: 60,
          bonds: 20,
          commodities: 10,
          cash: 10,
        },
      },
      investorDefaults: buildInvestorDefaults(),
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale,
    });
  }

  it('renders the create prompt V3 with Italian static headings, semantic blocks and only risk_profiles.result', () => {
    const investorDefaults = toInvestorDefaultsForLLM({
      email: 'user@example.com',
      answers: {
        instrumentExperience: {
          answerIds: ['single_stocks'],
        },
      },
      scores: {
        finalScore: 40,
      },
      result: {
        description_en: 'Profilo Prudente sintetico.',
        profileSummary: 'Profilo Prudente: sintesi dashboard.',
        portfolioPromptText: 'Massimo profilo da rispettare: Prudente.',
        error: null,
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
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    expect(investorDefaults).toEqual({
      riskProfile: {
        description_en: 'Profilo Prudente sintetico.',
        profileSummary: 'Profilo Prudente: sintesi dashboard.',
        portfolioPromptText: 'Massimo profilo da rispettare: Prudente.',
        error: null,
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
    });
    const prompt = buildPrompt('it');
    expect(prompt).toContain('AIHAT_PORTFOLIO_CREATE_PROMPT_V3');
    expect(prompt).toContain('RUOLO');
    expect(prompt).toContain('OBIETTIVO');
    expect(prompt).toContain('REGOLE NON NEGOZIABILI');
    expect(prompt).toContain('ORDINE DECISIONALE');
    expect(prompt).toContain('POLITICA DI COSTRUZIONE');
    expect(prompt).toContain("Per l'azionario scegli una sola architettura");
    expect(prompt).toContain('Non combinare core globale all-world/ACWI con developed world');
    expect(prompt).toContain('LINGUA OUTPUT');
    expect(prompt).toContain('CONTESTO DINAMICO');
    expect(prompt).toContain('PROFILO RISCHIO CLIENTE');
    expect(prompt).toContain('RICHIESTA PORTAFOGLIO');
    expect(prompt).toContain('UNIVERSO CANDIDATO');
    expect(prompt).toContain('SELEZIONE UNIVERSO');
    expect(prompt).toContain('strumenti:');
    expect(prompt).toContain('"cat":"CASH_MMF_CORE"');
    expect(prompt).not.toContain('strumenti:\n[]');
    expect(prompt).not.toContain('candidateUniverse:');
    expect(prompt).toContain('CONTESTO MACRO');
    expect(prompt).toContain('SCHEMA OUTPUT');
    expect(prompt).toContain('Profilo calcolato: Prudente.');
    expect(prompt).toContain('Sintesi operativa:');
    expect(prompt).toContain('Massimo profilo da rispettare: Prudente.');
    expect(prompt).toContain('- Azionario massimo: 35%.');
    expect(prompt).toContain('- Materie prime massimo: 5%.');
    expect(prompt).toContain(
      "- Componente monetaria strategica: ammessa per l'esigenza dichiarata (manual_allocation); minimo 10%."
    );
    expect(prompt).toContain("- L'esperienza sugli strumenti e' solo contesto di conoscenza");
    expect(prompt).toContain('Protezione capitale');
    expect(prompt).toContain('Meno di 12 mesi');
    expect(prompt).toContain('azionario normalmente nullo o molto basso');
    expect(prompt).toContain('Entrate periodiche gradite se possibile');
    expect(prompt).toContain('senza aumentare rischio');
    expect(prompt).toContain('Copertura cambio: Non so, decidi tu');
    expect(prompt).toContain('Solo ETF/ETC diversificati, anche azionari');
    expect(prompt).toContain('Distribuzione preferita');
    expect(prompt).toContain('Preferenza manuale forte');
    expect(prompt).toContain('Azionario: 60%.');
    expect(prompt).toContain('Implicazione: seguirla solo se compatibile con profilo, orizzonte e fattibilita.');
    expect(prompt).toContain(
      "Se l'allocation manuale viene adattata per rispettare i limiti hard di costruzione, summary_en e strategy_en devono dirlo in modo esplicito ma sintetico."
    );
    expect(prompt).toContain(
      "Se una preferenza importante viene adattata, ignorata o non e' verificabile, includi anche una frase finale esplicita nel paragrafo strategy_en"
    );
    expect(prompt).toContain('Range operativo: 1-10.');
    expect(prompt).toContain(
      "ampliare il portafoglio solo quando ogni posizione aggiunge una funzione o un'esposizione realmente complementare"
    );
    expect(prompt).toContain('senza moltiplicare strumenti equivalenti o sovrapposti');
    expect(prompt).not.toContain('range desiderabile ampio');
    expect(prompt).toContain('"cap":40');
    expect(prompt).toContain('"singleStocks":0');
    expect(prompt).not.toContain('Limite operativo: ogni holding deve pesare al massimo 15%.');
    expect(prompt).toContain(
      'In questo contesto "ETF/ETC diversificati" indica strumenti quotati/fondi e non singole azioni o obbligazioni; gli ETC restano ammessi solo entro i relativi cap e budget aggregati.'
    );
    expect(prompt).toContain('Un ETC con cat=ALT_CRYPTO_ETP_SAT e un satellite crypto');
    expect(prompt).toContain('Non descrivere mai un ETC crypto come oro');
    expect(prompt).toContain('usa solo strumenti con k che inizia per ETF_ oppure k = ETC');
    expect(prompt).toContain('Considera uno strumento coperto verso la valuta base solo se h=true e ht coincide');
    expect(prompt).toContain("Se h=true ma ht e' diverso dalla valuta base");
    expect(prompt).toContain('Nessun contesto macro fornito.');
    expect(prompt).toContain('Non inventare una view macro.');
    expect(prompt).toContain('Se contiene tilt geografici, fattoriali, tematici, commodities o di duration/credito');
    expect(prompt).toContain('descrivili e indica la loro causa reale');
    expect(prompt).not.toContain("Se non applichi un tilt macro visibile, dichiara che l'approccio e' macro-neutrale.");
    expect(prompt).toContain("La lingua richiesta per i testi client-facing e': italiano.");
    expect(prompt).toContain('"summary_en": string');
    expect(prompt).toContain('"strategy_en": string');
    expect(prompt).toContain('"holdings": [ { "isin": string, "name": string, "weight": number } ]');
    expect(prompt).toContain(
      '"asset_allocation": { "equities": number, "bonds": number, "commodities": number, "cash": number }'
    );
    expect(prompt).toContain('"error": { "code": "NO_VALID_ISINS"');
    expect(prompt).not.toContain('{{CLIENT_RISK_PROFILE_BLOCK}}');
    expect(prompt).not.toContain('{{PORTFOLIO_REQUEST_BLOCK}}');
    expect(prompt).not.toContain('{{CANDIDATE_UNIVERSE_BLOCK}}');
    expect(prompt).not.toContain('{{MACRO_CONTEXT_BLOCK}}');
    expect(prompt).not.toContain('{{OUTPUT_LANGUAGE_BLOCK}}');
    expect(prompt).not.toContain('{{OUTPUT_SCHEMA_BLOCK}}');
    expect(prompt).not.toContain('ROLE');
    expect(prompt).not.toContain('GOAL');
    expect(prompt).not.toContain('HARD RULES');
    expect(prompt).not.toContain('DECISION ORDER');
    expect(prompt).not.toContain('CONSTRUCTION POLICY');
    expect(prompt).not.toContain('DYNAMIC CONTEXT');
    expect(prompt).not.toContain('CLIENT RISK PROFILE');
    expect(prompt).not.toContain('PORTFOLIO REQUEST');
    expect(prompt).not.toContain('CANDIDATE UNIVERSE');
    expect(prompt).not.toContain('MACRO CONTEXT');
    expect(prompt).not.toContain('Codice: conservative.');
    expect(prompt).not.toContain('Livello: 2.');
    expect(prompt).not.toContain('Score: 40.');
    expect(prompt).not.toContain('portfolioInput:');
    expect(prompt).not.toContain('{"objective":');
    expect(prompt).not.toContain('portfolioInput is the primary source of truth');
    expect(prompt).not.toContain('keep the allocation and add a warning about the mismatch');
    expect(prompt).not.toContain('investorDefaults.riskProfile.risk_score / profileCode');
    expect(prompt).not.toContain('risk/horizon context (if known)');
    expect(prompt).not.toContain('"answers"');
    expect(prompt).not.toContain('"scores"');
    expect(prompt).not.toContain('capsApplied');
    expect(prompt).not.toContain('createdAt');
    expect(prompt).not.toContain('updatedAt');
  });
  it('keeps the output language dynamic while preserving schema key names and the exact fallback', () => {
    const englishPrompt = buildPrompt('en');
    expect(englishPrompt).toContain('LINGUA OUTPUT');
    expect(englishPrompt).toContain('The requested client-facing language is: English.');
    expect(englishPrompt).toContain('summary_en and strategy_en keep their names, but their values must be in English.');
    expect(englishPrompt).toContain('strengths, future_watchouts and warnings must be in English.');
    expect(englishPrompt).toContain('Do not translate the NO_VALID_ISINS fallback if it must be returned exactly.');
    expect(englishPrompt).toContain('"summary_en": string');
    expect(englishPrompt).toContain('"strategy_en": string');
    expect(englishPrompt).toContain('"strengths": string[]');
    expect(englishPrompt).toContain('"future_watchouts": string[]');
    expect(englishPrompt).toContain('"warnings": string[]');
    expect(englishPrompt).toContain(
      '"message": "Cannot construct a portfolio with checksum-valid ISINs under the given constraints using only the provided universe."'
    );
    expect(englishPrompt).not.toContain('La lingua richiesta per i testi client-facing');
  });
  it('keeps the amount-based range independent from legacy maxSingleAssetPct 20', () => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'moderate_growth',
        amount: 50000,
        baseCurrency: 'CHF',
        instruments: 'etf_plus_bonds',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult({
          constructionPolicy: {
            limits: {
              maxSingleAssetPct: 20,
            },
          },
        }),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });
    expect(prompt).toContain('Range operativo: 1-10.');
    expect(prompt).toContain('senza moltiplicare strumenti equivalenti o sovrapposti');
    expect(prompt).toContain('"cap":40');
    expect(prompt).not.toContain('Limite operativo: ogni holding deve pesare al massimo 20%.');
  });
  it('removes legacy single-asset and profile-liquidity limits from the risk narrative', () => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'capital_preservation',
        amount: 50000,
        baseCurrency: 'CHF',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult({
          portfolioPromptText:
            'Rispettare i limiti indicati: massimo azionario 35%, materie prime 5%, liquidita minima 5%, esposizione massima a singolo asset 20%.',
        }),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });
    expect(prompt).toContain('massimo azionario 35%, materie prime 5%.');
    expect(prompt).not.toContain('liquidita minima 5%');
    expect(prompt).not.toContain('esposizione massima a singolo asset 20%');
    expect(prompt).toContain('I cap specifici per strumento sono indicati nel campo cap');
  });
  test.each(['auto', 'dont_know', undefined])(
    'forbids yield-preference warnings when yieldPreference is %s',
    (yieldPreference) => {
      const prompt = portfolioGeneratePrompt({
        portfolioInput: {
          objective: 'moderate_growth',
          amount: 50000,
          baseCurrency: 'CHF',
          ...(yieldPreference !== undefined
            ? {
                yieldPreference,
              }
            : {}),
        },
        investorDefaults: {
          riskProfile: makeRiskProfileResult(),
        },
        universe: buildCandidateUniverse(),
        macro: '',
        contentLocale: 'it',
      });
      const yieldSection = prompt.slice(
        prompt.indexOf('Preferenza distribuzione:'),
        prompt.indexOf('Allocation manuale:', prompt.indexOf('Preferenza distribuzione:'))
      );
      expect(yieldSection).toContain('Non specificata');
      expect(yieldSection).toContain(
        'non generare warning, note operative o frasi di attenzione per il solo fatto che la preferenza non sia specificata'
      );
      expect(yieldSection).toContain('non trattarla come vincolo, problema o limite');
      expect(prompt).toContain(
        "Non aggiungere warning quando la preferenza distribuzione/accumulazione e' auto, dont_know o non specificata."
      );
    }
  );
  it('renders distinct riskUsage guidance for auto and profile_consistent', () => {
    const buildRiskUsageSection = (riskUsage) => {
      const prompt = portfolioGeneratePrompt({
        portfolioInput: {
          objective: 'moderate_growth',
          horizonBucket: '3_7y',
          amount: 10000,
          baseCurrency: 'EUR',
          riskUsage,
        },
        investorDefaults: {
          riskProfile: makeRiskProfileResult({
            constructionPolicy: {
              limits: {
                maxEquityPct: 95,
                maxCommoditiesPct: 15,
              },
            },
          }),
        },
        universe: buildCandidateUniverse(),
        macro: '',
        contentLocale: 'it',
      });
      return extractSection(prompt, 'Uso del rischio:', 'Entrate periodiche:');
    };

    const autoSection = buildRiskUsageSection('dont_know');
    const profileConsistentSection = buildRiskUsageSection('profile_consistent');
    expect(autoSection).not.toEqual(profileConsistentSection);
    expect(autoSection).toContain('parte centrale del range coerente');
    expect(autoSection).toContain('non usare automaticamente tutta la capacita di rischio disponibile');
    expect(profileConsistentSection).toContain('parte alta del range coerente');
    expect(profileConsistentSection).toContain('senza trattare il massimo azionario come target obbligatorio');
    expect(profileConsistentSection).toContain('non usare maxEquityPct come target automatico');
    expect(profileConsistentSection).toContain('sensibilmente piu vicino al limite superiore rispetto ad auto');
  });
  it('renders the explicit all-equity contract only when it is requested', () => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'long_term_growth',
        horizonBucket: 'gt_7y',
        amount: 100000,
        baseCurrency: 'EUR',
        riskUsage: 'all_equity',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult({
          profile: {
            code: 'aggressive',
            label: 'aggressive',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 100,
              maxCommoditiesPct: 15,
            },
          },
        }),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });
    expect(prompt).toContain('Solo azionario');
    expect(prompt).toContain('100% azionario e 0% obbligazioni, materie prime e componente monetaria');
    expect(prompt).toContain('non usare leva');
  });
  it('renders generic profile_consistent equity intensity guidance', () => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        amount: 10000,
        baseCurrency: 'EUR',
        riskUsage: 'profile_consistent',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult({
          profile: {
            code: 'aggressive',
            label: 'Aggressivo',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 95,
              maxCommoditiesPct: 15,
            },
          },
        }),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });
    const riskUsageSection = extractSection(prompt, 'Uso del rischio:', 'Entrate periodiche:');
    expect(riskUsageSection).toContain('fascia alta coerente');
    expect(riskUsageSection).toContain('non usare maxEquityPct come target automatico');
    expect(riskUsageSection).toContain('sensibilmente piu vicino al limite superiore rispetto ad auto');
    expect(riskUsageSection).not.toMatch(/(?:65-70|75-85|80-90)%/);
  });
  it('keeps every riskUsage mode independent from profile-specific allocation targets', () => {
    const buildRiskUsageSection = (riskUsage, riskProfileOverrides = {}) => {
      const prompt = portfolioGeneratePrompt({
        portfolioInput: {
          objective: 'moderate_growth',
          horizonBucket: '3_7y',
          amount: 10000,
          baseCurrency: 'EUR',
          riskUsage,
        },
        investorDefaults: {
          riskProfile: makeRiskProfileResult({
            profile: {
              code: 'aggressive',
              label: 'Aggressivo',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 95,
                maxCommoditiesPct: 15,
              },
            },
            ...riskProfileOverrides,
          }),
        },
        universe: buildCandidateUniverse(),
        macro: '',
        contentLocale: 'it',
      });
      return extractSection(prompt, 'Uso del rischio:', 'Entrate periodiche:');
    };

    const autoSection = buildRiskUsageSection('auto');
    const moreDefensiveSection = buildRiskUsageSection('more_defensive');
    const capitalProtectionSection = buildRiskUsageSection('capital_protection');
    const lowerCapProfileConsistentSection = buildRiskUsageSection('profile_consistent', {
      constructionPolicy: {
        limits: {
          maxEquityPct: 80,
          maxCommoditiesPct: 15,
        },
      },
    });
    const balancedProfileConsistentSection = buildRiskUsageSection('profile_consistent', {
      profile: {
        code: 'balanced',
        label: 'Bilanciato',
      },
    });
    expect(autoSection).toContain('auto = fascia centrale coerente');
    expect(moreDefensiveSection).toContain('more_defensive = fascia bassa coerente');
    expect(capitalProtectionSection).toContain('capital_protection = molto bassa o zero');
    expect(lowerCapProfileConsistentSection).toContain('profile_consistent = fascia alta coerente');
    expect(balancedProfileConsistentSection).toContain('profile_consistent = fascia alta coerente');
    [
      autoSection,
      moreDefensiveSection,
      capitalProtectionSection,
      lowerCapProfileConsistentSection,
      balancedProfileConsistentSection,
    ].forEach((section) => expect(section).not.toMatch(/(?:65-70|75-85|80-90)%/));
  });
  it('renders clearer scale guidance for defensive riskUsage choices', () => {
    const buildPromptForRiskUsage = (riskUsage) =>
      portfolioGeneratePrompt({
        portfolioInput: {
          objective: 'moderate_growth',
          horizonBucket: '3_7y',
          amount: 10000,
          baseCurrency: 'EUR',
          riskUsage,
        },
        investorDefaults: {
          riskProfile: makeRiskProfileResult({
            constructionPolicy: {
              limits: {
                maxEquityPct: 95,
                maxCommoditiesPct: 15,
              },
            },
          }),
        },
        universe: buildCandidateUniverse(),
        macro: '',
        contentLocale: 'it',
      });

    const moreDefensivePrompt = buildPromptForRiskUsage('more_defensive');
    const capitalProtectionPrompt = buildPromptForRiskUsage('capital_protection');
    expect(moreDefensivePrompt).toContain('chiaramente piu prudente');
    expect(moreDefensivePrompt).toContain("ridurre in modo visibile l'azionario");
    expect(capitalProtectionPrompt).toContain('protezione del capitale');
    expect(capitalProtectionPrompt).toContain('equity normalmente molto bassa o nulla');
    expect(capitalProtectionPrompt).toContain('governativi investment grade con durata breve');
    expect(capitalProtectionPrompt).toContain('Non presentare mai la protezione del capitale come una garanzia');
    expect(moreDefensivePrompt).toContain("Il profilo descrive l'investitore.");
    expect(capitalProtectionPrompt).toContain('I limiti hard della construction policy sono tetti di costruzione');
  });

  it('separates an aggressive investor profile from a strong loss guardrail in the narrative contract', () => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'growth',
        horizonBucket: 'gt_7y',
        amount: 50000,
        baseCurrency: 'CHF',
        riskUsage: 'profile_consistent',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult({
          profile: { code: 'aggressive', label: 'Aggressivo', level: 5, score: 89 },
          constructionPolicy: {
            guardrail: { code: 'strong', lossTolerance: 'loss_5' },
            limits: { maxEquityPct: 25, maxCommoditiesPct: 15 },
          },
        }),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });

    expect(prompt).toContain('Profilo calcolato: Aggressivo.');
    expect(prompt).toContain('un limite di costruzione aggiuntivo imposto dal guardrail strong');
    expect(prompt).toContain('non attribuirlo al profilo Aggressivo');
    expect(prompt).toContain('non garantisce ne dimostra una perdita massima del portafoglio');
    expect(prompt).not.toContain("Questo profilo e' il rischio massimo consentito.");
  });
  it('keeps distribution warning guidance when distribution is explicitly preferred', () => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'income',
        amount: 50000,
        baseCurrency: 'CHF',
        yieldPreference: 'distributing',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult(),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });
    const yieldSection = prompt.slice(
      prompt.indexOf('Preferenza distribuzione:'),
      prompt.indexOf('Allocation manuale:', prompt.indexOf('Preferenza distribuzione:'))
    );
    expect(yieldSection).toContain('Distribuzione preferita');
    expect(yieldSection).toContain("la distribuzione e' stata indicata come preferita");
    expect(yieldSection).toContain('non tutti gli strumenti disponibili permettono di soddisfarla integralmente');
  });
  it('keeps accumulation warning guidance when accumulation is explicitly preferred', () => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'growth',
        amount: 50000,
        baseCurrency: 'CHF',
        yieldPreference: 'accumulating',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult(),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });
    const yieldSection = prompt.slice(
      prompt.indexOf('Preferenza distribuzione:'),
      prompt.indexOf('Allocation manuale:', prompt.indexOf('Preferenza distribuzione:'))
    );
    expect(yieldSection).toContain('Accumulazione preferita');
    expect(yieldSection).toContain("l'accumulazione e' stata indicata come preferita");
    expect(yieldSection).toContain("non puo' essere soddisfatta integralmente");
  });
  it('fails fast when a named template placeholder is not provided', () => {
    expect(() => renderPromptTemplate(PORTFOLIO_CREATE_PROMPT_TEMPLATE_V3, {})).toThrow('Missing portfolio prompt block(s)');
  });
  it('separates explicit preference tags from soft free-form context', () => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'growth',
        horizonBucket: 'gt_7y',
        amount: 50000,
        baseCurrency: 'CHF',
        preferenceTags: ['gaming', 'healthcare'],
        note: 'Vorrei includere il settore gaming, se compatibile.',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult({
          constructionPolicy: {
            limits: {
              maxEquityPct: 80,
              maxCommoditiesPct: 10,
            },
          },
        }),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });
    expect(prompt).toContain('Preferenze tematiche esplicite:');
    expect(prompt).toContain('- gaming');
    expect(prompt).toContain('- healthcare');
    expect(prompt).toContain("Contesto aggiuntivo dell'utente:");
    expect(prompt).toContain('Vorrei includere il settore gaming, se compatibile.');
    expect(prompt).toContain('usala soltanto come contesto soft');
    expect(prompt).toContain('Non trasformarla automaticamente in un vincolo');
    expect(prompt).not.toContain('preferenza esplicita ad alta priorita');
    expect(prompt).toContain(
      'Non dichiarare di aver rispettato una nota libera se i metadata disponibili non permettono di verificarla.'
    );
  });
  it('renders a defensive short-horizon prompt without incoherent candidate instruments', () => {
    const portfolioInput = {
      objective: 'capital_protection',
      horizonBucket: 'lt_12m',
      plannedWithdrawals: false,
      riskUsage: 'profile_consistent',
      incomeNeed: 'preferred',
      amount: 50000,
      baseCurrency: 'CHF',
      currencyHedge: 'reduce_fx_risk',
      geos: ['global'],
      instruments: 'etf_etc_bonds',
      yieldPreference: 'distributing',
    };
    const rows = [
      {
        isin: makeTestIsin(1),
        k: 'ETF_MM',
        cat: 'CASH_MMF_CORE',
        ac: 'cash',
        role: 'core',
        risk: 'low',
      },
      {
        isin: makeTestIsin(2),
        k: 'ETF_BD',
        cat: 'CASH_ULTRASHORT_OPT',
        ac: 'bonds',
        role: 'optional',
        risk: 'low',
      },
      {
        isin: makeTestIsin(3),
        k: 'ETF_BD',
        cat: 'BD_GOV_SHORT_CORE',
        ac: 'bonds',
        role: 'core',
        risk: 'low',
      },
      {
        isin: makeTestIsin(4),
        k: 'ETF_EQ',
        cat: 'EQ_ALL_WORLD_CORE',
        ac: 'equity',
        role: 'core',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(5),
        k: 'ETF_EQ',
        cat: 'EQ_DEV_WORLD_CORE',
        ac: 'equity',
        role: 'core',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(6),
        k: 'ETF_CM',
        cat: 'CM_BROAD_OPT',
        ac: 'commodities',
        role: 'optional',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(7),
        k: 'ETC',
        cat: 'CM_GOLD_OPT',
        ac: 'commodities',
        role: 'optional',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(8),
        k: 'ETF_BD',
        cat: 'BD_INFLATION_LINKED_TILT',
        ac: 'bonds',
        role: 'tilt',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(9),
        k: 'ETF_BD',
        cat: 'BD_GLOBAL_AGG_CORE',
        ac: 'bonds',
        role: 'core',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(10),
        k: 'ETF_BD',
        cat: 'BD_GOV_INTERMEDIATE_OPT',
        ac: 'bonds',
        role: 'core',
        risk: 'medium',
      },
    ];
    const universe = buildRuntimeCandidateUniverse({
      rows,
      portfolioInput,
      riskProfile: makeRiskProfileResult(),
    });
    const prompt = renderRuntimePrompt({
      portfolioInput,
      riskProfile: makeRiskProfileResult(),
      rows,
    });
    const promptCandidates = extractPromptCandidateRows(prompt);
    expect(universe.candidates.map((row) => row.cat).sort()).toEqual([
      'BD_GOV_SHORT_CORE',
      'CASH_MMF_CORE',
      'CASH_ULTRASHORT_OPT',
    ]);
    expect(universe.stats.candidateExclusionsApplied).toBe(true);
    expect(universe.stats.excludedCount).toBe(7);
    expect(promptCandidates.map((row) => row.cat).sort()).toEqual([
      'BD_GOV_SHORT_CORE',
      'CASH_MMF_CORE',
      'CASH_ULTRASHORT_OPT',
    ]);
    expect(promptCandidates.some((row) => row.k === 'ETF_EQ' || row.k === 'STOCK')).toBe(false);
    expect(promptCandidates.some((row) => row.k === 'ETF_CM' || row.k === 'ETC')).toBe(false);
    expect(promptCandidates.some((row) => row.cat.startsWith('EQ_') || row.cat.startsWith('CM_'))).toBe(false);
    expect(promptCandidates.some((row) => row.role === 'tilt')).toBe(false);
    expect(prompt).toContain('Distribuzione preferita');
    expect(prompt).toContain("la distribuzione e' stata indicata come preferita");
    expect(prompt).toContain(
      "E' stata indicata una preferenza per strumenti a distribuzione, ma non tutti gli strumenti disponibili permettono di soddisfarla integralmente."
    );
    const yieldSection = prompt.slice(
      prompt.indexOf('Preferenza distribuzione:'),
      prompt.indexOf('Allocation manuale:', prompt.indexOf('Preferenza distribuzione:'))
    );
    expect(yieldSection).not.toContain('Non specificata');
    expect(prompt).toContain("L'universo candidato e' stato filtrato e ordinato lato server.");
    expect(prompt).toContain('richiesta, tassonomia, orizzonte, strumenti ammessi e fattibilita');
    expect(prompt).not.toContain('candidateExclusionsApplied');
    expect(prompt).not.toContain('excludedByReason');
    expect(prompt).not.toContain('short_horizon_excludes_equity');
  });
  it('describes near-term withdrawal coverage as capital reserved for the planned withdrawal', () => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        plannedWithdrawals: [
          {
            amount: 8000,
            date: '2026-12',
            probability: 'certain',
          },
        ],
        amount: 30000,
        baseCurrency: 'EUR',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult(),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });
    expect(prompt).toContain('Capitale riservato al prelievo programmato: minimo 27%.');
    expect(prompt).toContain('non presentarlo come liquidita difensiva generica');
  });
  it('renders a growth long-horizon prompt without defensive short-horizon pruning', () => {
    const portfolioInput = {
      objective: 'growth',
      horizonBucket: 'gt_7y',
      riskUsage: 'profile_consistent',
      instruments: 'engine_decides',
      amount: 50000,
      baseCurrency: 'CHF',
    };
    const rows = [
      {
        isin: makeTestIsin(21),
        k: 'ETF_EQ',
        cat: 'EQ_ALL_WORLD_CORE',
        ac: 'equity',
        role: 'core',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(22),
        k: 'ETF_CM',
        cat: 'CM_BROAD_OPT',
        ac: 'commodities',
        role: 'optional',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(23),
        k: 'ETF_BD',
        cat: 'BD_GLOBAL_AGG_CORE',
        ac: 'bonds',
        role: 'core',
        risk: 'medium',
      },
    ];
    const prompt = renderRuntimePrompt({
      portfolioInput,
      riskProfile: makeRiskProfileResult({
        constructionPolicy: {
          limits: {
            maxEquityPct: 80,
            maxCommoditiesPct: 10,
          },
        },
      }),
      rows,
    });
    const promptCandidates = extractPromptCandidateRows(prompt);
    const objectiveSection = prompt.slice(
      prompt.indexOf('Obiettivo:'),
      prompt.indexOf('Orizzonte:', prompt.indexOf('Obiettivo:'))
    );
    expect(objectiveSection).not.toContain('Non specificato');
    expect(objectiveSection).toContain('Crescita del capitale');
    expect(objectiveSection).toContain('crescita possibile, sempre entro profilo, orizzonte e fattibilita');
    expect(promptCandidates.map((row) => row.k)).toEqual(expect.arrayContaining(['ETF_EQ', 'ETF_CM']));
    expect(promptCandidates.map((row) => row.cat)).toEqual(expect.arrayContaining(['EQ_ALL_WORLD_CORE', 'CM_BROAD_OPT']));
    expect(promptCandidates.length).toBeGreaterThan(0);
  });
  it.each([
    ['1_3y', '1-3 anni'],
    ['3_7y', '3-7 anni'],
    ['gt_7y', 'Oltre 7 anni'],
  ])('renders only the selected %s horizon range', (horizonBucket, label) => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'moderate_growth',
        horizonBucket,
        amount: 50000,
        baseCurrency: 'CHF',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult(),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });
    expect(prompt).toContain(`- ${label}.`);
    expect(prompt).not.toContain('Durata esplicita:');
    expect(prompt).not.toContain('horizonYears');
  });
  it('renders the explicit long-term capital growth objective wording', () => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'long_term_growth',
        horizonBucket: 'gt_7y',
        amount: 50000,
        baseCurrency: 'CHF',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult({
          constructionPolicy: {
            limits: {
              maxEquityPct: 80,
              maxCommoditiesPct: 10,
            },
          },
        }),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });
    const objectiveSection = prompt.slice(
      prompt.indexOf('Obiettivo:'),
      prompt.indexOf('Orizzonte:', prompt.indexOf('Obiettivo:'))
    );
    expect(objectiveSection).toContain('Crescita del capitale nel lungo periodo');
    expect(objectiveSection).toContain('accettando oscillazioni elevate solo se coerenti con profilo e orizzonte');
    expect(objectiveSection).not.toContain('Non specificato');
  });
  it('renders only allowed instrument types for etf_etc_bonds candidate universe', () => {
    const portfolioInput = {
      objective: 'growth',
      horizonBucket: 'gt_7y',
      riskUsage: 'profile_consistent',
      instruments: 'etf_etc_bonds',
      amount: 50000,
      baseCurrency: 'CHF',
    };
    const rows = [
      {
        isin: makeTestIsin(31),
        k: 'ETF_EQ',
        cat: 'EQ_ALL_WORLD_CORE',
        ac: 'equity',
        role: 'core',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(32),
        k: 'ETF_BD',
        cat: 'BD_GLOBAL_AGG_CORE',
        ac: 'bonds',
        role: 'core',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(33),
        k: 'ETC',
        cat: 'CM_GOLD_OPT',
        ac: 'commodities',
        role: 'optional',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(34),
        k: 'BOND',
        cat: 'BD_SINGLE_CORE',
        ac: 'bonds',
        role: 'core',
        risk: 'low',
      },
      {
        isin: makeTestIsin(35),
        k: 'STOCK',
        cat: 'STOCK_LARGE_OPT',
        ac: 'equity',
        role: 'optional',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(36),
        k: 'FUND_BD',
        cat: 'FUND_BD_OPT',
        ac: 'bonds',
        role: 'optional',
        risk: 'medium',
      },
      {
        isin: makeTestIsin(37),
        k: 'CERT',
        cat: 'CERT_OPT',
        ac: 'other',
        role: 'optional',
        risk: 'medium',
      },
    ];
    const prompt = renderRuntimePrompt({
      portfolioInput,
      riskProfile: makeRiskProfileResult({
        constructionPolicy: {
          limits: {
            maxEquityPct: 80,
            maxCommoditiesPct: 10,
          },
        },
      }),
      rows,
    });
    const promptCandidates = extractPromptCandidateRows(prompt);
    expect(promptCandidates.map((row) => row.k).sort()).toEqual(['BOND', 'ETC', 'ETF_BD', 'ETF_EQ']);
    expect(promptCandidates.some((row) => row.k === 'STOCK' || row.k.startsWith('FUND_') || row.k === 'CERT')).toBe(false);
    const allowedCompactKeys = new Set([
      'i',
      'k',
      'l',
      'ac',
      'cat',
      'role',
      'rank',
      'risk',
      'x',
      'y',
      'qc',
      'h',
      'ht',
      'p',
      'mw',
    ]);
    promptCandidates.forEach((row) => {
      expect(Object.keys(row).every((key) => allowedCompactKeys.has(key))).toBe(true);
      expect(row).toEqual(
        expect.objectContaining({
          i: expect.any(String),
          k: expect.any(String),
          l: expect.any(String),
          cat: expect.any(String),
        })
      );
    });
  });
  it('includes the shared same-category rank preference exactly once', () => {
    const prompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'long_term_growth',
        horizonBucket: 'gt_7y',
        amount: 50000,
        baseCurrency: 'CHF',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult({
          constructionPolicy: {
            limits: {
              maxEquityPct: 80,
              maxCommoditiesPct: 10,
            },
          },
        }),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });
    const rule = 'Tra strumenti della stessa categoria, preferisci il rank più basso';
    expect(prompt.split(rule)).toHaveLength(2);
    expect(prompt).toContain('una holding da mantenere');
  });
  it('prefers explicitly shorter maturities only for a sub-12-month horizon', () => {
    const shortHorizonPrompt = buildPrompt();
    const longerHorizonPrompt = portfolioGeneratePrompt({
      portfolioInput: {
        objective: 'long_term_growth',
        horizonBucket: '1_3y',
        amount: 50000,
        baseCurrency: 'CHF',
      },
      investorDefaults: {
        riskProfile: makeRiskProfileResult(),
      },
      universe: buildCandidateUniverse(),
      macro: '',
      contentLocale: 'it',
    });
    const rule =
      'per protezione del capitale, parcheggio liquidità o prelievi certi/probabili preferisci la più breve prima di rank e fee';
    expect(shortHorizonPrompt).toContain(rule);
    expect(longerHorizonPrompt).not.toContain(rule);
  });
});
