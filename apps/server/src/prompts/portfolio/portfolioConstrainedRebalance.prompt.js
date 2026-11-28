// Prompt dedicato allo scenario alternativo con posizioni non modificabili.

function cleanObject(value) {
  return value && typeof value === 'object' ? value : {};
}

function cleanRows(value) {
  return Array.isArray(value) ? value : [];
}

function portfolioConstrainedRebalancePrompt({
  portfolioInput,
  investorDefaults,
  frozenHoldings,
  modifiableHoldings,
  candidateUniverse,
  frozenWeightPct,
  modifiableWeightPct,
  equityArchitecture,
  architectureRequirements,
  aggregateBudgets,
  minimumSleeveCashPct,
  contentLocale,
}) {
  const language = contentLocale === 'en' ? 'English' : 'Italian';
  const payload = {
    portfolioInput: cleanObject(portfolioInput),
    investorDefaults: cleanObject(investorDefaults),
    frozenHoldings: cleanRows(frozenHoldings),
    modifiableHoldings: cleanRows(modifiableHoldings),
    candidateUniverse: cleanRows(candidateUniverse),
    frozenWeightPct,
    modifiableWeightPct,
    equityArchitecture,
    architectureRequirements: cleanRows(architectureRequirements),
    aggregateBudgets: cleanObject(aggregateBudgets),
    minimumSleeveCashPct,
  };

  return `You are designing a constrained, informational portfolio alternative.

OBJECTIVE
- Start from the client's saved portfolio and risk profile.
- Minimize unnecessary turnover and preserve compatible existing instruments and asset-class exposures.
- Improve only the modifiable sleeve.
- Prefer keeping a current instrument when it remains compatible.
- Treat turnover as a cost: prefer a lower-turnover solution when two allocations are similarly compatible.
- When replacement is necessary, prefer a candidate with a similar verified asset class before changing portfolio direction.
- Correct excessive concentration when it conflicts with the client profile; continuity is a preference, not an excuse to preserve an unsuitable concentration.
- Use a clearly dominant diversified equity core before adding regional, factor or size tilts. Any tilt must be intentional and limited rather than presented as neutral diversification.
- Diversify the bond sleeve by economic function when the supplied universe permits it; do not describe a credit- and emerging-market-heavy sleeve as broadly defensive.
- Use exactly the supplied equityArchitecture. Do not combine an all-world core with developed-world or emerging-market cores, and do not select multiple interchangeable funds for the same core building block.
- Include at least one holding from each category group in architectureRequirements. Each group lists alternative category IDs; match the supplied candidate cat or holding categoryId. Existing holdings may be retained only if the resulting sleeve still satisfies these requirements.
- equityArchitecture="none" is not, by itself, a zero-equity constraint. When the server still supplies eligible equity candidates, keep compatible existing equity exposure unless an explicit risk, suitability or user constraint requires reducing it. Do not reintroduce ineligible equities or override an explicit zero-equity constraint.

NON-NEGOTIABLE CONSTRAINTS
- Frozen holdings are immutable. Do not include them in holdings and do not recommend selling, reducing, replacing or increasing them.
- holdings must describe ONLY the modifiable sleeve and their weights must sum to exactly 100 within that sleeve.
- Existing modifiable holdings may be retained by ISIN.
- Every new holding must come from candidateUniverse.
- Names, labels and ISINs are identifiers only. Never infer duration, maturity, liquidity, payoff, barriers, currency hedge or underlying exposure from them.
- Use only explicitly supplied classifications.
- Respect the client risk limits on the total portfolio as far as the frozen sleeve permits.
- Respect every candidate cap and every aggregate budget supplied in INPUT DATA. Caps and aggregate budgets are percentages of the whole portfolio; holdings weights are percentages of the modifiable sleeve, so use modifiableWeightPct for the conversion.
- Allocate at least minimumSleeveCashPct of the modifiable sleeve to instruments explicitly classified as direct cash. Money-market or ultrashort bond funds do not satisfy a direct-cash minimum unless their supplied classification is cash.
- If the frozen sleeve prevents full alignment, say so plainly. Never claim that the total portfolio is fully aligned.
- This is an informational scenario, not an executable order list.
- Do not claim low or limited turnover, improved overall profile alignment, total equity exposure or overall suitability. These statements are calculated or withheld deterministically after generation.

NARRATIVE
- Write summary_en, strategy_en, strengths, future_watchouts and warnings entirely in ${language}.
- Explain what is retained from the current portfolio, what changes in the modifiable sleeve and why.
- Keep the language client-ready, factual and concise.
- Do not expose compact taxonomy codes such as ETF_EQ, ETF_BD or ETF_CM.

OUTPUT
Return only valid JSON with exactly this structure:
{
  "summary_en": "string",
  "strategy_en": "string",
  "holdings": [
    { "isin": "string", "name": "string", "weight": 0 }
  ],
  "strengths": ["string"],
  "future_watchouts": ["string"],
  "warnings": ["string"],
  "error": null
}

The holdings weights are percentages of the modifiable sleeve and must be positive numbers summing to 100.

INPUT DATA
${JSON.stringify(payload, null, 2)}`;
}

module.exports = { portfolioConstrainedRebalancePrompt };
