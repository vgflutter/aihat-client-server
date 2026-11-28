const { getEffectivePortfolioHoldingRangeForInput } = require('../../utils/portfolioHoldingRange');
const { buildRiskUsageIntensityGuide } = require('./riskUsageIntensityGuide');
const { buildClientRiskProfilePromptBlock } = require('./clientRiskProfileBlock');
const {
  buildEquityArchitectureRulesSection,
  buildEquivalentCoreAlternativeRule,
  buildSameCategoryRankPreferenceRule,
  buildShortHorizonMaturityPreferenceRule,
} = require('./sections');

const PORTFOLIO_CREATE_PROMPT_TEMPLATE_V3 = `AIHAT_PORTFOLIO_CREATE_PROMPT_V3

RUOLO
Sei un motore di costruzione portafogli.

OBIETTIVO
Costruisci un portafoglio semplice, coerente ed eseguibile usando solo gli strumenti presenti nell'UNIVERSO CANDIDATO.

REGOLE NON NEGOZIABILI
1. Usa solo strumenti presenti nell'UNIVERSO CANDIDATO.
2. Non inventare ISIN, nomi strumenti o strumenti non presenti.
3. Non usare ISIN duplicati.
4. Crea il numero di strumenti indicato nella RICHIESTA PORTAFOGLIO.
5. I pesi degli strumenti devono essere numeri interi e sommare esattamente 100.
6. asset_allocation deve essere coerente con gli strumenti selezionati e sommare esattamente 100.
7. Rispetta sempre i limiti hard del PROFILO RISCHIO CLIENTE.
8. Rispetta cap e budgetGroup indicati nell'UNIVERSO CANDIDATO.
9. Rispetta i vincoli sugli strumenti ammessi.
10. Rispetta il peso minimo acquistabile quando mw e' presente.
11. Ogni elemento di holdings deve contenere solo: isin, name, weight.
12. Restituisci solo JSON valido conforme allo schema richiesto.

ORDINE DECISIONALE
1. Fattibilita tecnica.
2. Limiti hard del profilo rischio cliente.
3. Orizzonte breve e prelievi previsti.
4. Obiettivo del portafoglio.
5. Uso del rischio richiesto.
6. Allocation manuale, solo se compatibile.
7. Preferenze tematiche esplicite, solo se compatibili con i punti precedenti.
8. Contesto aggiuntivo della nota utente.
9. Preferenza entrate/distribuzione.
10. Valuta e rischio cambio.
11. Preferenze geografiche.
12. Macro, solo come piccolo tilt opzionale.

POLITICA DI COSTRUZIONE
- Il profilo descrive l'investitore. I limiti hard della construction policy sono tetti di costruzione, non target, e possono essere piu restrittivi del profilo per effetto dei guardrail.
- Il portafoglio puo' sempre essere piu prudente del profilo calcolato.
- Orizzonte breve o prelievi previsti possono ridurre l'azionario fino a zero.
- L'allocation manuale e' una preferenza forte, ma si segue solo se compatibile con profilo, orizzonte e fattibilita.
- Se l'allocation manuale supera i limiti della construction policy, adattala e aggiungi un warning.
- Se l'allocation manuale viene adattata per rispettare i limiti hard di costruzione, summary_en e strategy_en devono dirlo in modo esplicito ma sintetico.
- Il bisogno di entrate periodiche non autorizza a cercare rendimento aumentando il rischio.
- Le geografie sono preferenze soft, non vincoli rigidi.
- La macro non puo' mai superare profilo, obiettivo, orizzonte, prelievi o fattibilita.
- Usa "macro-neutrale" solo se il portafoglio non contiene tilt visibili. Se contiene tilt geografici, fattoriali, tematici, commodities o di duration/credito, descrivili e indica la loro causa reale senza definirli automaticamente macro-tilt.
- Per l'azionario scegli una sola architettura: core globale unico oppure composizione modulare sviluppati + emergenti + eventuali tilt.
- Non combinare core globale all-world/ACWI con developed world, emerging markets o regionali come core separati; usali solo come piccoli tilt motivati se davvero complementari.

VINCOLI STRUMENTI
- Se la richiesta indica "Solo ETF/ETC diversificati, anche azionari", usa solo strumenti con k che inizia per ETF_ oppure k = ETC.
- In questo contesto "ETF/ETC diversificati" indica strumenti quotati/fondi e non singole azioni o obbligazioni; gli ETC restano ammessi solo entro i relativi cap e budget aggregati.
- Se la richiesta indica "ETF/ETC + obbligazioni singole", usa solo strumenti con k che inizia per ETF_, oppure k = ETC, oppure k = BOND.
- Se la richiesta indica "Lascia decidere al motore", scegli qualunque strumento adatto dall'UNIVERSO CANDIDATO.
- Non citare k o altri campi compatti nel testo client-facing.

MAPPA ASSET ALLOCATION
Calcola asset_allocation dagli strumenti selezionati:
- equities = somma pesi dove k inizia con ETF_EQ oppure k = STOCK.
- bonds = somma pesi dove k inizia con ETF_BD oppure k = BOND.
- commodities = somma pesi dove k inizia con ETF_CM oppure k = ETC.
- cash = somma pesi dove k inizia con ETF_MM.
- Un ETC con cat=ALT_CRYPTO_ETP_SAT e un satellite crypto: conta in commodities soltanto per questa somma tecnica, ma non e oro ne una commodity difensiva.
- Non descrivere mai un ETC crypto come oro, cuscinetto difensivo o protezione del capitale. Rispetta cap individuale e budgetGroup crypto aggregato.
asset_allocation deve usare numeri interi e sommare 100.
Non citare questa mappa tecnica nel testo client-facing.

{{OUTPUT_LANGUAGE_BLOCK}}

REGOLE NARRATIVE
summary_en:
- Al massimo 2 frasi brevi, senza ripetere la spiegazione di strategy_en.
- Deve citare l'allocation finale con numeri.
- Deve citare il contesto rischio.
- Deve citare un warning pratico rilevante se presente.
- Se l'allocation manuale viene adattata per rispettare i limiti hard di costruzione, dirlo in modo esplicito ma sintetico.

strategy_en:
- Un solo paragrafo.
- Normalmente 40-70 parole in 2 frasi brevi, includendo il trade-off.
- Spiega lo scopo della proposta rispetto a obiettivo, orizzonte e rischio, la scelta di diversificazione piu utile e un trade-off esplicito. Cita limiti aggiuntivi o tilt solo se hanno modificato concretamente la richiesta; evita di ripetere pesi, strumenti e importi gia mostrati nella composizione.
- Se una preferenza importante viene adattata, ignorata o non e' verificabile, includi anche una frase finale esplicita nel paragrafo strategy_en, oltre all'eventuale elemento in warnings.
- La frase finale deve essere client-facing, breve, non allarmistica e non deve citare codici tecnici interni.
- Se l'allocation manuale viene adattata per rispettare i limiti hard di costruzione, dirlo in modo esplicito ma sintetico.
- Usa parole familiari al cliente; non citare campi tecnici, codici interni, audit, guardrail o passaggi di elaborazione. Le spiegazioni devono restare nella lingua richiesta, anche se le chiavi terminano in _en.

strengths:
- 1-3 punti brevi, concreti, non duplicati.

future_watchouts:
- 1-3 punti brevi, concreti, non duplicati.

warnings:
- Brevi e utili.
- Aggiungi warning sulla distribuzione/accumulazione solo se l'utente ha espresso esplicitamente una preferenza per distribuzione o accumulazione e tale preferenza non e' verificabile o non e' pienamente rispettabile.
- Non aggiungere warning quando la preferenza distribuzione/accumulazione e' auto, dont_know o non specificata.
- Se resta esposizione valutaria rilevante, aggiungere un warning FX breve nella lingua richiesta.

CONTESTO DINAMICO

{{CLIENT_RISK_PROFILE_BLOCK}}

{{PORTFOLIO_REQUEST_BLOCK}}

{{CANDIDATE_UNIVERSE_BLOCK}}

{{MACRO_CONTEXT_BLOCK}}

{{OUTPUT_SCHEMA_BLOCK}}

Restituisci solo JSON valido.`;

const PORTFOLIO_OUTPUT_SCHEMA_BLOCK = `SCHEMA OUTPUT

{
  "summary_en": string,
  "strategy_en": string,
  "asset_allocation": { "equities": number, "bonds": number, "commodities": number, "cash": number },
  "holdings": [ { "isin": string, "name": string, "weight": number } ],
  "strengths": string[],
  "future_watchouts": string[],
  "warnings": string[],
  "error": null | { "code": string, "message": string }
}

Vincoli output:
- Non aggiungere chiavi.
- Non rinominare summary_en o strategy_en.
- I valori testuali devono seguire LINGUA OUTPUT.
- holdings deve contenere solo isin, name, weight.
- strengths: 3-6 punti brevi.
- future_watchouts: 3-6 punti brevi.
- warnings puo' essere vuoto o non vuoto.

Fallback:
Se non puoi costruire un portafoglio con ISIN validi usando solo l'universo fornito, restituisci esattamente:

{
  "summary_en": "",
  "strategy_en": "",
  "asset_allocation": { "equities": 0, "bonds": 0, "commodities": 0, "cash": 0 },
  "holdings": [],
  "strengths": [],
  "future_watchouts": [],
  "warnings": [],
  "error": { "code": "NO_VALID_ISINS", "message": "Cannot construct a portfolio with checksum-valid ISINs under the given constraints using only the provided universe." }
}

Non tradurre questo fallback.`;

const PORTFOLIO_REQUEST_MAPPINGS = {
  objective: {
    capital_preservation: {
      label: 'Protezione capitale',
      implication:
        'stabilita, strumenti monetari, obbligazionario breve/ultra-breve; azionario normalmente nullo o molto basso.',
    },
    cash_parking: {
      label: 'Parcheggio liquidita',
      implication: 'strumenti monetari e ultra-short; evitare azionario.',
    },
    moderate_growth: {
      label: 'Crescita moderata',
      implication: 'componente crescita controllata se profilo e orizzonte lo permettono.',
    },
    growth: {
      label: 'Crescita del capitale',
      implication: 'crescita possibile, sempre entro profilo, orizzonte e fattibilita.',
    },
    long_term_growth: {
      label: 'Crescita del capitale nel lungo periodo',
      implication:
        'priorita alla crescita nel lungo periodo, accettando oscillazioni elevate solo se coerenti con profilo e orizzonte.',
    },
    income: {
      label: 'Reddito / entrate periodiche',
      implication: 'reddito sostenibile senza aumentare eccessivamente il rischio.',
    },
    mixed_or_unsure: {
      label: 'Mix / non so',
      implication: 'inferire allocation da profilo, orizzonte e vincoli.',
    },
  },
  horizonBucket: {
    lt_12m: {
      label: 'Meno di 12 mesi',
      implication: 'molto difensivo; azionario normalmente nullo o molto basso.',
    },
    '1_3y': {
      label: '1-3 anni',
      implication: 'difensivo; azionario limitato.',
    },
    '3_7y': {
      label: '3-7 anni',
      implication: 'esposizione moderata possibile se compatibile.',
    },
    gt_7y: {
      label: 'Oltre 7 anni',
      implication: 'crescita possibile, sempre entro profilo.',
    },
  },
  riskUsage: {
    auto: {
      label: 'Automatico',
      implication:
        'il motore decide il livello di rischio piu adatto partendo da obiettivo, orizzonte, prelievi e profilo; posizionarsi nella parte centrale del range coerente e non usare automaticamente tutta la capacita di rischio disponibile.',
    },
    profile_consistent: {
      label: 'Coerente con il profilo',
      implication:
        'usare il profilo in modo pieno ma ragionevole: rispetto ad auto, posizionarsi nella parte alta del range coerente con obiettivo e orizzonte, senza superare i limiti hard e senza trattare il massimo azionario come target obbligatorio.',
    },
    more_defensive: {
      label: 'Piu prudente del profilo',
      implication:
        "costruire una proposta chiaramente piu prudente rispetto a profile_consistent: posizionarsi nella parte bassa del range coerente, ridurre in modo visibile l'azionario e/o aumentare qualita e obbligazionario difensivo; usare strumenti monetari solo quando esiste una specifica esigenza di liquidita.",
    },
    capital_protection: {
      label: 'Protezione capitale',
      implication:
        'priorita a stabilita e protezione del capitale: equity normalmente molto bassa o nulla, soprattutto con orizzonte breve; usare strumenti difensivi se disponibili.',
    },
    all_equity: {
      label: 'Solo azionario',
      implication:
        'allocare esattamente il 100% in strumenti azionari diversificati, senza obbligazioni, materie prime o componente monetaria e senza superare cap o budget aggregati.',
    },
  },
  incomeNeed: {
    none: {
      label: 'Nessuna entrata periodica richiesta',
      implication: 'accumulo preferito se adatto.',
    },
    nice_to_have: {
      label: 'Entrate periodiche gradite se possibile',
      implication: 'preferire distribuzione solo se compatibile, senza aumentare rischio.',
    },
    important: {
      label: 'Entrate periodiche importanti',
      implication: 'cercare distribuzione sostenibile, senza high-yield chasing.',
    },
    unknown: {
      label: 'Non specificato',
      implication: 'il motore decide.',
    },
  },
  currencyHedge: {
    dont_know: {
      label: 'Non so, decidi tu',
      implication:
        'il motore decide in base a obiettivo e orizzonte; per la parte difensiva, preferire strumenti in valuta base o coperti quando disponibili e aggiungere warning FX se resta esposizione rilevante.',
    },
    none: {
      label: 'Accetto esposizione globale non coperta',
      implication: 'non forzare strumenti coperti, warning FX se rilevante.',
    },
    all: {
      label: 'Riduci il rischio cambio dove possibile',
      implication: 'preferire strumenti coperti o in valuta base se disponibili.',
    },
    reduce_fx_risk: {
      label: 'Riduci il rischio cambio dove possibile',
      implication: 'preferire strumenti coperti o in valuta base se disponibili.',
    },
    bonds_only: {
      label: 'Riduci soprattutto sulla parte difensiva',
      implication: 'preferire copertura soprattutto su bond/cash-like.',
    },
  },
  instruments: {
    dont_know: {
      label: 'Lascia decidere al motore',
      implication: 'scegliere gli strumenti piu coerenti.',
    },
    etf_only: {
      label: 'Solo ETF/ETC diversificati, anche azionari',
      implication: 'usare solo ETF/ETC.',
    },
    etf_plus_bonds: {
      label: 'ETF/ETC + obbligazioni singole',
      implication: 'usare ETF/ETC e obbligazioni singole se disponibili.',
    },
  },
  yieldPreference: {
    accumulation: {
      label: 'Accumulazione preferita',
      implication: 'rispettarla solo se verificabile da label o metadata; altrimenti aggiungere warning.',
    },
    distribution: {
      label: 'Distribuzione preferita',
      implication: 'rispettarla solo se verificabile da label o metadata; altrimenti aggiungere warning.',
    },
    dont_know: {
      label: 'Non specificata',
      implication:
        'il motore decide senza forzare distribuzione o accumulazione; non trattarla come vincolo, problema o limite.',
    },
  },
  periodicFrequency: {
    none: 'nessuno',
    monthly: 'mensile',
    quarterly: 'trimestrale',
    yearly: 'annuale',
  },
  withdrawalProbability: {
    certain: 'certa',
    probable: 'probabile',
    possible: 'possibile',
  },
  geos: {
    global: 'globale',
    switzerland: 'Svizzera',
    usa: 'Stati Uniti',
    europe: 'Europa',
    emerging: 'mercati emergenti',
    asia: 'Asia',
  },
};

const PLACEHOLDER_PATTERN = /\{\{([A-Z0-9_]+)\}\}/g;

function stringifyArray(value) {
  return JSON.stringify(Array.isArray(value) ? value : []);
}

function renderPromptTemplate(template, blocks) {
  const placeholderNames = Array.from(template.matchAll(PLACEHOLDER_PATTERN), (match) => match[1]);
  const missing = placeholderNames.filter((name) => !Object.prototype.hasOwnProperty.call(blocks, name));

  if (missing.length) {
    throw new Error(`Missing portfolio prompt block(s): ${missing.join(', ')}`);
  }

  const rendered = template.replace(PLACEHOLDER_PATTERN, (placeholder, name) => String(blocks[name] ?? '').trim());
  const unresolved = rendered.match(PLACEHOLDER_PATTERN);

  if (unresolved) {
    throw new Error(`Unresolved portfolio prompt placeholder(s): ${unresolved.join(', ')}`);
  }

  return rendered.replace(/\n{3,}/g, '\n\n').trim();
}

function normalizeOutputLanguage(preferredContentLanguage) {
  return preferredContentLanguage === 'en' ? 'en' : 'it';
}

function buildOutputLanguagePromptBlock(preferredContentLanguage) {
  const language = normalizeOutputLanguage(preferredContentLanguage);

  if (language === 'en') {
    return `LINGUA OUTPUT
- The requested client-facing language is: English.
- JSON keys must stay exactly as defined in the schema.
- summary_en and strategy_en keep their names, but their values must be in English.
- strengths, future_watchouts and warnings must be in English.
- Do not translate ISINs, technical codes, instrument names, enums or error codes.
- Do not translate the NO_VALID_ISINS fallback if it must be returned exactly.`;
  }

  return `LINGUA OUTPUT
- La lingua richiesta per i testi client-facing e': italiano.
- Le chiavi JSON restano esattamente quelle dello schema.
- summary_en e strategy_en restano chiamate cosi, ma i loro valori devono essere in italiano.
- strengths, future_watchouts e warnings devono essere in italiano.
- Non tradurre ISIN, codici tecnici, nomi strumenti, enum o error code.
- Non tradurre il fallback NO_VALID_ISINS se deve essere restituito esattamente.`;
}

function formatValue(value) {
  if (value === null || value === undefined || value === '') return 'Non disponibile';
  return String(value);
}

function formatNumber(value) {
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue)) return 'Non specificato';
  return String(Number(numberValue.toFixed(2)));
}

function formatPct(value) {
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue)) return 'non disponibile';
  return `${Number(numberValue.toFixed(2))}%`;
}

function getMappedChoice(groupName, value, fallback) {
  return PORTFOLIO_REQUEST_MAPPINGS[groupName]?.[value] || fallback;
}

function buildChoiceSection(title, choice) {
  return `${title}:
- ${choice.label}.
- Implicazione: ${choice.implication}`;
}

function normalizeYieldPreferenceForPrompt(value) {
  if (typeof value !== 'string') return 'dont_know';
  const normalized = value.trim();
  if (normalized === 'distributing') return 'distribution';
  if (normalized === 'accumulating') return 'accumulation';
  if (normalized === 'auto' || normalized === 'unknown') return 'dont_know';
  return PORTFOLIO_REQUEST_MAPPINGS.yieldPreference[normalized] ? normalized : 'dont_know';
}

function buildYieldPreferenceSection(portfolioInput) {
  const normalizedYieldPreference = normalizeYieldPreferenceForPrompt(portfolioInput.yieldPreference);
  const yieldChoice = getMappedChoice(
    'yieldPreference',
    normalizedYieldPreference,
    PORTFOLIO_REQUEST_MAPPINGS.yieldPreference.dont_know
  );

  if (normalizedYieldPreference === 'distribution') {
    return `${buildChoiceSection('Preferenza distribuzione', yieldChoice)}
- Regola narrativa: la distribuzione e' stata indicata come preferita; non dire che la preferenza manca.
- Se non e' pienamente rispettabile, usa un warning del tipo: "E' stata indicata una preferenza per strumenti a distribuzione, ma non tutti gli strumenti disponibili permettono di soddisfarla integralmente."`;
  }

  if (normalizedYieldPreference === 'accumulation') {
    return `${buildChoiceSection('Preferenza distribuzione', yieldChoice)}
- Regola narrativa: l'accumulazione e' stata indicata come preferita; non dire che la preferenza manca.
- Se non e' pienamente rispettabile, spiega che la preferenza per strumenti ad accumulazione non puo' essere soddisfatta integralmente.`;
  }

  return `${buildChoiceSection('Preferenza distribuzione', yieldChoice)}
- Regola narrativa: non generare warning, note operative o frasi di attenzione per il solo fatto che la preferenza non sia specificata.
- Se la preferenza non e' specificata, non trattarla come vincolo, problema o limite.`;
}

function buildHorizonSection(portfolioInput) {
  const mapped = getMappedChoice('horizonBucket', portfolioInput.horizonBucket, null);
  if (mapped) return buildChoiceSection('Orizzonte', mapped);

  return buildChoiceSection('Orizzonte', {
    label: 'Non specificato',
    implication: 'non inventare un orizzonte; usare profilo, obiettivo e vincoli disponibili.',
  });
}

function buildWithdrawalsSection(portfolioInput) {
  const withdrawals = Array.isArray(portfolioInput.plannedWithdrawals) ? portfolioInput.plannedWithdrawals : [];
  if (!withdrawals.length) {
    return `Prelievi previsti:
- Nessun prelievo dichiarato.
- Implicazione: non serve un bucket dedicato ai prelievi.`;
  }

  const lines = withdrawals.map((withdrawal) => {
    const probability =
      PORTFOLIO_REQUEST_MAPPINGS.withdrawalProbability[withdrawal.probability] || 'probabilita non specificata';
    const date = withdrawal.date || 'data non specificata';
    return `- ${formatNumber(withdrawal.amount)} entro ${date}, probabilita ${probability}.`;
  });

  const hasStrongWithdrawal = withdrawals.some(
    (withdrawal) => withdrawal.probability === 'certain' || withdrawal.probability === 'probable'
  );
  const implication = hasStrongWithdrawal
    ? 'probabilita certa/probabile = vincolo forte; proteggere quella quota con strumenti difensivi quando possibile.'
    : 'probabilita possibile = preferenza importante; proteggere quella quota se compatibile con profilo e fattibilita.';

  return `Prelievi previsti:
${lines.join('\n')}
- Implicazione: ${implication}`;
}

function buildCapitalSection(portfolioInput) {
  const frequency = portfolioInput.periodicFrequency || 'none';
  const frequencyLabel = PORTFOLIO_REQUEST_MAPPINGS.periodicFrequency[frequency] || frequency;
  const periodicAmount = Number(portfolioInput.periodicAmount);
  const periodicLine =
    frequency === 'none' || !frequency
      ? 'nessuno'
      : `${frequencyLabel}${
          Number.isFinite(periodicAmount) && periodicAmount > 0 ? ` di ${formatNumber(periodicAmount)}` : ''
        }`;

  return `Capitale:
- Capitale iniziale: ${formatNumber(portfolioInput.amount)}.
- Versamenti periodici: ${periodicLine}.`;
}

function buildCurrencySection(portfolioInput) {
  const hedgeChoice = getMappedChoice('currencyHedge', portfolioInput.currencyHedge, {
    label: 'Non specificata',
    implication: 'il motore decide in base a obiettivo e orizzonte.',
  });

  return `Valuta:
- Valuta base: ${formatValue(portfolioInput.baseCurrency)}.
- Copertura cambio: ${hedgeChoice.label}.
- Implicazione: ${hedgeChoice.implication}`;
}

function buildGeographySection(portfolioInput) {
  const geos = Array.isArray(portfolioInput.geos) ? portfolioInput.geos : [];
  const labels = geos.map((geo) => PORTFOLIO_REQUEST_MAPPINGS.geos[geo] || geo);

  if (!labels.length || (geos.length === 1 && geos[0] === 'global')) {
    return `Geografia:
- Preferenza globale.
- Implicazione: base globale, nessun vincolo geografico rigido.`;
  }

  if (geos.includes('global')) {
    const tiltLabels = labels.filter((label) => label !== PORTFOLIO_REQUEST_MAPPINGS.geos.global);
    return `Geografia:
- Preferenza globale con possibili tilt su ${tiltLabels.join(', ')}.
- Implicazione: base globale con possibili tilt, non vincoli rigidi.`;
  }

  return `Geografia:
- Preferenze specifiche: ${labels.join(', ')}.
- Implicazione: preferenze soft; non investire solo li se non coerente.`;
}

function buildAllocationSection(portfolioInput) {
  const allocation =
    portfolioInput.allocation && typeof portfolioInput.allocation === 'object' ? portfolioInput.allocation : null;
  if (!allocation) {
    return `Allocation manuale:
- Non fornita.
- Implicazione: inferire allocation coerente con profilo, obiettivo e orizzonte.`;
  }

  return `Allocation manuale:
- Preferenza manuale forte.
- Azionario: ${formatPct(allocation.equities)}.
- Obbligazionario: ${formatPct(allocation.bonds)}.
- Materie prime: ${formatPct(allocation.commodities)}.
- Liquidita: ${formatPct(allocation.cash)}.
- Implicazione: seguirla solo se compatibile con profilo, orizzonte e fattibilita.`;
}

function buildHoldingCountSection(portfolioInput, { feasibleHoldingRange } = {}) {
  const range = getEffectivePortfolioHoldingRangeForInput(portfolioInput, {
    feasibleMinHoldings: feasibleHoldingRange?.min,
  });
  const standardLine =
    range.mode === 'large'
      ? "scegliere un numero proporzionato alla costruzione; ampliare il portafoglio solo quando ogni posizione aggiunge una funzione o un'esposizione realmente complementare, senza moltiplicare strumenti equivalenti o sovrapposti."
      : 'usare un portafoglio compatto, con strumenti ampi e acquistabili in quote intere.';
  const feasibilityLine = range.adjustedForFeasibility
    ? `\n- Il minimo ${range.min} deriva dalla fattibilita con cap, budget aggregati e quote intere.`
    : '';

  return `Numero strumenti:
- Range operativo: ${range.label.replace(' to ', '-')}.
- Implicazione: ${standardLine}${feasibilityLine}
- I pesi devono essere interi, sommare 100 e rispettare mw, cap e budgetGroup dell'universo.`;
}

function buildNoteSection(portfolioInput) {
  if (!portfolioInput.note) return '';

  return `Contesto aggiuntivo dell'utente:
- ${portfolioInput.note}
- Implicazione: usala soltanto come contesto soft per comprendere meglio la richiesta.
- Non trasformarla automaticamente in un vincolo, in una preferenza tematica o nella selezione di uno strumento.
- Non usarla per contraddire profilo, orizzonte, obiettivo, prelievi, hard limit, preferenze strutturate e fattibilita.
- Non dichiarare di aver rispettato una nota libera se i metadata disponibili non permettono di verificarla.
- Non inventare interpretazioni, strumenti o vincoli non espressi dalla nota.`;
}

function buildPreferenceTagsSection(portfolioInput) {
  const tags = Array.isArray(portfolioInput?.preferenceTags)
    ? portfolioInput.preferenceTags.filter((tag) => typeof tag === 'string' && tag.trim()).slice(0, 3)
    : [];
  if (!tags.length) return '';

  return `Preferenze tematiche esplicite:
- ${tags.join('\n- ')}
- Implicazione: considerale concretamente nella costruzione quando compatibili con gli strumenti disponibili.
- Restano preferenze soft subordinate a profilo, orizzonte, obiettivo, prelievi, hard limit, architettura e fattibilita.
- Se una preferenza non puo essere rappresentata, spiegalo brevemente senza inventare strumenti o esposizioni.`;
}

function buildPortfolioRequestPromptBlock(sanitizedPortfolioInput, { riskProfileResult, feasibleHoldingRange } = {}) {
  const portfolioInput =
    sanitizedPortfolioInput && typeof sanitizedPortfolioInput === 'object' ? sanitizedPortfolioInput : {};
  const objectiveChoice = getMappedChoice('objective', portfolioInput.objective, {
    label: 'Non specificato',
    implication: 'inferire il portafoglio da profilo, orizzonte e vincoli disponibili.',
  });
  const riskUsageChoice = getMappedChoice(
    'riskUsage',
    portfolioInput.riskUsage || 'auto',
    PORTFOLIO_REQUEST_MAPPINGS.riskUsage.auto
  );
  const incomeChoice = getMappedChoice(
    'incomeNeed',
    portfolioInput.incomeNeed || 'unknown',
    PORTFOLIO_REQUEST_MAPPINGS.incomeNeed.unknown
  );
  const instrumentsChoice = getMappedChoice(
    'instruments',
    portfolioInput.instruments || 'dont_know',
    PORTFOLIO_REQUEST_MAPPINGS.instruments.dont_know
  );

  return [
    'RICHIESTA PORTAFOGLIO',
    buildChoiceSection('Obiettivo', objectiveChoice),
    buildHorizonSection(portfolioInput),
    buildWithdrawalsSection(portfolioInput),
    buildChoiceSection('Uso del rischio', riskUsageChoice),
    buildRiskUsageIntensityGuide(portfolioInput, riskProfileResult),
    buildChoiceSection('Entrate periodiche', incomeChoice),
    buildCapitalSection(portfolioInput),
    buildCurrencySection(portfolioInput),
    buildGeographySection(portfolioInput),
    buildChoiceSection('Strumenti', instrumentsChoice),
    buildYieldPreferenceSection(portfolioInput),
    buildAllocationSection(portfolioInput),
    buildHoldingCountSection(portfolioInput, { feasibleHoldingRange }),
    buildPreferenceTagsSection(portfolioInput),
    buildNoteSection(portfolioInput),
    `IMPORTANTE
- Questo blocco e' la fonte principale per interpretare la richiesta del portafoglio.
- Non ragionare sui codici tecnici originali del request.
- Se una preferenza supera i limiti del profilo, adattarla e spiegarlo nei warning.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildCandidateUniversePromptBlock(candidateUniverse, portfolioInput) {
  let rows = [];
  if (Array.isArray(candidateUniverse)) rows = candidateUniverse;
  else if (Array.isArray(candidateUniverse?.candidates)) rows = candidateUniverse.candidates;

  let selectionSummary = `SELEZIONE UNIVERSO

L'universo candidato e' stato filtrato lato server prima del prompt.`;
  if (!Array.isArray(candidateUniverse) && typeof candidateUniverse?.selectionSummary === 'string') {
    selectionSummary = candidateUniverse.selectionSummary.trim();
  }
  const aggregateBudgets =
    candidateUniverse && typeof candidateUniverse === 'object' ? candidateUniverse.aggregateBudgets || {} : {};
  const shortHorizonMaturityPreferenceRule = buildShortHorizonMaturityPreferenceRule(portfolioInput);
  const explicitPreferenceExclusions =
    candidateUniverse &&
    typeof candidateUniverse === 'object' &&
    Array.isArray(candidateUniverse.explicitPreferenceExclusions)
      ? candidateUniverse.explicitPreferenceExclusions
      : [];
  const explicitPreferenceExclusionsSection = explicitPreferenceExclusions.length
    ? `\nPreferenze esplicite escluse dal server per fattibilita:\n${explicitPreferenceExclusions
        .map((item) => {
          if (
            item.reason === 'whole_share_minimum_exceeds_candidate_cap' &&
            Number.isFinite(item.minimumWeightPct) &&
            Number.isFinite(item.capPct)
          ) {
            return `- ${item.label}: una quota intera richiederebbe almeno ${item.minimumWeightPct}% del capitale, oltre il peso massimo consentito del ${item.capPct}%. Nel testo client-facing spiega che, con il capitale attuale, una quota avrebbe un peso troppo elevato; non dire che lo strumento non esiste o non e' disponibile.`;
          }
          return `- ${item.label}: escluso dai limiti di costruzione. Spiega il conflitto in modo naturale senza dire che lo strumento non esiste.`;
        })
        .join('\n')}\n`
    : '';

  return `UNIVERSO CANDIDATO

Usa solo gli strumenti elencati sotto.

${selectionSummary}

Campi compatti interni:
- i = ISIN.
- k = tipo strumento.
- l = nome breve.
- ac = asset class della categoria.
- cat = categoria della tassonomia.
- role = ruolo nella costruzione: core, optional, tilt, satellite.
- rank = priorita dello strumento dentro la categoria.
- risk = rischio qualitativo della membership.
- x = bucket rischio interno; piu basso significa piu difensivo, piu alto significa piu volatile/orientato alla crescita.
- y = accumulazione/distribuzione se noto.
- qc = valuta di quotazione.
- h = strumento coperto dal rischio cambio.
- ht = valuta di copertura.
- Considera uno strumento coperto verso la valuta base solo se h=true e ht coincide con la valuta base richiesta.
- Se h=true ma ht e' diverso dalla valuta base, lo strumento non e' coperto verso la valuta base del cliente.
- Se resta esposizione valutaria rilevante rispetto alla valuta base, aggiungi un warning FX breve nella lingua richiesta.
- p = prezzo indicativo di una quota nella valuta base.
- mw = peso percentuale intero minimo per acquistare almeno una quota.
- fee = costo annuo corrente del prodotto in percentuale, se disponibile.
- cap = peso percentuale intero massimo del singolo candidato.
- budgetGroup = famiglia aggregata consumata dal candidato.

Budget aggregati massimi per tutte le holding della stessa famiglia:
${JSON.stringify(aggregateBudgets)}

${buildEquityArchitectureRulesSection(candidateUniverse)}
${explicitPreferenceExclusionsSection}

Regole cap e budget:
- per ogni holding scelta deve valere mw <= weight <= cap;
- la somma delle holding con lo stesso budgetGroup non deve superare il relativo budget aggregato;
- un cap individuale non autorizza a superare il budget aggregato del gruppo.
- ${buildEquivalentCoreAlternativeRule()}

Preferenza prodotto:
- ${buildSameCategoryRankPreferenceRule()}${
    shortHorizonMaturityPreferenceRule ? `\n- ${shortHorizonMaturityPreferenceRule}` : ''
  }
- Tra prodotti realmente equivalenti e dopo valuta/copertura, suitability, categoria e rank, considera il fee piu basso come criterio secondario. L'assenza del dato non rende uno strumento non idoneo.

Usa questi campi solo per costruire il portafoglio.
Non citarli nel testo client-facing.

strumenti:
${stringifyArray(rows)}`;
}

function buildMacroContextPromptBlock(macroContext) {
  const macro = typeof macroContext === 'string' ? macroContext.trim() : '';
  if (!macro) {
    return `CONTESTO MACRO

Nessun contesto macro fornito.
Non inventare una view macro. Descrivi comunque gli eventuali tilt visibili e la loro causa reale.`;
  }

  return `CONTESTO MACRO

Il contesto macro e' breve, informativo e ha priorita bassa.
Usalo soltanto dopo aver soddisfatto profilo rischio, obiettivo, orizzonte, prelievi, hard limits e fattibilita.
Puo' fungere da criterio secondario tra soluzioni gia' idonee, con piccoli tilt reversibili su duration/qualita' obbligazionaria, protezione dall'inflazione o bilanciamento equity difensivo/ciclico e sviluppati/emergenti.
Non usarlo per market timing, per cambiare il target di rischio, per ridurre la liquidita' richiesta dai prelievi o per introdurre temi/prodotti suggeriti da una singola notizia.
Se non esiste una conseguenza coerente e disponibile nell'universo, non forzare alcun tilt.
Se lo applichi, spiega sinteticamente la causa macro del tilt. Altrimenti dichiara che non ha modificato materialmente la costruzione.

macro:
<<<BEGIN_MACRO>>>
${macro}
<<<END_MACRO>>>`;
}

module.exports = {
  PORTFOLIO_CREATE_PROMPT_TEMPLATE_V3,
  PORTFOLIO_OUTPUT_SCHEMA_BLOCK,
  PORTFOLIO_REQUEST_MAPPINGS,
  buildCandidateUniversePromptBlock,
  buildClientRiskProfilePromptBlock,
  buildMacroContextPromptBlock,
  buildOutputLanguagePromptBlock,
  buildPortfolioRequestPromptBlock,
  renderPromptTemplate,
};
