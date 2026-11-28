// Prompt portfolio: creazione da wizard.

const { normalizePortfolioPromptInput } = require('./sections');
const {
  PORTFOLIO_CREATE_PROMPT_TEMPLATE_V3,
  PORTFOLIO_OUTPUT_SCHEMA_BLOCK,
  buildCandidateUniversePromptBlock,
  buildClientRiskProfilePromptBlock,
  buildMacroContextPromptBlock,
  buildOutputLanguagePromptBlock,
  buildPortfolioRequestPromptBlock,
  renderPromptTemplate,
} = require('./portfolioCreatePromptV3');

/**
 * Prompt usato da POST /api/v1/portfolio.
 * Scenario: creazione nuovo portafoglio da wizard.
 * Richiede output JSON portfolio proposal con holdings, allocation, summary e narrative.
 * Usa universe executable e regole quote intere; non cambia schema o guardrail.
 */
function portfolioGeneratePrompt({ portfolioInput, setup, investorDefaults, universe, macro, contentLocale }) {
  const { safePortfolioInput, safeInvestorDefaults, safeUniverse, safeMacro, normalizedContentLocale } =
    normalizePortfolioPromptInput({
      portfolioInput,
      setup,
      investorDefaults,
      universe,
      macro,
      contentLocale,
    });
  const { riskProfile } = safeInvestorDefaults;

  return renderPromptTemplate(PORTFOLIO_CREATE_PROMPT_TEMPLATE_V3, {
    CLIENT_RISK_PROFILE_BLOCK: buildClientRiskProfilePromptBlock(riskProfile, safePortfolioInput),
    PORTFOLIO_REQUEST_BLOCK: buildPortfolioRequestPromptBlock(safePortfolioInput, {
      riskProfileResult: riskProfile,
      feasibleHoldingRange: safeUniverse?.feasibleHoldingRange,
    }),
    CANDIDATE_UNIVERSE_BLOCK: buildCandidateUniversePromptBlock(safeUniverse, safePortfolioInput),
    MACRO_CONTEXT_BLOCK: buildMacroContextPromptBlock(safeMacro),
    OUTPUT_LANGUAGE_BLOCK: buildOutputLanguagePromptBlock(normalizedContentLocale),
    OUTPUT_SCHEMA_BLOCK: PORTFOLIO_OUTPUT_SCHEMA_BLOCK,
  });
}

module.exports = { portfolioGeneratePrompt };
