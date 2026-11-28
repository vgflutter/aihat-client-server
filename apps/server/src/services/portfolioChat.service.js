function serviceResult(status, body) {
  return { status, body };
}

function sanitizeChatText(value, maxLen = 240) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function normalizePortfolioChatHistory(input) {
  if (!Array.isArray(input)) return [];

  return input
    .map((item) => {
      let role = null;
      if (item?.role === 'assistant') role = 'assistant';
      else if (item?.role === 'user') role = 'user';
      const text = sanitizeChatText(item?.text, 320);
      if (!role || !text) return null;
      return { role, text };
    })
    .filter(Boolean)
    .slice(-8);
}

function isBasicPortfolioLearningQuestion(question) {
  const q = String(question || '').toLowerCase();
  if (!q) return false;

  const hasPortfolioAnchor = /(quest[oa]|mio|mia|questa proposta|questo portafoglio|nel portafoglio|nella proposta)/.test(q);
  if (hasPortfolioAnchor) return false;

  const asksForDefinition = /(cos['’]?[eè]|cosa significa|che vuol dire|come funziona|spiegami|spiegare|definizione)/.test(
    q
  );

  const basicTopic =
    /(etf|obbligazion|azioni|copertura valutaria|hedg|accumul|distribuz|dividend|inflazion|volatilit|rischio cambio|ribilanciament|diversificazion)/.test(
      q
    );

  return asksForDefinition && basicTopic;
}

function buildPortfolioChatContext(doc, { getRequiredPortfolioBaseCurrencyFromDoc } = {}) {
  const input = doc?.portfolioInput || {};
  const result = doc?.result || {};
  const holdings = Array.isArray(result?.holdings) ? result.holdings : [];

  return {
    baseCurrency: getRequiredPortfolioBaseCurrencyFromDoc(doc),
    amount: typeof input?.amount === 'number' ? input.amount : null,
    summary: typeof result?.summary_en === 'string' ? result.summary_en : null,
    strategy: typeof result?.strategy_en === 'string' ? result.strategy_en : null,
    assetAllocation: result?.asset_allocation || null,
    strengths: Array.isArray(result?.strengths) ? result.strengths.slice(0, 5) : [],
    futureWatchouts: Array.isArray(result?.future_watchouts) ? result.future_watchouts.slice(0, 5) : [],
    warnings: Array.isArray(result?.warnings) ? result.warnings.slice(0, 5) : [],
    holdings: holdings.slice(0, 10).map((h) => ({
      name: h?.name || null,
      symbol: h?.symbol || null,
      isin: h?.isin || null,
      weight: typeof h?.weight === 'number' ? h.weight : null,
      priceCcy: h?.calc?.priceCcy || h?.m?.ccy || null,
    })),
  };
}

/**
 * Gestisce la chat vincolata al portfolio salvato.
 * Usato da POST /api/v1/portfolio/chat.
 * Non e un financial advisor generalista e mantiene il redirect Academy.
 */
async function buildPortfolioChatResult({
  doc,
  question,
  history,
  contentLocale,
  aiService,
  buildPortfolioChatPrompt,
  mergeE2ERequestContext,
  getRequiredPortfolioBaseCurrencyFromDoc,
} = {}) {


  const context = buildPortfolioChatContext(doc, { getRequiredPortfolioBaseCurrencyFromDoc });

  const prompt = buildPortfolioChatPrompt({
    question,
    history,
    context,
    contentLocale,
  });

  const system =
    'You are a constrained portfolio explanation assistant. You only explain the saved portfolio proposal and never provide open-ended financial advice.';

  const aiResponse = await mergeE2ERequestContext({ aiPurpose: 'portfolio_chat' }, () =>
    aiService.invokeAI(null, prompt, system)
  );
  const answer = sanitizeChatText(aiResponse, 1400);

  return serviceResult(200, {
    answer:
      answer ||
      (contentLocale === 'en'
        ? 'I can help explain the saved portfolio. This information is not sufficient to answer your question.'
        : 'Posso aiutarti a leggere il portafoglio salvato. Le informazioni disponibili non bastano per rispondere alla domanda.'),
    suggestAcademy: false,
  });
}

module.exports = {
  buildPortfolioChatContext,
  buildPortfolioChatResult,
  isBasicPortfolioLearningQuestion,
  normalizePortfolioChatHistory,
  sanitizeChatText,
};
