// Prompt portfolio: miglioramento di portafoglio importato.

const {
  buildGoalSection,
  buildImportContextSection,
  buildLanguageAndNarrativeRulesSection,
  buildOutputJsonSchemaSection,
  buildOutputStrictnessSection,
  buildProviderDataRulesSection,
  buildRiskAndAllocationRulesSection,
  buildUniverseRulesSection,
  buildWholeShareRulesSection,
  normalizePortfolioPromptInput,
} = require('./sections');
const { buildRiskUsageIntensityGuide } = require('./riskUsageIntensityGuide');
const { buildClientRiskProfilePromptBlock, getRiskProfileForPrompt } = require('./clientRiskProfileBlock');

function buildImportBaselineUniverseRulesSection() {
  return `Regole import improved:
- Il portafoglio importato e' una baseline diagnostica, non l'universo ammesso per la proposta finale.
- Le holdings importate possono contenere ISIN fuori universo investibile.
- Le holdings importate fuori universo possono essere analizzate, citate e usate per spiegare cosa viene sostituito.
- La proposta finale deve usare solo strumenti presenti nell'universo candidato.
- Mantieni una holding importata solo se il suo ISIN e' presente anche nell'universo candidato.
- Se una holding importata e' fuori universo candidato, sostituiscila con un'alternativa coerente disponibile.
- Non dire che una posizione fuori universo e' stata mantenuta se non e' presente nell'universo candidato.

Collegamento tra rischio e portafoglio importato:
- Se il portafoglio importato supera i limiti hard del profilo, la proposta migliorata deve correggerlo.
- Se il portafoglio importato e' troppo concentrato, la proposta migliorata deve diversificare.
- Non inserire automaticamente strumenti monetari per il solo profilo di rischio; usali soltanto quando la richiesta specifica del portafoglio lo giustifica.
- Mantieni per impostazione predefinita una posizione importata compatibile.
- Riducila o sostituiscila solo quando lo richiedono l'universo candidato, un vincolo hard di costruzione, una sovrapposizione rilevante o una richiesta esplicita dell'utente.
- Non sostituire una posizione importata compatibile soltanto perche' un'alternativa simile ha rank migliore o un'etichetta piu ampia.
- Se una posizione importata non e' compatibile con profilo o universo, deve essere ridotta o sostituita.`;
}

function getPromptUniverseRows(universe) {
  if (Array.isArray(universe)) return universe;
  return Array.isArray(universe?.candidates) ? universe.candidates : [];
}

function buildImportRetentionFactsSection({
  existingPortfolio,
  universe,
  requestedChanges,
  portfolioInput,
  investorDefaults,
  holdingRange,
}) {
  const candidateByIsin = new Map(
    getPromptUniverseRows(universe)
      .map((candidate) => [
        String(candidate?.i || candidate?.isin || '')
          .trim()
          .toUpperCase(),
        candidate,
      ])
      .filter(([isin]) => Boolean(isin))
  );
  const importedHoldings = (Array.isArray(existingPortfolio?.holdings) ? existingPortfolio.holdings : [])
    .map((holding) => ({
      isin: String(holding?.isin || '')
        .trim()
        .toUpperCase(),
      name: typeof holding?.name === 'string' && holding.name.trim() ? holding.name.trim() : null,
    }))
    .filter((holding) => holding.isin);
  const eligibleImportedHoldings = importedHoldings.filter((holding) => candidateByIsin.has(holding.isin));
  const unavailableImportedHoldings = importedHoldings.filter((holding) => !candidateByIsin.has(holding.isin));
  const explicitRequestedChanges =
    requestedChanges && typeof requestedChanges === 'object' && Object.keys(requestedChanges).length ? requestedChanges : {};
  const explicitlyReplacedIsins = new Set(
    (Array.isArray(explicitRequestedChanges.replaceIsins) ? explicitRequestedChanges.replaceIsins : [])
      .map((value) =>
        String(value?.isin || value || '')
          .trim()
          .toUpperCase()
      )
      .filter(Boolean)
  );
  (Array.isArray(explicitRequestedChanges.isinConstraints) ? explicitRequestedChanges.isinConstraints : []).forEach(
    (constraint) => {
      if (
        String(constraint?.action || '')
          .trim()
          .toLowerCase() !== 'replace'
      )
        return;
      const isin = String(constraint?.isin || constraint?.i || '')
        .trim()
        .toUpperCase();
      if (isin) explicitlyReplacedIsins.add(isin);
    }
  );
  const riskProfile = investorDefaults?.riskProfile || investorDefaults?.result || {};
  const strategicCashAllowed = riskProfile?.liquidityPolicy?.strategicCashAllowed !== false;
  const allEquity = portfolioInput?.riskUsage === 'all_equity';
  const permittedOmissions = [];
  const retainableHoldings = eligibleImportedHoldings.filter((holding) => {
    const candidate = candidateByIsin.get(holding.isin) || {};
    const kind = String(candidate?.k || candidate?.kind || '')
      .trim()
      .toUpperCase();
    const assetClass = String(candidate?.ac || candidate?.assetClass || '')
      .trim()
      .toLowerCase();
    const cashLike = kind === 'ETF_MM' || assetClass === 'cash';
    const equity = kind === 'ETF_EQ' || kind === 'STOCK' || assetClass === 'equity';
    let reason = null;
    if (explicitlyReplacedIsins.has(holding.isin)) reason = 'the user explicitly requested its replacement';
    else if (!strategicCashAllowed && cashLike) reason = 'the request-level liquidity policy does not allow strategic cash';
    else if (allEquity && !equity) reason = 'the user explicitly selected an all-equity portfolio';
    if (reason) {
      permittedOmissions.push({ ...holding, reason });
      return false;
    }
    return true;
  });
  const maximumHoldingCount = Number(String(holdingRange || '').split('..')[1]);
  const minimumRequiredWeight = retainableHoldings.reduce((sum, holding) => {
    const minimumWeight = Number(candidateByIsin.get(holding.isin)?.mw);
    return sum + (Number.isFinite(minimumWeight) && minimumWeight > 0 ? minimumWeight : 1);
  }, 0);
  const mandatoryImportedHoldings =
    (!Number.isFinite(maximumHoldingCount) || retainableHoldings.length <= maximumHoldingCount) &&
    minimumRequiredWeight <= 100
      ? retainableHoldings
      : [];

  return `Deterministic import retention facts:
- imported holdings present in the final candidate universe: ${JSON.stringify(eligibleImportedHoldings)}
- imported holdings absent from the final candidate universe: ${JSON.stringify(unavailableImportedHoldings)}
- explicit changes requested by the user: ${JSON.stringify(explicitRequestedChanges)}
- imported holdings that MUST remain in the final proposal when this list is non-empty: ${JSON.stringify(
    mandatoryImportedHoldings
  )}
- present imported holdings with a supplied reason that permits omission: ${JSON.stringify(permittedOmissions)}
- A holding listed as present is technically available for the final proposal: never describe it as invalid, unresolved or outside the candidate universe.
- Every ISIN in the MUST-remain list must appear in holdings[]. Reduce its weight when needed, but do not replace or remove it.
- If you omit a holding from the permitted-omission list, use its supplied reason rather than inventing a different one.
- The retention rules below are mandatory. Keep each present imported holding by default. If you omit one, the actual supplied data must show a hard construction constraint, material overlap or explicit user request that requires the omission.
- Before returning JSON, compare the final ISINs with the present imported holdings. If one was omitted without one of those supplied reasons, restore the same ISIN and adjust its weight instead.
- A different quote currency does not make a present holding technically ineligible unless the final candidate universe actually excluded it.
- A generic claim that another instrument is broader, simpler or more diversified is not, by itself, a sufficient reason to replace a present imported holding.
- Apply explicit keep, add, reduce, replace and exclude instructions exactly, and state the most important user-requested removal in strategy_en.`;
}

function buildImportYieldAndCurrencyRulesSection() {
  return `Yield & currency preferences:
- Try to respect yieldPreference only when portfolioInput explicitly asks for distribution/distributing or accumulation/accumulating.
- Add a distribution/accumulation warning only if the user explicitly expressed that preference and it is not verifiable or not fully respected.
- If portfolioInput.yieldPreference is missing, auto, dont_know, unknown or otherwise not specified, do not generate warnings, operational notes, or attention phrases only for this reason.
- If portfolioInput does not contain yieldPreference, treat it as not specified.
- Prefer instruments coherent with baseCurrency where reasonable.
- priceCcy and quote currency describe where an instrument is traded; they do not by themselves prove its underlying economic currency exposure.
- Mention actual FX risk only when explicit hedge or underlying-exposure evidence is available. Otherwise describe only the quote currency.
- If currencyHedge is "none", do NOT force hedged variants just to match baseCurrency; describe verified unhedged exposure without guessing.`;
}

function buildImportLanguageRulesSection({ normalizedContentLocale, targetLanguageName }) {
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

  return `${buildImportYieldAndCurrencyRulesSection()}

Client-facing import language:
- Use clear, concrete language for an end user and avoid unexplained financial jargon.
- When referring to an imported instrument, use only the name, symbol or ISIN provided in existingImportedPortfolio.
- Never invent, rename or hardcode an instrument that is not present in the supplied data.
- Explain plainly what was maintained, what changed and the reason for the change.

${responseRules}`;
}

function buildImportProposalNarrativeRulesSection({ targetLanguageName }) {
  return `Imported proposal narrative rules (MUST follow):
- summary_en must contain 1-2 short sentences in plain ${targetLanguageName}.
- strategy_en is the client-facing explanation shown above the portfolio and must be one paragraph of at most 3 short sentences in plain ${targetLanguageName}.
- Across those sentences, state: the main difference between the imported and proposed portfolios using actual allocation or holding data; why that change fits the client's calculated profile, objective or stated constraints; and what was preserved.
- Mention a preserved imported instrument only when the same ISIN is present in the final proposal. Otherwise describe only a preserved portfolio characteristic that is supported by the data.
- If there is no material allocation change, say so plainly and describe the main holding-level change instead.
- If one or more imported holdings are removed, identify the most important removal or replacement and its concrete reason in strategy_en.
- Never claim that a present imported holding fails technical eligibility, validation or universe checks; the deterministic retention facts are authoritative.
- Do not repeat the full diagnosis, list every modification, promise better returns, or call the proposal objectively better. Describe it as better aligned only when the supplied profile, objective or constraints support that statement.
- Keep warnings and secondary details in future_watchouts or warnings rather than expanding strategy_en.
- Never mention internal field names, dataset keys or codes in client-facing text.
- Use only information supplied in the prompt and follow the client-facing import language and FX rules above.`;
}

/**
 * Prompt usato da POST /api/v1/portfolio/import/accept con mode "unmatt_improved".
 * Scenario: miglioramento di un portafoglio importato e gia diagnosticato.
 * Richiede lo stesso JSON proposal del generate prompt.
 * Non usa String.replace sul prompt generate e non modifica enrichment/fallback.
 */
function portfolioImportPrompt({
  portfolioInput,
  existingPortfolio,
  diagnostics,
  investorDefaults,
  universe,
  macro,
  contentLocale,
  requestedChanges,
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
        'Start from the imported portfolio and create an improved, simple proposal using ONLY the provided universe (ETFs, stocks, bonds, ETC if available).',
      holdingInstruction,
    }),
    [buildUniverseRulesSection(safePortfolioInput), buildWholeShareRulesSection()].join('\n'),
    buildOutputStrictnessSection(),
    buildImportLanguageRulesSection({
      normalizedContentLocale,
      targetLanguageName,
    }),
    buildProviderDataRulesSection({ safeMacro }),
    buildClientRiskProfilePromptBlock(safeInvestorDefaults, safePortfolioInput),
    buildImportBaselineUniverseRulesSection(),
    buildImportRetentionFactsSection({
      existingPortfolio,
      universe: safeUniverse,
      requestedChanges,
      portfolioInput: safePortfolioInput,
      investorDefaults: safeInvestorDefaults,
      holdingRange,
    }),
    buildImportContextSection({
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
    buildImportProposalNarrativeRulesSection({
      targetLanguageName,
    }),
    buildOutputJsonSchemaSection({ holdingRange }),
  ]
    .join('\n\n')
    .trim();
}

module.exports = { portfolioImportPrompt };
