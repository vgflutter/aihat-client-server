const { splitNarrativeSentences } = require('../utils/narrativeSentences');

const REBALANCE_NARRATIVE_VERSION = 'rebalance_narrative_facts_v4';
const ALLOCATION_KEYS = ['equities', 'bonds', 'commodities', 'cash'];

function finiteNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function roundFact(value) {
  return value === null ? null : Math.round(value * 1000000) / 1000000;
}

function formatPct(value, locale) {
  return value.toLocaleString(locale === 'en' ? 'en-US' : 'it-IT', {
    maximumFractionDigits: 2,
    useGrouping: false,
  });
}

function normalizeAllocation(source) {
  return Object.fromEntries(
    ALLOCATION_KEYS.map((key) => {
      const value = finiteNumber(source?.[key]);
      return [key, value !== null && value >= 0 && value <= 100 ? value : null];
    })
  );
}

function holdingWeights(holdings) {
  const rows = Array.isArray(holdings) ? holdings : [];
  let complete = Array.isArray(holdings);
  const weights = new Map();
  rows.forEach((holding) => {
    const isin = typeof holding?.isin === 'string' ? holding.isin.trim().toUpperCase() : '';
    const weight = finiteNumber(holding?.weight);
    if (!isin || weight === null || weight < 0 || weight > 100) {
      complete = false;
      return;
    }
    weights.set(isin, (weights.get(isin) || 0) + weight);
  });
  const total = [...weights.values()].reduce((sum, weight) => sum + weight, 0);
  // Fractional weights are accepted only for a complete allocation summing to one.
  // A partial holding weighing 0.5% must not silently become 50%.
  const scale = complete && Math.abs(total - 1) < 0.000001 ? 100 : 1;
  weights.forEach((weight, isin) => weights.set(isin, roundFact(weight * scale)));
  return { complete, weights, count: complete ? [...weights.values()].filter((weight) => weight > 0).length : null };
}

function buildRebalanceNarrativeFacts(proposal, { currentHoldings, currentAllocation, riskProfileResult } = {}) {
  const before = holdingWeights(currentHoldings);
  const after = holdingWeights(proposal?.holdings);
  const comparisonAvailable = before.complete && after.complete;
  const changes = comparisonAvailable
    ? [...new Set([...before.weights.keys(), ...after.weights.keys()])].sort().map((isin) => {
        const beforeWeightPct = before.weights.get(isin) || 0;
        const targetWeightPct = after.weights.get(isin) || 0;
        const deltaPct = roundFact(targetWeightPct - beforeWeightPct);
        let change = 'unchanged';
        if (deltaPct > 0) change = beforeWeightPct === 0 ? 'added' : 'increased';
        if (deltaPct < 0) change = targetWeightPct === 0 ? 'removed' : 'reduced';
        return { isin, beforeWeightPct, targetWeightPct, deltaPct, change };
      })
    : [];
  const profile = riskProfileResult?.profile;
  const profileAvailable =
    typeof profile?.code === 'string' &&
    !!profile.code.trim() &&
    typeof profile?.label === 'string' &&
    !!profile.label.trim();
  const maxEquityPct = finiteNumber(riskProfileResult?.constructionPolicy?.limits?.maxEquityPct);
  const execution = proposal?.execution;
  const cashSource = execution?.cashExecution;
  const cashKeys = [
    'targetWeightPct',
    'investedWeightPct',
    'residualContributionPct',
    'realizedWeightPct',
    'unallocatedResidualPct',
  ];
  const cashAvailable = execution?.complete === true && cashKeys.every((key) => finiteNumber(cashSource?.[key]) !== null);
  const executedRows = Array.isArray(execution?.holdings) ? execution.holdings : [];
  const executedCountAvailable =
    execution?.complete === true &&
    executedRows.length > 0 &&
    executedRows.every((row) => typeof row?.isin === 'string' && finiteNumber(row.quantity) !== null);
  return {
    version: REBALANCE_NARRATIVE_VERSION,
    weightBasis: 'baseline_weights_to_proposed_target_weights',
    profile: {
      available: profileAvailable,
      code: profileAvailable ? profile.code : null,
      label: profileAvailable ? profile.label : null,
      maxEquityPct:
        profileAvailable && maxEquityPct !== null && maxEquityPct >= 0 && maxEquityPct <= 100 ? maxEquityPct : null,
    },
    allocation: { before: normalizeAllocation(currentAllocation), target: normalizeAllocation(proposal?.asset_allocation) },
    holdings: {
      comparisonAvailable,
      beforeCount: before.count,
      targetCount: after.count,
      executedCount: executedCountAvailable
        ? new Set(executedRows.filter((row) => Number(row.quantity) > 0).map((row) => row.isin.trim().toUpperCase())).size
        : null,
      changes,
    },
    execution: {
      complete: execution?.complete === true,
      cash: cashAvailable ? Object.fromEntries(cashKeys.map((key) => [key, roundFact(Number(cashSource[key]))])) : null,
      residualCashPct: execution?.complete === true ? finiteNumber(execution.executionResidualCashPct) : null,
      residualCashBase: execution?.complete === true ? finiteNumber(execution.executionResidualCashBase) : null,
      baseCurrency: typeof execution?.baseCurrency === 'string' ? execution.baseCurrency : null,
    },
  };
}

function allocationSentence(facts, locale) {
  const allocation = facts.allocation.target;
  if (ALLOCATION_KEYS.some((key) => allocation[key] === null)) {
    return locale === 'en'
      ? 'The proposed target allocation is not fully available.'
      : 'L’allocazione obiettivo proposta non è completamente disponibile.';
  }
  const pct = (key) => formatPct(allocation[key], locale);
  return locale === 'en'
    ? `Proposed target allocation: ${pct('equities')}% equities, ${pct('bonds')}% bonds, ${pct(
        'commodities'
      )}% commodities and ${pct('cash')}% monetary component.`
    : `Allocazione obiettivo proposta: ${pct('equities')}% azioni, ${pct('bonds')}% obbligazioni, ${pct(
        'commodities'
      )}% materie prime e ${pct('cash')}% componente monetaria.`;
}

function countSentence(facts, locale) {
  const { beforeCount, targetCount, executedCount } = facts.holdings;
  if (targetCount === null) return '';
  let text;
  if (beforeCount === null) {
    text =
      locale === 'en'
        ? `Instruments with a positive target weight: ${targetCount}.`
        : `Strumenti con peso obiettivo positivo: ${targetCount}.`;
  } else {
    text =
      locale === 'en'
        ? `Instruments with a positive weight: ${beforeCount} in the baseline and ${targetCount} in the proposal.`
        : `Strumenti con peso positivo: ${beforeCount} nella composizione iniziale e ${targetCount} nella proposta.`;
  }
  if (executedCount !== null && executedCount !== targetCount) {
    text +=
      locale === 'en'
        ? ` Instruments with purchasable shares: ${executedCount}.`
        : ` Strumenti con quote effettivamente acquistabili: ${executedCount}.`;
  }
  return text;
}

// These fields are limited to prospective qualitative cautions. Structural facts
// never depend on matching model prose; summary, strategy and strengths are rebuilt.
// This conservative boundary is not a general verifier of financial reasoning.
function qualitativeCautionReason(text) {
  if (typeof text !== 'string' || !text.trim()) return 'invalid_text';
  if (/[\d%€£$]/.test(text)) return 'numeric_claim';
  const words = text.toLowerCase().match(/[a-zà-öø-ÿ]+/g) || [];
  const contains = (prefixes) => words.some((word) => prefixes.some((prefix) => word.startsWith(prefix)));
  if (contains(['profil', 'prud', 'bilanciat', 'dinamic', 'aggressiv', 'conservative', 'balanced', 'dynamic']))
    return 'profile_claim';
  if (
    contains([
      'peso',
      'pesi',
      'weight',
      'alloc',
      'strument',
      'instrument',
      'holding',
      'posizion',
      'position',
      'composizion',
      'composition',
      'riduc',
      'ridott',
      'riduz',
      'aument',
      'increment',
      'reduc',
      'increas',
      'aggiun',
      'rimuov',
      'rimoss',
      'remov',
      'elimin',
      'sostitui',
      'replac',
      'mantien',
      'manten',
      'unchanged',
      'invariat',
    ])
  )
    return 'structural_claim';
  if (
    contains([
      'tass',
      'rate',
      'inflazion',
      'inflation',
      'reale',
      'reali',
      'nominal',
      'domicil',
      'hedg',
      'copert',
      'garant',
      'guarantee',
      'assicur',
      'protect',
      'protezion',
    ])
  )
    return 'unsupported_financial_fact';
  if (
    !contains([
      'monitor',
      'controll',
      'verific',
      'valutar',
      'rived',
      'review',
      'consider',
      'potreb',
      'poss',
      'può',
      'may',
      'might',
      'could',
      'can',
    ])
  )
    return 'not_prospective_caution';
  return null;
}

function buildRebalanceNarrativeGuidance(facts, locale) {
  const { before, target } = facts.allocation;
  const { changes, beforeCount, targetCount, comparisonAvailable } = facts.holdings;
  const strengths = [];
  const watchouts = [];
  const warnings = [];
  const rules = [];
  const text = (it, en) => (locale === 'en' ? en : it);
  const add = (field, rule, it, en) => {
    field.push(text(it, en));
    rules.push(rule);
  };
  if (before.equities !== null && target.equities !== null && target.equities < before.equities) {
    add(
      strengths,
      'equity_weight_reduced',
      'Una quota minore del capitale è destinata alla componente azionaria rispetto alla composizione iniziale.',
      'A smaller share of capital is allocated to equities than in the initial composition.'
    );
    add(
      watchouts,
      'equity_reduction_tradeoff',
      'La minore quota azionaria può limitare la partecipazione ai rialzi delle azioni; non dimostra una perdita massima inferiore.',
      'The smaller equity allocation can limit participation in equity market gains; it does not establish a lower maximum loss.'
    );
  } else if (before.equities !== null && target.equities !== null && target.equities > before.equities) {
    add(
      strengths,
      'equity_weight_increased',
      'Una quota maggiore del capitale è destinata a partecipare all’andamento dei mercati azionari.',
      'A larger share of capital is allocated to participation in equity market performance.'
    );
    add(
      watchouts,
      'equity_increase_tradeoff',
      'La maggiore quota azionaria espone più capitale alle oscillazioni delle azioni e non assicura rendimenti superiori.',
      'The larger equity allocation exposes more capital to equity fluctuations and does not ensure higher returns.'
    );
  }
  const sameMix = ALLOCATION_KEYS.every(
    (key) => before[key] !== null && target[key] !== null && Math.abs(before[key] - target[key]) < 0.000001
  );
  const holdingsChanged = comparisonAvailable && changes.some((row) => row.change !== 'unchanged');
  if (sameMix && holdingsChanged) {
    add(
      strengths,
      'changed_holdings_same_mix',
      'Le modifiche agli strumenti mantengono la ripartizione obiettivo tra le classi di attività.',
      'The changes to instruments preserve the target allocation across asset classes.'
    );
    add(
      watchouts,
      'same_mix_not_same_risk',
      'Pesi per classe invariati non significano rischio invariato: confrontare caratteristiche, costi ed esposizioni dei veicoli.',
      'Unchanged asset-class weights do not mean unchanged risk: compare the vehicles’ characteristics, costs and exposures.'
    );
  }
  if (target.bonds > 0) {
    add(
      watchouts,
      'bond_risks_remain',
      'La componente obbligazionaria può risentire dei movimenti dei tassi e del rischio di credito; il suo peso non misura la sensibilità ai tassi.',
      'The bond component can be affected by interest-rate movements and credit risk; its weight does not measure interest-rate sensitivity.'
    );
  }
  if (target.cash > 0) {
    add(
      strengths,
      'dedicated_monetary_allocation',
      'Una parte del capitale ha un obiettivo monetario distinto dalle quote destinate alle altre classi di attività.',
      'Part of the capital has a monetary allocation target distinct from the amounts assigned to other asset classes.'
    );
    add(
      watchouts,
      'monetary_investment_not_free_cash',
      'L’investito in strumenti monetari non è cassa libera: per un prelievo contano anche valore di realizzo e tempi di vendita e regolamento.',
      'Money invested in monetary instruments is not free cash: withdrawals also depend on sale value and trading and settlement times.'
    );
  }
  if (beforeCount !== null && targetCount !== null && targetCount > beforeCount) {
    add(
      watchouts,
      'more_instruments_not_lookthrough_diversification',
      'Più strumenti non dimostrano maggiore diversificazione degli investimenti sottostanti: verificare le sovrapposizioni.',
      'More instruments do not establish greater diversification of underlying investments: check for overlaps.'
    );
  }
  if (facts.profile.available && facts.profile.maxEquityPct !== null) {
    const cap = formatPct(facts.profile.maxEquityPct, locale);
    add(
      warnings,
      'ordinary_profile_cap_not_loss_guarantee',
      `Il limite azionario ordinario del profilo è ${cap}%; non è una garanzia sulla perdita massima del portafoglio.`,
      `The profile’s ordinary equity limit is ${cap}%; it is not a guarantee of the portfolio’s maximum loss.`
    );
  }
  return { strengths, watchouts, warnings, rules };
}

function synchronizeRebalanceProposalNarrative(proposal, options = {}) {
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) return proposal;
  const locale = options.contentLocale === 'en' ? 'en' : 'it';
  const sourceContentLocale = Object.prototype.hasOwnProperty.call(options, 'sourceContentLocale')
    ? options.sourceContentLocale
    : proposal.narrativeNormalization?.contentLocale;
  const incompleteExecutionWarnings = {
    it: 'Importi e quantità di alcuni strumenti non sono ancora verificati.',
    en: 'Amounts and quantities for some investments have not yet been verified.',
  };
  const facts = buildRebalanceNarrativeFacts(proposal, options);
  const guidance = buildRebalanceNarrativeGuidance(facts, locale);
  const previousLanguageGuidance = buildRebalanceNarrativeGuidance(facts, locale === 'en' ? 'it' : 'en');
  const regeneratedCautions = {
    warnings: new Set([...guidance.warnings, ...previousLanguageGuidance.warnings]),
    future_watchouts: new Set([...guidance.watchouts, ...previousLanguageGuidance.watchouts]),
  };
  const sourceLanguageIssue =
    sourceContentLocale === 'it' || sourceContentLocale === 'en' ? 'source_language_changed' : 'source_language_unknown';
  const replaced = ['summary_en', 'strategy_en', 'strengths'].filter((field) => proposal[field] !== undefined);
  const omitted = [];
  const trustedWarnings = new Set(Array.isArray(options.trustedWarnings) ? options.trustedWarnings : []);
  const keepCautions = (field) => [
    ...new Set(
      (Array.isArray(proposal[field]) ? proposal[field] : []).filter((item) => {
        // This server-owned warning is rebuilt once from current execution state,
        // including when a saved proposal is reopened in another language.
        if (field === 'warnings' && Object.values(incompleteExecutionWarnings).includes(item)) return false;
        if (regeneratedCautions[field].has(item)) return false;
        if (field === 'warnings' && typeof item === 'string' && trustedWarnings.has(item)) return true;
        if (field === 'future_watchouts' && sourceContentLocale !== locale) {
          omitted.push({ field, text: item, reason: sourceLanguageIssue });
          return false;
        }
        const reason = qualitativeCautionReason(item);
        if (reason) omitted.push({ field, text: item, reason });
        return !reason;
      })
    ),
  ];
  const count = countSentence(facts, locale);
  // The composition and comparison cards already contain individual trades and
  // execution figures. Keep those verified details in narrativeFacts, not prose.
  const canonical = new Set([...guidance.strengths, ...guidance.watchouts]);
  const preservedStrategy = splitNarrativeSentences(proposal.strategy_en).filter((sentence) => {
    if (sourceContentLocale !== locale) {
      omitted.push({
        field: 'strategy_en',
        text: sentence,
        reason: sourceLanguageIssue,
      });
      return false;
    }
    if (canonical.has(sentence)) return true;
    if (
      sentence.split(/\s+/).length < 4 ||
      /\b(?:portfolioInput|investorDefaults|narrativeFacts|cashExecution|look-through|coverage|audit|ISIN)\b/i.test(sentence)
    ) {
      omitted.push({ field: 'strategy_en', text: sentence, reason: 'non_client_copy' });
      return false;
    }
    const reason = qualitativeCautionReason(sentence);
    if (!reason) return true;
    omitted.push({ field: 'strategy_en', text: sentence, reason });
    return false;
  });
  const strategy = preservedStrategy.length
    ? preservedStrategy.slice(0, 2)
    : [...guidance.strengths.slice(0, 1), ...guidance.watchouts.slice(0, 1)];
  if (!strategy.length) {
    strategy.push(
      locale === 'en'
        ? 'Review the proposed composition and trading costs before confirming the changes.'
        : 'Valuta la composizione proposta e i costi di negoziazione prima di confermare le modifiche.'
    );
  }
  const watchouts = [...new Set([...guidance.watchouts, ...keepCautions('future_watchouts')])];
  const warnings = [...new Set([...keepCautions('warnings'), ...guidance.warnings])];
  if (proposal.execution?.complete === false) {
    warnings.unshift(incompleteExecutionWarnings[locale]);
  }
  return {
    ...proposal,
    summary_en: [allocationSentence(facts, locale), count].filter(Boolean).join(' '),
    strategy_en: strategy.join(' '),
    strengths: guidance.strengths,
    future_watchouts: watchouts,
    warnings,
    narrativeFacts: facts,
    narrativeNormalization: {
      version: REBALANCE_NARRATIVE_VERSION,
      contentLocale: locale,
      replaced: Object.fromEntries(replaced.map((field) => [field, proposal[field]])),
      omitted,
      guidanceRules: guidance.rules,
    },
  };
}

module.exports = {
  REBALANCE_NARRATIVE_VERSION,
  buildRebalanceNarrativeFacts,
  synchronizeRebalanceProposalNarrative,
};
