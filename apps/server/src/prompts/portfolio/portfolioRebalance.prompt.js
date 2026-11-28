// Prompt portfolio: rebalance e adaptation guidata.

const {
  buildGoalSection,
  buildLanguageAndNarrativeRulesSection,
  buildOutputJsonSchemaSection,
  buildOutputStrictnessSection,
  buildProviderDataRulesSection,
  buildRebalanceAppendixSection,
  buildRebalanceContextSection,
  buildRiskAndAllocationRulesSection,
  buildUniverseRulesSection,
  buildWholeShareRulesSection,
  normalizePortfolioPromptInput,
} = require('./sections');
const { buildRiskUsageIntensityGuide } = require('./riskUsageIntensityGuide');
const { buildClientRiskProfilePromptBlock, getRiskProfileForPrompt } = require('./clientRiskProfileBlock');

function buildRebalanceBaselineUniverseRulesSection() {
  return `Regole rebalance:
- Il portafoglio corrente e' una baseline diagnostica, non un vincolo rigido.
- La proposta finale deve usare solo strumenti presenti nell'universo candidato.
- Mantieni una posizione corrente solo se compatibile con profilo, orizzonte e universo candidato.
- Se una posizione corrente supera i limiti del profilo, deve essere ridotta o sostituita.
- Se il portafoglio corrente e' troppo concentrato, la proposta deve diversificare.
- Non inserire automaticamente strumenti monetari per il solo profilo di rischio; usali soltanto quando la richiesta specifica del portafoglio lo giustifica.`;
}

function buildRebalanceYieldAndCurrencyRulesSection() {
  return `Yield & currency preferences:
- Try to respect yieldPreference only when portfolioInput explicitly asks for distribution/distributing or accumulation/accumulating.
- Add a distribution/accumulation warning only if the user explicitly expressed that preference and it is not verifiable or not fully respected.
- If portfolioInput.yieldPreference is missing, auto, dont_know, unknown or otherwise not specified, do not generate warnings, operational notes, or attention phrases only for this reason.
- If portfolioInput does not contain yieldPreference, treat it as not specified.
- Prefer baseCurrency exposure where reasonable; if there is material non-base currency exposure, add a short FX warning.
- If currencyHedge is "none", do NOT force hedged variants just to match baseCurrency; warn about FX instead.`;
}

function buildRebalanceLanguageRulesSection({ normalizedContentLocale, targetLanguageName }) {
  const baseLanguageRules = buildLanguageAndNarrativeRulesSection({
    normalizedContentLocale,
    targetLanguageName,
    allocationAnchorLine: '',
    portfolioOriginLine: '',
    finalAllocationRules: '',
    includeNarrative: false,
  });
  const responseRulesMarker = 'Response language rules (MUST follow):';
  const responseRulesStart = baseLanguageRules.indexOf(responseRulesMarker);
  const responseRules = responseRulesStart >= 0 ? baseLanguageRules.slice(responseRulesStart) : baseLanguageRules;

  return `${buildRebalanceYieldAndCurrencyRulesSection()}

${responseRules}`;
}

function buildRebalancePortfolioInputPriorityRulesSection(safePortfolioInput) {
  const objective =
    safePortfolioInput && typeof safePortfolioInput.objective === 'string' && safePortfolioInput.objective.trim()
      ? `- Objective disponibile nel portfolioInput: ${safePortfolioInput.objective.trim()}.`
      : '';

  return `Priorita input rebalance:
- portfolioInput descrive la richiesta specifica del rebalance.
- Usare portfolioInput.horizonBucket per la narrativa e per la costruzione quando presente.
${objective}`.trim();
}

/**
 * Prompt usato da POST /api/v1/portfolio/rebalance/suggest.
 * Scenario: rebalance o adaptation guidata del portafoglio salvato.
 * Richiede output JSON proposal compatibile con draft/apply flow.
 * Rispetta keep/exclude/add constraints; non usa String.replace sul generate prompt.
 */
function portfolioRebalancePrompt({
  portfolioInput,
  existingPortfolio,
  diagnostics,
  investorDefaults,
  universe,
  macro,
  contentLocale,
  rebalanceContext,
}) {
  const {
    safePortfolioInput,
    safeInvestorDefaults,
    safeUniverse,
    safeMacro,
    normalizedContentLocale,
    targetLanguageName,
    holdingRange,
    holdingInstruction,
    compactGuidance,
  } = normalizePortfolioPromptInput({ portfolioInput, investorDefaults, universe, macro, contentLocale });

  return [
    'You are a portfolio constructor.',
    buildGoalSection({
      goalLine:
        "Start from the user's current saved portfolio and create an improved, simple rebalanced proposal using ONLY the provided universe (ETFs, stocks, bonds, ETC if available).",
      holdingInstruction,
    }),
    [buildUniverseRulesSection(safePortfolioInput), buildWholeShareRulesSection()].join('\n'),
    buildOutputStrictnessSection(),
    buildRebalanceLanguageRulesSection({
      normalizedContentLocale,
      targetLanguageName,
    }),
    buildProviderDataRulesSection({ safeMacro }),
    buildClientRiskProfilePromptBlock(safeInvestorDefaults, safePortfolioInput),
    buildRebalanceBaselineUniverseRulesSection(),
    buildRebalanceContextSection({
      existingPortfolio,
      diagnostics,
      safeInvestorDefaults,
      safePortfolioInput,
      safeUniverse,
      safeAggregateBudgets: safeUniverse && typeof safeUniverse === 'object' ? safeUniverse.aggregateBudgets || {} : {},
      compactGuidance,
    }),
    buildRiskUsageIntensityGuide(safePortfolioInput, getRiskProfileForPrompt(safeInvestorDefaults), {
      variant: 'import_rebalance',
    }),
    buildRiskAndAllocationRulesSection(),
    buildRebalancePortfolioInputPriorityRulesSection(safePortfolioInput),
    buildLanguageAndNarrativeRulesSection({
      normalizedContentLocale,
      targetLanguageName,
      allocationAnchorLine: '2) What was kept from the current portfolio and what was changed in the rebalanced proposal.',
      portfolioOriginLine:
        '- Include the analysis-and-rebalance sentence only when changes are material; if changes are light, describe it as a small maintenance rebalance in neutral language.',
      finalAllocationRules: [
        '- Do not describe the final allocation as user-indicated or user-selected; describe it as the final rebalanced allocation built from the current portfolio.',
        '- Prefer neutral third-person wording in the requested output language; avoid first-person narration.',
        '- Keep wording fully consistent with the requested output language; avoid mixed-language fillers or borrowed words inside otherwise localized text.',
      ].join('\n'),
      includeLanguage: false,
      usePortfolioInputHorizon: true,
    }),
    buildRebalanceAppendixSection(rebalanceContext),
    buildOutputJsonSchemaSection({ holdingRange }),
  ]
    .join('\n\n')
    .trim();
}

module.exports = { portfolioRebalancePrompt };
