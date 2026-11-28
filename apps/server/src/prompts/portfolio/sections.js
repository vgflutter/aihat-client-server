// Sezioni condivise dei prompt portfolio. Non chiamano provider, Mongo o servizi esterni.

const { getPortfolioHoldingRangeForInput } = require('../../utils/portfolioHoldingRange');

function stringifyObject(value) {
  return JSON.stringify(value && typeof value === 'object' ? value : {});
}

function stringifyArray(value) {
  return JSON.stringify(Array.isArray(value) ? value : []);
}

const LEGACY_SINGLE_ASSET_CAP_PATTERNS = [
  /(?:,\s*|;\s*|\s+e\s+)?[^,;.!?]*(?:singol[oa]\s+(?:asset|strumento))[^,;.!?]*\d+(?:[.,]\d+)?\s*%/gi,
  /(?:,\s*|;\s*|\s+and\s+)?[^,;.!?]*\d+(?:[.,]\d+)?\s*%[^,;.!?]*(?:single[-\s]+(?:asset|instrument))/gi,
  /(?:,\s*|;\s*|\s+and\s+)?[^,;.!?]*(?:single[-\s]+(?:asset|instrument))[^,;.!?]*\d+(?:[.,]\d+)?\s*%/gi,
];

const LEGACY_LIQUIDITY_FLOOR_PATTERNS = [
  /(?:,\s*|;\s*|\s+e\s+)?[^,;.!?]*liquidit[aà][^,;.!?]*minim[^,;.!?]*\d+(?:[.,]\d+)?\s*%/gi,
  /(?:,\s*|;\s*|\s+and\s+)?[^,;.!?]*minimum[^,;.!?]*(?:cash|liquidity)[^,;.!?]*\d+(?:[.,]\d+)?\s*%/gi,
  /(?:,\s*|;\s*|\s+and\s+)?[^,;.!?]*(?:cash|liquidity)[^,;.!?]*minimum[^,;.!?]*\d+(?:[.,]\d+)?\s*%/gi,
];

function sanitizeRiskProfilePortfolioPromptText(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';

  const sanitized = [...LEGACY_SINGLE_ASSET_CAP_PATTERNS, ...LEGACY_LIQUIDITY_FLOOR_PATTERNS]
    .reduce((text, pattern) => text.replace(pattern, ''), raw)
    .replace(/\s+([,;.!?])/g, '$1')
    .replace(/(^|\s)[,;](?=\s|$)/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return /^[,;:.!?\s-]*$/.test(sanitized) ? '' : sanitized;
}

function omitLegacyImportRebalanceContextFields(portfolioInput, investorDefaults) {
  const portfolioInputForPrompt = Object.fromEntries(
    Object.entries(portfolioInput && typeof portfolioInput === 'object' ? portfolioInput : {}).filter(
      ([key]) => key !== 'risk'
    )
  );
  const investorDefaultsWithoutLegacyHorizon = Object.fromEntries(
    Object.entries(investorDefaults && typeof investorDefaults === 'object' ? investorDefaults : {}).filter(
      ([key]) => key !== 'horizonYears'
    )
  );
  const investorDefaultsForPrompt = Object.fromEntries(
    Object.entries(investorDefaultsWithoutLegacyHorizon).map(([key, value]) => {
      if (!['result', 'riskProfile'].includes(key) || !value || typeof value !== 'object' || Array.isArray(value)) {
        return [key, value];
      }
      const canonicalValue = { ...value };
      if (Object.prototype.hasOwnProperty.call(canonicalValue, 'portfolioPromptText')) {
        const sanitizedPortfolioPromptText = sanitizeRiskProfilePortfolioPromptText(canonicalValue.portfolioPromptText);
        if (sanitizedPortfolioPromptText) {
          canonicalValue.portfolioPromptText = sanitizedPortfolioPromptText;
        } else {
          delete canonicalValue.portfolioPromptText;
        }
      }
      const policy = value.constructionPolicy;
      if (!policy || typeof policy !== 'object') return [key, canonicalValue];
      const rawLimits = policy.limits && typeof policy.limits === 'object' ? policy.limits : {};
      const limits = Object.fromEntries(
        Object.entries(rawLimits).filter(([field]) => !['minLiquidityPct', 'maxSingleAssetPct'].includes(field))
      );
      return [key, { ...canonicalValue, constructionPolicy: { ...policy, limits } }];
    })
  );
  return { portfolioInputForPrompt, investorDefaultsForPrompt };
}

function getPortfolioHoldingInstruction(portfolioInput) {
  const range = getPortfolioHoldingRangeForInput(portfolioInput);
  return `Produce ${range.label} holdings with integer weights summing to 100.`;
}

function getCompactPortfolioGuidance(portfolioInput) {
  const range = getPortfolioHoldingRangeForInput(portfolioInput);
  const amount = Number(portfolioInput?.amount);

  if (range.mode === 'large' || !Number.isFinite(amount)) return '';

  return `
Low-capital construction mode (MUST follow):
- portfolioInput.amount is ${Number(amount.toFixed(2))}; build a compact portfolio with ${range.label} holdings, not 6 to 12.
- Feasibility with whole units is more important than exact asset-class granularity.
- Prefer broad diversified instruments from the universe over many narrow slices.
- Avoid small satellite positions that are unlikely to buy at least one whole unit after pricing and FX conversion.
- Respect the candidate-specific mw minimum, cap maximum and aggregate budgetGroup limits.
- If a requested allocation would require too many instruments for this amount, keep the strategic direction but use fewer, broader holdings within the allowed range.
`.trim();
}

function normalizePortfolioPromptInput({ portfolioInput, setup, investorDefaults, universe, macro, contentLocale } = {}) {
  let safePortfolioInput = {};
  if (portfolioInput && typeof portfolioInput === 'object') {
    safePortfolioInput = portfolioInput;
  } else if (setup && typeof setup === 'object') {
    safePortfolioInput = setup;
  }
  const normalizedContentLocale = contentLocale === 'en' ? 'en' : 'it';

  let safeUniverse = [];
  if (Array.isArray(universe)) {
    safeUniverse = universe;
  } else if (universe && typeof universe === 'object') {
    safeUniverse = universe;
  }

  return {
    safePortfolioInput,
    safeInvestorDefaults: investorDefaults && typeof investorDefaults === 'object' ? investorDefaults : {},
    safeUniverse,
    safeMacro: typeof macro === 'string' ? macro : '',
    normalizedContentLocale,
    targetLanguageName: normalizedContentLocale === 'en' ? 'English' : 'Italian',
    holdingRange: getPortfolioHoldingRangeForInput(safePortfolioInput),
    holdingInstruction: getPortfolioHoldingInstruction(safePortfolioInput),
    compactGuidance: getCompactPortfolioGuidance(safePortfolioInput),
  };
}

function buildGoalSection({ goalLine, holdingInstruction }) {
  return `Goal:
- ${goalLine}
- Output ONLY valid JSON (double quotes). No markdown. No extra text.
- ${holdingInstruction}`;
}

function buildSameCategoryRankPreferenceRule() {
  return 'Tra strumenti della stessa categoria, preferisci il rank più basso, salvo che una richiesta esplicita dell’utente, una holding da mantenere, la copertura valutaria, la preferenza di distribuzione o la fattibilità operativa giustifichino un’alternativa.';
}

function buildShortHorizonMaturityPreferenceRule(portfolioInput) {
  if (portfolioInput?.horizonBucket !== 'lt_12m') return '';

  return 'Con un orizzonte inferiore a 12 mesi, tra strumenti difensivi comparabili e coerenti con valuta base e copertura valutaria, quando la scadenza è esplicitamente indicata nel nome: per protezione del capitale, parcheggio liquidità o prelievi certi/probabili preferisci la più breve prima di rank e fee; negli altri casi bilanciala con preferenze esplicite di reddito e distribuzione. Non inferire scadenze non indicate.';
}

function buildEquivalentCoreAlternativeRule() {
  return 'Core holdings sharing the same budgetGroup are implementation alternatives: normally select one, and do not split a target weight across equivalent alternatives unless an explicit keep/add request, currency/yield preference or whole-share feasibility requires it.';
}

function buildEquityArchitectureRulesSection(candidateUniverse) {
  const architecture =
    candidateUniverse && typeof candidateUniverse === 'object' && typeof candidateUniverse.architecture === 'string'
      ? candidateUniverse.architecture
      : 'none';
  const requirements =
    candidateUniverse && typeof candidateUniverse === 'object' && Array.isArray(candidateUniverse.architectureRequirements)
      ? candidateUniverse.architectureRequirements
      : [];
  if (!requirements.length) return '';

  return `Selected equity architecture (MUST follow):
- architecture: ${architecture}
- For every category set below, select at least one holding from that set.
- These requirements do not override mw, cap, aggregateBudgets or hard suitability limits.
- requiredCategorySets: ${JSON.stringify(requirements)}`;
}

/**
 * Universe rules: ISIN, allowed instruments, duplicate holdings and stock guardrails.
 */
function buildUniverseRulesSection(portfolioInput) {
  const shortHorizonMaturityPreferenceRule = buildShortHorizonMaturityPreferenceRule(portfolioInput);

  return `Hard rules:
1) Every selected ISIN MUST pass ISO 6166 check-digit validation (Luhn).
   If any selected ISIN fails, you MUST return the exact NO_VALID_ISINS error JSON at the end of this prompt.
2) No duplicate ISINs.
3) holdings weights MUST be integers and sum exactly to 100.
4) asset_allocation values MUST be integers and sum exactly to 100.
5) You MUST pick holdings ONLY from the provided universe:
   - holdings[].isin MUST be one of universe[].i (do not invent ISINs)
   - holdings[].name MUST be universe[].l (short label) for that same ISIN
6) Instruments constraint:
   - If portfolioInput.instruments = "etf_only", use ONLY items where k starts with "ETF_" OR k = "ETC".
   - If portfolioInput.instruments = "etf_plus_bonds", use ONLY items where k starts with "ETF_" OR k = "ETC" OR k = "BOND".
   - If portfolioInput.instruments is "dont_know" or missing, you may choose any relevant instruments from the universe.
7) Candidate concentration policy:
   - Each universe item includes cap, the maximum integer weight for that individual holding.
   - If budgetGroup is present, all selected holdings in that group share the aggregate budget printed with the universe.
   - Respect both the individual cap and the aggregate group budget.
   - ${buildEquivalentCoreAlternativeRule()}
   - If any STOCK is selected, add one future_watchout about idiosyncratic company risk.

Soft product preference:
- ${buildSameCategoryRankPreferenceRule()}${
    shortHorizonMaturityPreferenceRule ? `\n- ${shortHorizonMaturityPreferenceRule}` : ''
  }`;
}

/**
 * Whole-share rules: prompt-only constraints for executable integer weights.
 */
function buildWholeShareRulesSection() {
  return `8) Whole-share execution guardrail:
   - Some universe items include p and mw.
   - p is the approximate cost of one whole unit in the portfolio base currency.
   - mw is the integer minimum portfolio weight needed to buy at least one whole unit.
   - If you select an item with mw, its integer weight MUST be >= mw.
   - Its integer weight MUST also be <= cap.
   - Prefer lower mw items when portfolioInput.amount is small.`;
}

function buildOutputStrictnessSection() {
  return `Output strictness:
- Output MUST match the schema exactly and include ALL keys.
- Do NOT add extra top-level keys beyond the schema below.
- Each holdings[] item MUST contain ONLY: { "isin", "name", "weight" } (no extra fields).
- IMPORTANT: Do NOT include any computed/enrichment fields inside holdings (e.g., symbol, qty, price, calc, metadata). Those are added later by the app if needed.
- Before returning JSON, double-check holdings items contain ONLY: "isin","name","weight". If not, remove extra keys.`;
}

/**
 * Output JSON schema: preserves the proposal shape consumed by existing endpoints.
 */
function buildOutputJsonSchemaSection({ holdingRange }) {
  return `OUTPUT JSON schema (MUST match exactly this schema, include ALL keys):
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

Output constraints:
- holdings count MUST be ${holdingRange.schemaLabel}
- strengths: 1..3 short bullets (<=140 chars each)
- future_watchouts: 1..3 short bullets (<=140 chars each)
- warnings can be empty or non-empty

If you cannot construct a portfolio with checksum-valid ISINs using only the universe:
Return EXACTLY:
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

Return JSON only.`;
}

/**
 * Language/narrative rules: keeps client-facing copy localized while schema keys stay stable.
 */
function buildLanguageAndNarrativeRulesSection({
  normalizedContentLocale,
  targetLanguageName,
  allocationAnchorLine,
  portfolioOriginLine,
  finalAllocationRules,
  includeLanguage = true,
  includeNarrative = true,
  usePortfolioInputHorizon = false,
  createPortfolioRuntime = false,
}) {
  const horizonWordingRule = usePortfolioInputHorizon
    ? '- Use portfolioInput.horizonBucket as the selected horizon range.'
    : '- Mention the horizon range only when explicitly present in portfolioInput.';
  const summaryRule = createPortfolioRuntime
    ? `- Must mention: (a) the final asset_allocation with numbers, (b) horizon if portfolioInput.horizonBucket is present,
  (c) that the portfolio stays within the calculated profile limit, (d) one practical warning (FX/yield class/short horizon/geography), whichever is most relevant.`
    : `- Must mention: (a) risk context; mention horizon only if explicitly provided, (b) the final asset_allocation with numbers,
  (c) whether macro affected construction and any visible tilt with its actual cause, (d) 1 key warning (FX/yield/geos).`;
  const horizonAnchoringRule = usePortfolioInputHorizon
    ? '- Mention horizon only if portfolioInput.horizonBucket is present.'
    : '- Mention horizon only if explicitly present in portfolioInput; otherwise omit horizon.';
  const strategyIntentRule = createPortfolioRuntime
    ? '1) The investor intent in plain English using objective + risk context + horizon when present.'
    : '1) The investor intent in plain English (risk/horizon if known).';

  const languageRules = `Yield & currency preferences:
- Try to respect yieldPreference (accumulation/distribution) when possible.
  If you cannot guarantee share-class type for every holding, still build the portfolio and add this warning:
  "Yield preference not fully guaranteed without a verified universe; verify each selected share class."
- Prefer baseCurrency exposure where reasonable; if there is material non-base currency exposure, add a short FX warning.
- If currencyHedge is "none", do NOT force hedged variants just to match baseCurrency; warn about FX instead.

Response language rules (MUST follow):
- The user's preferred content language is "${normalizedContentLocale}" (${targetLanguageName}).
- Keep the JSON schema keys EXACTLY as requested, including keys named summary_en and strategy_en.
- Even if a key name ends with "_en", write all client-facing text values in ${targetLanguageName}.
- Apply this to summary_en, strategy_en, strengths, future_watchouts, and warnings.
- Do NOT translate the exact NO_VALID_ISINS fallback JSON block at the end of this prompt; that block must remain exactly as written.

Client-facing language rules (MUST follow):
- Never mention internal field names, dataset keys, or codes (e.g., portfolioInput, investorDefaults, universe, k, x).
- Never mention risk buckets like "x=3" or "x<=2". Translate risk differences into plain English (e.g., "higher-volatility sleeve", "more defensive factor").
${horizonWordingRule}
- Across ALL text fields (summary_en, strategy_en, strengths, future_watchouts, warnings), mention the base currency code at most ONCE in total.
- FX wording:
  - Never list specific foreign currencies (e.g., "USD/JPY/EM FX").
  - If baseCurrency is present, you may mention the base currency code ONCE (e.g., "vs EUR"); otherwise say "vs your base currency".
  - Do not guess the base currency; only mention the code if explicitly provided.
  - If currencyHedge is "none", say "unhedged"; do not mention partial hedges unless explicitly requested by the user.`;

  const narrativeRules = `Quality rules for summary_en:
- At most 2 short sentences, plain ${targetLanguageName}; describe the proposal without repeating its rationale.
${summaryRule}
- Avoid generic claims like "well diversified" unless you name a concrete dimension (regions, asset classes, styles/factors, hedged vs unhedged FX).

Quality rules for strengths & future_watchouts:
- Each bullet must include at least one concrete anchor: a dimension (regions, asset classes, styles/factors, hedged vs unhedged FX), a tradeoff, or a condition.
- No duplicates or near-duplicates across strengths and future_watchouts.
- Strengths: what the portfolio is designed to do.
- Watchouts: what could go wrong / what to monitor (conditions), written neutrally.
- Write future_watchouts and warnings as short qualitative cautions, normally at most 3 each. Do not repeat percentages or amounts already shown in the composition. For example, describe the extra volatility of thematic investments without repeating their weight; never omit an important risk merely to shorten the text.

Unified narrative requirement:
- You MUST include "strategy_en" as the client-facing explanation of why this portfolio exists and its main trade-off (normally 40–70 words, no more than 2 short sentences). Include the main trade-off within these two sentences.
- strategy_en MUST be a single paragraph (no line breaks).
- Some screens display summary_en and strategy_en together, others display only strategy_en. Keep strategy_en self-contained but complementary to summary_en; do not repeat lists of weights, positions or amounts already shown in the composition.
- IMPORTANT: strategy_en is client-facing. Do NOT mention internal field names (e.g., portfolioInput.*, investorDefaults.*),
  do NOT quote JSON keys/arrays, and do NOT write "Inputs used:" or similar log-like phrasing.

Anchoring rules for strategy_en (MUST follow):
- ${horizonAnchoringRule}
- Mention manual allocation ONLY if the user provided it.
- Mention an allocation override ONLY if the user provided it and you followed it; otherwise describe your inferred baseline.
- If manual allocation was adjusted, say it was adapted to risk/horizon constraints without calling it a followed override.
- Mention income preference only if incomeNeed/yieldPreference is relevant.
- Mention a macro tilt ONLY if macro context actually caused a visible deviation in the final holdings/asset_allocation.
- Geographic, factor, thematic, commodity or duration/credit tilts caused by user preferences or strategic construction are not automatically macro tilts: describe their actual cause.
- Use "macro-neutral" only when the final portfolio has no visible tilt of any kind; otherwise describe the visible tilts without labeling the whole portfolio macro-neutral.
- Mention "tech" ONLY if the final holdings actually include a tech-tilt instrument (e.g., Nasdaq 100 or a tech theme). Otherwise do not mention it.
- Follow the FX wording rules above (no listing foreign currencies).
- strategy_en MUST cover:
  ${strategyIntentRule}
  ${allocationAnchorLine}
  3) Mention a visible tilt only when relevant to the user's request, with its actual cause.
  4) Explain the most useful diversification choice in everyday language; do not list implementation details or identifiers.
  5) Put any additional FX or yield limitation in warnings instead of repeating it across narrative fields. Never expose audit details, lookup keys, coverage jargon or processing steps.
${portfolioOriginLine}
${finalAllocationRules}
- Add exactly one explicit trade-off sentence in strategy_en (e.g., stability vs upside, FX diversification vs currency volatility).
- Keep it neutral, specific, no predictions, no marketing.`;

  return [includeLanguage ? languageRules : '', includeNarrative ? narrativeRules : ''].filter(Boolean).join('\n\n');
}

function buildRiskAndAllocationRulesSection() {
  return `Geo guidance:
- Try to reflect portfolioInput.geos using available instruments in the universe.
- If some requested geos cannot be represented reasonably with the provided universe, add a warning listing them.

Asset allocation coherence (MUST follow):
- asset_allocation MUST reflect the holdings mix using this mapping:
  - equities = sum weights where k starts with "ETF_EQ" OR k = "STOCK"
  - bonds = sum weights where k starts with "ETF_BD" OR k = "BOND"
  - commodities = sum weights where k starts with "ETF_CM" OR k = "ETC"
  - cash = sum weights where k starts with "ETF_MM"
- An ETC with cat="ALT_CRYPTO_ETP_SAT" is a crypto satellite: it is counted in commodities only for this technical allocation total, but it is not gold or a broad commodity.
- Never describe a crypto ETC as gold, a defensive buffer or capital protection. Respect its cap and the aggregate crypto budgetGroup.
- If the universe contains no cash-like instruments (no k="ETF_MM"), then cash MUST be 0.
- asset_allocation values must be integers and sum to 100.

Rounding rule (to avoid 99/101 totals):
- If holdings weights do not sum to 100, adjust by +/-1 starting from the largest weights until the total equals 100.
- Apply the same rule to asset_allocation if needed.`;
}

/**
 * Provider data rules: explains compact universe fields, Luhn validation and macro context.
 */
function buildProviderDataRulesSection({ safeMacro }) {
  return `Universe fields:
- i=ISIN
- k=instrument kind (e.g., ETF_EQ, ETF_BD, ETF_CM, ETF_MM, ETC, STOCK, BOND)
- l=short label
- d=short description (may be missing when compact=true)
- x=risk bucket (1=very low .. 5=very high)
- p=approximate cost of one whole unit in portfolio base currency (may be present)
- mw=integer minimum weight percentage needed to buy one whole unit (may be present)
- cap=integer maximum weight percentage for the individual candidate
- budgetGroup=aggregate concentration family consumed by the candidate (may be present)
Risk guidance (soft, not strict):
- Use x to shape the mix: lower x for stability, higher x for growth.
- For conservative: favor x<=2; for balanced: mostly x<=3; for aggressive: you may use x=4-5, but keep diversification.
- You MAY use x internally to decide, but you MUST NOT mention x or numeric risk buckets in any output text fields.

ISIN validation you MUST apply:
- Convert letters to numbers A=10..Z=35.
- Expand first 11 chars into digits.
- Apply Luhn from right to left (double every 2nd digit, sum digits).
- Check digit (12th char) must make total % 10 == 0.

Macroeconomic context (optional, informational):
- The following macro is a short, low-priority context snapshot.
- If macro is empty, ignore it and proceed normally.
- Use macro only after satisfying risk profile, objective, horizon, withdrawals, hard limits and feasibility.
- Use it as a secondary criterion between already suitable solutions, for small reversible tilts in bond duration/quality, inflation protection, defensive/cyclical equity or developed/emerging balance.
- Never use it for market timing, to change the portfolio risk target, to reduce withdrawal liquidity, or to introduce a product/theme because of one news item.
- If macro is present but does not clearly justify a tilt, say that macro did not affect construction; do not force a story or hide other visible tilts behind a macro-neutral label.
- If you apply a macro tilt, mention it briefly in strategy_en and/or future_watchouts (neutral tone, no predictions).

macro:
<<<BEGIN_MACRO>>>
${safeMacro}
<<<END_MACRO>>>

How to use macro context (soft tilts, never breaking constraints):
- Respect technical hard rules, CLIENT RISK PROFILE limits, and feasible user preferences first.
- Keep tilts small (avoid reallocations bigger than about 5-10 points vs your baseline allocation),
  unless portfolioInput explicitly forces it.
- Only apply macro if it maps to a lever available in the universe (duration/quality vs cyclical equity factors/EM vs DM/inflation hedges).
- FX: if macro mentions unusually strong/weak currencies, add an FX warning; do not force hedging unless user asked.`;
}

/**
 * Import context: imported portfolio baseline and diagnostics for improved proposals.
 */
function buildImportContextSection({
  existingPortfolio,
  diagnostics,
  safeInvestorDefaults,
  safePortfolioInput,
  safeUniverse,
  safeAggregateBudgets,
  compactGuidance,
}) {
  const { portfolioInputForPrompt, investorDefaultsForPrompt } = omitLegacyImportRebalanceContextFields(
    safePortfolioInput,
    safeInvestorDefaults
  );
  return `Inputs (use all):
existingImportedPortfolio:
${stringifyObject(existingPortfolio)}

existingPortfolioDiagnostics:
${stringifyObject(diagnostics)}

investorDefaults:
${stringifyObject(investorDefaultsForPrompt)}

portfolioInput:
${stringifyObject(portfolioInputForPrompt)}

universe:
${stringifyArray(safeUniverse)}

aggregateBudgets:
${stringifyObject(safeAggregateBudgets)}

${buildEquityArchitectureRulesSection(safeUniverse)}

${compactGuidance ? `${compactGuidance}\n` : ''}

Construction guidance:
- The imported portfolio is the primary baseline for this request.
- portfolioInput is a compact planning input derived from the imported portfolio and the investor profile; do not describe it as a direct user allocation request.
- Treat "dont_know" as "missing" (you may decide those fields).
- Use investorDefaults only as compact server-provided context; never reinterpret questionnaire responses.`;
}

/**
 * Rebalance context: saved portfolio baseline plus optional keep/exclude/add adaptation rules.
 */
function buildRebalanceContextSection({
  existingPortfolio,
  diagnostics,
  safeInvestorDefaults,
  safePortfolioInput,
  safeUniverse,
  safeAggregateBudgets,
  compactGuidance,
}) {
  const { portfolioInputForPrompt, investorDefaultsForPrompt } = omitLegacyImportRebalanceContextFields(
    safePortfolioInput,
    safeInvestorDefaults
  );
  return `Inputs (use all):
currentSavedPortfolio:
${stringifyObject(existingPortfolio)}

currentPortfolioDiagnostics:
${stringifyObject(diagnostics)}

investorDefaults:
${stringifyObject(investorDefaultsForPrompt)}

portfolioInput:
${stringifyObject(portfolioInputForPrompt)}

universe:
${stringifyArray(safeUniverse)}

aggregateBudgets:
${stringifyObject(safeAggregateBudgets)}

${buildEquityArchitectureRulesSection(safeUniverse)}

${compactGuidance ? `${compactGuidance}\n` : ''}

Construction guidance:
- The current saved portfolio is the baseline for this rebalance.
- portfolioInput is planning context; do not describe it as a direct user-selected final allocation.
- Treat "dont_know" as "missing" (you may decide those fields).
- Use investorDefaults only as compact server-provided context; never reinterpret questionnaire responses.`;
}

function buildRebalanceAppendixSection(rebalanceContext) {
  const safeRebalanceContext = rebalanceContext && typeof rebalanceContext === 'object' ? rebalanceContext : {};
  const adjustmentRequest =
    safeRebalanceContext.adjustmentRequest && typeof safeRebalanceContext.adjustmentRequest === 'object'
      ? safeRebalanceContext.adjustmentRequest
      : null;
  const hasAdjustmentRequest = adjustmentRequest?.hasRequest === true;
  const adaptationMaxEquityPct = Number(safeRebalanceContext.adaptationMaxEquityPct);
  const hasAdaptationEquityLimit =
    safeRebalanceContext.adaptationMaxEquityPct !== null &&
    safeRebalanceContext.adaptationMaxEquityPct !== undefined &&
    Number.isFinite(adaptationMaxEquityPct) &&
    adaptationMaxEquityPct >= 0 &&
    adaptationMaxEquityPct <= 100;

  return `${hasAdjustmentRequest ? 'Proposal adaptation context' : 'Rebalance context'}:
${JSON.stringify(safeRebalanceContext)}

Additional ${hasAdjustmentRequest ? 'proposal adaptation' : 'rebalance'} narrative rules:
- If rebalanceContext.recentlyCreated is true, use a maintenance framing (fine-tuning), not an audit framing.
- In that case avoid terms like "criticità", "errore", "portafoglio sbagliato", or similar.
- For recent portfolios, describe changes as small alignment adjustments to keep consistency with profile and macro context.
- Prefer neutral third-person wording (e.g., "La proposta..."), avoid first-person phrasing ("Ho applicato", "Ho mantenuto").
- If current portfolio is already aligned with profile and context, it is acceptable to recommend no structural rebalance.
- In that case, state clearly (in the response language) that no structural rebalance is needed now, and position it as monitoring/maintenance.
${
  hasAdjustmentRequest
    ? `- The user is asking to adapt the proposal with preferences/constraints, not to manually edit weights.
- adjustmentRequest.preferenceTags contains at most three explicit thematic preferences: consider them when compatible with every hard rule and the available universe.
- adjustmentRequest.note is soft contextual information only: do not turn it automatically into a thematic constraint or a forced instrument selection.
${
  hasAdaptationEquityLimit
    ? `- The client did not request more growth: final asset_allocation.equities MUST NOT exceed ${adaptationMaxEquityPct}%. Finance any new thematic equity holding by reducing other equity holdings.`
    : ''
}
- For a direction-only adaptation with no ISIN constraints, preserve the current ISINs and change their weights first.
- Add, remove, or replace an instrument only when the requested direction is not feasible with the current holdings or a current holding is no longer compatible. Briefly explain every structural change.
- Respect user constraints only when compatible with portfolio quality, investor profile, and the provided universe.
- If an isinConstraints item has action="keep" and inUniverse=true, try to keep that ISIN unless it materially harms balance.
- If action="exclude", treat it as a removal request: the final holdings MUST NOT contain that ISIN. Use a coherent replacement from the provided universe if needed.
- If action="add" and inUniverse=true, include that ISIN, including providerResolved=true rows, whenever it is compatible with the hard construction constraints. If it cannot be included, omit it and explain the reason briefly.
- If an isinConstraints item includes amountBase, treat it as the user's desired budget for that ISIN in the portfolio base currency. Approximate that target through the final integer weight when compatible with whole-share execution and portfolio quality.
- Do not increase portfolioInput.amount to satisfy a single-ISIN budget; keep total amount fixed and adjust the portfolio mix instead.
- If any requested ISIN has inUniverse=false, do NOT use it. Choose the closest coherent alternative from the provided universe when possible.
- strategy_en must briefly say whether requested ISIN constraints were respected, substituted, or not applied.
- Never imply the user directly selected the final weights; describe the output as a system-built variant inside the investable universe.`
    : ''
}`;
}

module.exports = {
  buildEquivalentCoreAlternativeRule,
  buildEquityArchitectureRulesSection,
  buildGoalSection,
  buildImportContextSection,
  buildLanguageAndNarrativeRulesSection,
  buildOutputJsonSchemaSection,
  buildOutputStrictnessSection,
  buildProviderDataRulesSection,
  buildRebalanceAppendixSection,
  buildRebalanceContextSection,
  buildRiskAndAllocationRulesSection,
  buildSameCategoryRankPreferenceRule,
  buildShortHorizonMaturityPreferenceRule,
  buildUniverseRulesSection,
  buildWholeShareRulesSection,
  getCompactPortfolioGuidance,
  getPortfolioHoldingInstruction,
  getPortfolioHoldingRangeForInput,
  normalizePortfolioPromptInput,
  sanitizeRiskProfilePortfolioPromptText,
};
