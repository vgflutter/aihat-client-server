/* eslint-disable no-restricted-syntax, no-nested-ternary */

const { DIAGNOSIS_FX_ANALYSIS_VERSION } = require('./portfolioDiagnosisFx.service');
const { DIAGNOSIS_EVIDENCE_VERSION } = require('./portfolioDiagnosisEvidence.service');
const {
  buildRateEvidence,
  nominalRateSentence,
  createRateNarrativeValidator,
  buildPortfolioNarrativeEvidence,
  createPortfolioNarrativeValidator,
} = require('./portfolioRateEvidence.service');
const { hashStableValue } = require('./portfolioAiSnapshot.service');
const { splitNarrativeSentences } = require('../utils/narrativeSentences');

const DIAGNOSIS_EQUITY_STRESS_VERSION = 'diagnosis_equity_stress_v1';
const DIAGNOSIS_VOLATILITY_SIGNAL_VERSION = 'diagnosis_volatility_signal_v2';

/** Include saved state and request context in both diagnosis generation and cache status. */
function buildDiagnosisAiFingerprint(
  doc,
  { segment, investorDefaults, macroText, contentLocale, buildPortfolioAiFingerprint }
) {
  const portfolioFingerprint = buildPortfolioAiFingerprint(doc, {
    portfolioId: String(doc._id),
    flow: segment === 'rates' ? 'diagnosis_rates' : 'diagnosis_insights',
    analysisVersion:
      segment === 'rates'
        ? DIAGNOSIS_EVIDENCE_VERSION
        : `${DIAGNOSIS_FX_ANALYSIS_VERSION}:${DIAGNOSIS_EVIDENCE_VERSION}:${DIAGNOSIS_EQUITY_STRESS_VERSION}:${DIAGNOSIS_VOLATILITY_SIGNAL_VERSION}`,
  });

  return hashStableValue({
    diagnosisInputVersion: segment === 'rates' ? 'verified_narrative_facts_v10' : 'verified_narrative_facts_v7',
    portfolioFingerprint,
    portfolioUpdatedAt: doc?.updatedAt instanceof Date ? doc.updatedAt.toISOString() : doc?.updatedAt || null,
    contentLocale: contentLocale === 'en' ? 'en' : 'it',
    investorProfile: investorDefaults?.result || null,
    macroText: typeof macroText === 'string' && macroText.trim() ? macroText.trim() : null,
  });
}

function serviceResult(status, body) {
  return { status, body };
}

function hasInterestRatesPayload(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (!value || typeof value !== 'object') return false;
  return Object.keys(value).length > 0;
}

/**
 * Appende guardrail runtime ai prompt di analisi portfolio.
 * Usato da insights e interest-rates-check senza modificare schema o system prompt.
 */
function appendSavedPortfolioAnalysisGuardrails(prompt, context, mode) {
  const coverage = context?.dataQuality || {};
  const promptMode = typeof mode === 'string' ? mode : 'generic';
  const contentLocale = context?.contentLocale === 'en' ? 'en' : 'it';
  const targetLanguageName = contentLocale === 'en' ? 'English' : 'Italian';

  return `${prompt}

---

## Data Provenance Guardrails
- Structured narrative evidence (original portfolio weights; no inferred issuer exposure or investor suitability): ${JSON.stringify(
    buildPortfolioNarrativeEvidence(context),
    null,
    2
  )}.
- This request is based on a saved portfolio already present in the system. Use ONLY the explicit values present in the JSON blocks above.
- Treat \`null\`, \`"N/A"\`, empty objects and empty arrays as unavailable data. If a requested metric cannot be supported from the supplied data, return \`"NA"\`, \`null\`, \`{}\` or \`[]\` instead of inferring it.
- Real per-asset volatility is available only where the asset field \`volatility\` is numeric. Coverage: ${
    coverage.holdings_with_real_volatility || 0
  }/${coverage.total_holdings || 0} holdings.
- An asset's \`volatility\` describes that asset only; never label it as portfolio volatility. Portfolio-level volatility evidence: ${JSON.stringify(
    context?.investmentAllocation?.portfolio_volatility || {},
    null,
    2
  )}. Only \`diagonal_portfolio_volatility\` is the portfolio estimate; it excludes correlations and must be described as an approximation with its weight coverage. \`weighted_volatility\` is an average of asset volatilities, not a portfolio estimate. If the portfolio estimate is absent, do not substitute an asset value.
- Weight-based coverage is authoritative for portfolio-level claims: ${JSON.stringify(
    coverage.coverage_by_weight || {},
    null,
    2
  )}.
- Real sector lookthrough coverage: ${coverage.holdings_with_sector_lookthrough || 0}/${
    coverage.total_holdings || 0
  }. Real liquidity coverage: ${coverage.holdings_with_liquidity_snapshot || 0}/${coverage.total_holdings || 0}.
- Real geography lookthrough coverage: ${coverage.holdings_with_geography_lookthrough || 0}/${coverage.total_holdings || 0}.
- \`liquidity_analysis\` contains market-liquidity buckets for instruments with a provider snapshot. It is NOT cash, a monetary allocation or an amount available for withdrawal. Use \`investment_allocation.asset_class.Cash\` for the explicit cash weight and never describe a liquidity bucket as "explicit liquidity" or "cash reserve".
- Currency fields on holdings and \`quote_currency_distribution\` describe quotation/share-class currency only. They are NOT evidence of the economic currency exposure of underlying assets.
- Treat an instrument as currency-hedged only when \`fx_risk_evidence\` reports an explicit hedge target. A literal \`<CCY> Hedged\` share-class label may count as explicit evidence; never infer hedging from base currency, quote currency, ticker or generic product wording.
- Underlying-currency lookthrough coverage: ${
    coverage.underlying_currency_lookthrough_coverage_pct || 0
  }%. Explicit hedge evidence coverage: ${coverage.explicit_fx_hedge_evidence_coverage_pct || 0}%.
- If \`fx_risk_evidence.can_quantify_fx_shock\` is false, do not classify currency risk as low and do not invent a numerical FX shock.
- No duration, maturity, yield, coupon, spread, credit rating or issuer-fundamental dataset was provided unless explicitly visible in the JSON. Do not invent those fields.
- Names, labels, tickers and ISINs are identifiers only. Never infer duration, maturity, liquidity, product structure or underlying exposure from them.
- Duration evidence and analysis-perimeter evidence: ${JSON.stringify(
    context?.diagnosisEvidence || context?.investmentAllocation?.diagnosis_evidence || {},
    null,
    2
  )}.
- Any metric with less than 100% weight coverage MUST state its coverage in the same client-facing comment and MUST NOT be presented as a complete portfolio measurement.
- If \`outside_standard_asset_classes_weight_pct\` is above zero, explicitly surface that weight as not covered by the standard asset-class analysis. Do not guess what those instruments are.
- Call instruments structured only when \`explicitly_structured_weight_pct\` is supported by explicit product-type fields. Names are not sufficient evidence.
- Do not introduce external benchmark numbers, forward curves, FX forward points, unstated correlations, unstated beta estimates or precise historical drawdowns unless they are directly supportable from the supplied data. When unsupported, keep the assessment high-level and mark the specific number as unavailable.
- Macro-sensitive claims must be anchored to the supplied JSON only. Do not add unsupported date-specific macro statements.
- Keep ALL JSON keys exactly in English as defined by the schema.
- Write all narrative string values (summaries, comments, warnings, recommendations, assessments) in natural ${targetLanguageName}.
- Prefer concise, decision-useful writing over exhaustive prose.
- Avoid repeating the same allocation facts across multiple sections unless that repetition materially changes the conclusion.
- Final summaries must be at most two short sentences, normally 40-60 words, including any essential qualification.
- Keep each scenario description to at most two short sentences, normally 30-50 words.
- Use everyday client language. Do not expose internal keys, audit details, technical codes, "look-through", or "coverage" jargon: explain what the available information does or does not let the client conclude.
- A recommendation's rationale must refer to the same investment or risk as its action; do not substitute the largest position when discussing another holding.
- Recommendations and warnings should be short, concrete, and capped at 3 items unless the schema explicitly requires more.
- Each recommendation item should usually be 1-2 sentences max.
- If a section would mostly repeat caveats about missing data, return a short conclusion or "NA" instead of a long disclaimer.
- In ${promptMode} mode, if the evidence is partial, prefer conservative wording over confident extrapolation.
`;
}

function toFiniteNumber(value, digits = 1) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Number(num.toFixed(digits));
}

function ensureRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function pickString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return 'N/A';
}

function normalizeConfidence(value) {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  if (raw === 'low') return 'low';
  if (raw === 'high') return 'high';
  return 'medium';
}

function normalizeScoreOutOfTen(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;

  const normalized = num > 10 && num <= 100 ? num / 10 : num;
  return Number(Math.max(0, Math.min(10, normalized)).toFixed(1));
}

function normalizeRiskLevel(value, fallback = 'moderate') {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  if (raw.includes('low') || raw.includes('basso') || (raw.includes('fragile') === false && raw === 'low')) {
    return 'low';
  }
  if (raw.includes('high') || raw.includes('alto')) return 'high';
  if (raw.includes('moderate') || raw.includes('medium') || raw.includes('medio')) {
    return 'moderate';
  }
  return fallback;
}

function cleanTextArray(value, limit = 3) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
    .slice(0, limit);
}

function cleanPortfolioWeaknesses(value, limit = 3) {
  const genericPatterns = [
    /rendimento reale insufficiente/i,
    /returns? may be insufficient/i,
    /potenziale di crescita limitato nel lungo periodo/i,
  ];

  return cleanTextArray(value, limit + 2)
    .filter((item) => !genericPatterns.some((pattern) => pattern.test(item)))
    .slice(0, limit);
}

function compactScenarioNarrative(value, { maxSentences = 2 } = {}) {
  if (typeof value !== 'string') return pickString(value);
  const compact = value.replace(/\s+/g, ' ').trim();
  if (!compact) return 'N/A';

  const sentenceMatches = splitNarrativeSentences(compact);
  // Prompts own the length budget. Never cut a sentence (or its qualification)
  // just to meet a display character count; preserve the existing sentence cap.
  return sentenceMatches.slice(0, maxSentences).join(' ') || compact;
}

function compactNarrative(value, { maxChars = 420, maxSentences = 3 } = {}) {
  return compactScenarioNarrative(value, { maxChars, maxSentences, preserveSentences: true });
}

function prioritizeInsightsActions(actions = []) {
  if (!Array.isArray(actions)) return [];

  const scoreFor = (item, index) => {
    const haystack = `${item?.action || ''} ${item?.rationale || ''}`.toLowerCase();
    let score = Math.max(0, 20 - index);

    if (/rischio cambio|fx|usd\/eur|usd|dollaro|eur\/usd|euro|valutari|copertura in eur|currency/.test(haystack)) {
      score += 120;
    }
    if (/ribilanciamento|rebalance|bande|soglie|policy di ribilanciamento/.test(haystack)) score += 100;
    if (/obbligaz|bond|tassi|credito|drawdown/.test(haystack)) score += 70;
    if (/liquidit|liquid/.test(haystack)) score += 35;
    if (/monitoraggio|monitorare|review|revisione/.test(haystack)) score += 10;

    return score;
  };

  return actions
    .map((item, index) => ({ item, index, score: scoreFor(item, index) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item }) => item);
}

function isInternalWorkflowText(value) {
  const text = String(value || '')
    .trim()
    .toLowerCase();
  if (!text) return false;

  const patterns = [
    /dati aggiuntivi/,
    /more data/,
    /additional data/,
    /collect data/,
    /raccolta dati/,
    /data quality/,
    /qualita dei dati/,
    /verify/,
    /verificare/,
    /validare/,
    /validate/,
    /confermare i dati/,
    /check the data/,
    /missing fields/,
    /campi mancanti/,
    /duration/,
    /rating/,
    /yield/,
    /spread/,
  ];

  return patterns.some((pattern) => pattern.test(text));
}

function cleanActionItems(value, limit = 3) {
  if (!Array.isArray(value)) return [];
  return prioritizeInsightsActions(
    value
      .map((item) => {
        if (typeof item === 'string') {
          const text = item.trim();
          if (!text || isInternalWorkflowText(text)) return null;
          return { action: text, rationale: '', tradeoff: '' };
        }
        if (!item || typeof item !== 'object') return null;
        const action = pickString(item.action, item.title, item.name);
        const rationale = pickString(item.rationale, item.reason, item.why, '');
        const tradeoff = pickString(item.tradeoff, item.cost, item.compromise, '');
        if (action === 'N/A' || isInternalWorkflowText(action) || isInternalWorkflowText(rationale)) {
          return null;
        }
        return action !== 'N/A'
          ? { action, rationale: rationale === 'N/A' ? '' : rationale, tradeoff: tradeoff === 'N/A' ? '' : tradeoff }
          : null;
      })
      .filter(Boolean)
  ).slice(0, limit);
}

function buildFallbackInsightsActions({ currencyRiskLevel, concentrationLevel, equityStressLevel, contentLocale = 'it' }) {
  const it = contentLocale !== 'en';
  const actions = [];

  if (currencyRiskLevel === 'high' || currencyRiskLevel === 'moderate') {
    actions.push({
      action: it
        ? 'Definire in anticipo quanta volatilita in EUR sei disposto a tollerare sulla quota in USD.'
        : 'Define in advance how much EUR volatility you are willing to tolerate on the USD-exposed portion.',
      rationale: it
        ? 'Una parte rilevante del portafoglio e esposta a movimenti del cambio, che possono amplificare o attenuare i risultati in valuta base.'
        : 'A relevant part of the portfolio is exposed to currency moves, which can amplify or reduce results in the base currency.',
      tradeoff: it
        ? "Ridurre il rischio cambio abbassa l'oscillazione in EUR ma puo togliere parte della diversificazione macro."
        : 'Reducing currency risk lowers EUR swings but can remove part of the macro diversification benefit.',
    });
  }

  if (concentrationLevel === 'high' || concentrationLevel === 'moderate') {
    actions.push({
      action: it
        ? 'Usare regole di ribilanciamento semplici per evitare che pochi ETF diventino troppo dominanti nel rischio totale.'
        : 'Use simple rebalancing rules so a few ETFs do not become too dominant in total risk.',
      rationale: it
        ? 'Il portafoglio usa pochi veicoli ampi; senza disciplina, i pesi possono allontanarsi nel tempo dal profilo desiderato.'
        : 'The portfolio uses a few broad vehicles; without discipline, weights can drift away from the desired profile over time.',
      tradeoff: it
        ? 'Ribilanciare troppo spesso migliora il controllo del rischio ma puo aumentare attrito operativo e costi.'
        : 'Rebalancing too often improves risk control but can increase operational friction and costs.',
    });
  }

  if (equityStressLevel === 'high' || equityStressLevel === 'moderate') {
    actions.push({
      action: it
        ? 'Stabilire prima quale drawdown e accettabile, cosi da non cambiare piano in modo impulsivo durante una correzione azionaria.'
        : 'Set in advance which drawdown is acceptable, so the plan is not changed impulsively during an equity correction.',
      rationale: it
        ? 'Anche un portafoglio prudente puo attraversare fasi di ribasso a doppia cifra quando la componente equity viene colpita.'
        : 'Even a prudent portfolio can go through double-digit declines when the equity component is hit.',
      tradeoff: it
        ? 'Una soglia troppo prudente porta a ridurre il potenziale di recupero e di crescita nel lungo periodo.'
        : 'A threshold that is too conservative can reduce long-term recovery and growth potential.',
    });
  }

  if (!actions.length) {
    actions.push({
      action: it
        ? 'Rivedere periodicamente la coerenza tra composizione, obiettivi e limiti di rischio disponibili.'
        : 'Periodically review consistency between the composition, objectives and available risk limits.',
      rationale: it
        ? 'La sola composizione non dimostra adeguatezza rispetto alle esigenze personali.'
        : 'Composition alone does not establish suitability for personal needs.',
      tradeoff: it
        ? 'Un approccio attendista riduce interventi inutili ma puo ritardare aggiustamenti opportuni se il contesto cambia molto.'
        : 'A wait-and-see approach reduces unnecessary interventions but can delay useful adjustments if the context changes materially.',
    });
  }

  return actions.slice(0, 3);
}

function fallbackConcentrationComment(concentrationIndex, _assetClass = {}, contentLocale = 'it') {
  if (typeof concentrationIndex !== 'number' || !Number.isFinite(concentrationIndex)) {
    return contentLocale === 'en'
      ? 'Asset-class concentration cannot be calculated from the available weights.'
      : 'La concentrazione tra classi non è calcolabile dai pesi disponibili.';
  }
  return contentLocale === 'en'
    ? `Asset-class concentration index: ${concentrationIndex} on a 0–100 scale, calculated as the sum of squared class weights. It measures allocation concentration, not concentration in individual issuers, sectors or currencies, and does not measure their contribution to risk.`
    : `Indice di concentrazione tra classi: ${concentrationIndex} su scala 0–100, calcolato dalla somma dei pesi delle classi al quadrato. Misura la concentrazione dell'allocazione, non quella in singoli emittenti, settori o valute, né il loro contributo al rischio.`;
}

function computeAssetClassConcentrationIndex(assetClass = {}) {
  const entries = Object.values(assetClass)
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0);
  if (!entries.length) return null;
  const index = entries.reduce((acc, value) => acc + (value * value) / 100, 0);
  return Number(index.toFixed(1));
}

function computeForeignCurrencyShock(currencyExposure = {}, baseCurrency = null) {
  const base = typeof baseCurrency === 'string' && baseCurrency.trim() ? baseCurrency.trim().toUpperCase() : null;
  const entries = Object.entries(currencyExposure)
    .map(([ccy, value]) => [String(ccy).trim().toUpperCase(), Number(value)])
    .filter(([, value]) => Number.isFinite(value) && value > 0);
  if (!entries.length) return null;

  const foreign = base ? entries.filter(([ccy]) => ccy !== base) : [];
  if (base && !foreign.length) return 0;
  const largest = (base ? foreign : entries).sort((a, b) => b[1] - a[1])[0];
  if (!largest) return null;

  return Number((largest[1] * -0.05).toFixed(1));
}

function buildFxEvidenceLimitation(contentLocale, fxEvidence) {
  const it = contentLocale !== 'en';
  const unresolvedPct = toFiniteNumber(fxEvidence?.unresolved_underlying_currency_pct, 1) ?? 100;
  return it
    ? `Per il ${unresolvedPct}% del portafoglio mancano informazioni sulle valute degli investimenti sottostanti; la sola valuta di quotazione non basta a valutarne il rischio.`
    : `For ${unresolvedPct}% of the portfolio, information on underlying investment currencies is unavailable; listing currency alone is not enough to assess the risk.`;
}

function levelFromThreshold(value, { lowMax, moderateMax }) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'moderate';
  if (value <= lowMax) return 'low';
  if (value <= moderateMax) return 'moderate';
  return 'high';
}

function buildFxRiskSignal({ rawSignal, context, contentLocale }) {
  const fxEvidence = ensureRecord(context.investmentAllocation?.fx_risk_evidence);
  const currencyExposure = ensureRecord(context.investmentAllocation?.currency_exposure);
  const baseCurrency = context.legacyPortfolio?.currencyPreference || context.legacyPortfolio?.baseCurrency || null;
  const hasFxEvidence = typeof fxEvidence.can_quantify_fx_shock === 'boolean';

  if (!hasFxEvidence) {
    const legacyShock = computeForeignCurrencyShock(currencyExposure, baseCurrency);
    return {
      level: normalizeRiskLevel(
        rawSignal?.level,
        levelFromThreshold(Math.abs(legacyShock || 0), { lowMax: 1.5, moderateMax: 3 })
      ),
      fx_shock_5pct_pct: legacyShock,
      comment: pickString(rawSignal?.comment),
      limitation: null,
      evidenceStatus: 'legacy',
    };
  }

  if (fxEvidence.can_quantify_fx_shock !== true) {
    const explicitlyHedgedToBasePct = toFiniteNumber(fxEvidence.explicitly_hedged_to_base_pct, 1) ?? 0;
    const unresolvedPct = toFiniteNumber(fxEvidence.unresolved_underlying_currency_pct, 1) ?? 100;
    return {
      level: 'not_measurable',
      fx_shock_5pct_pct: null,
      comment:
        contentLocale === 'en'
          ? `Quote currency does not necessarily describe the underlying currency risk. ${explicitlyHedgedToBasePct}% is explicitly hedged to ${
              fxEvidence.base_currency || 'the base currency'
            }; underlying investment currencies are unknown for ${unresolvedPct}%, so the risk cannot reliably be described as low.`
          : `La valuta di quotazione non descrive necessariamente il rischio valutario sottostante. Il ${explicitlyHedgedToBasePct}% è esplicitamente coperto verso ${
              fxEvidence.base_currency || 'la valuta base'
            }; sul ${unresolvedPct}% mancano informazioni sulle valute sottostanti, quindi non si può concludere che il rischio sia basso.`,
      limitation: buildFxEvidenceLimitation(contentLocale, fxEvidence),
      evidenceStatus: 'partial',
    };
  }

  const knownExposure = ensureRecord(fxEvidence.known_hedge_currency_distribution);
  const shock = computeForeignCurrencyShock(knownExposure, baseCurrency);
  return {
    level: levelFromThreshold(Math.abs(shock || 0), { lowMax: 1.5, moderateMax: 3 }),
    fx_shock_5pct_pct: shock,
    comment: pickString(rawSignal?.comment),
    limitation: null,
    evidenceStatus: 'complete',
  };
}

function normalizeRateImpactLevel(value, fallback = 'NA') {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  if (!raw || raw === 'na' || raw === 'n/a') return fallback;
  if (raw.includes('low') || raw.includes('basso')) return 'Low';
  if (raw.includes('high') || raw.includes('alto')) return 'High';
  if (raw.includes('medium') || raw.includes('moderate') || raw.includes('medio')) return 'Medium';
  return fallback;
}

function cleanRateWarningItems(value, limit = 3) {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => {
      if (typeof item === 'string') {
        const compact = item.trim();
        const prefixMatch = compact.match(/^([^:]{2,40}):\s*(.+)$/);
        const region = prefixMatch?.[1]?.trim();
        const rawComment = prefixMatch?.[2]?.trim() || compact;
        const comment = compactScenarioNarrative(rawComment, { maxChars: 360, maxSentences: 2 });
        if (!comment || comment === 'N/A') return null;
        return region ? { region, comment } : { comment };
      }
      if (!item || typeof item !== 'object') return null;

      const region = pickString(item.region, item.country, item.area, item.title, '');
      const comment = compactScenarioNarrative(pickString(item.comment, item.warning, item.assessment), {
        maxChars: 360,
        maxSentences: 2,
      });

      if (comment === 'N/A') return null;
      return region && region !== 'N/A' ? { region, comment } : { comment };
    })
    .filter(Boolean)
    .slice(0, limit);
}

function prioritizeRateRecommendations(items = []) {
  if (!Array.isArray(items)) return [];

  const scoreFor = (text, index) => {
    const haystack = String(text || '').toLowerCase();
    let score = Math.max(0, 20 - index);

    if (/obblig|bond|duration|durata|short duration|0-3|governativi|corporate|tassi/.test(haystack)) score += 170;
    if (/cambio|usd|eur|hedg|copertura|fx|dollaro/.test(haystack)) score += 120;
    if (/oro|gold|emergenti|em /.test(haystack)) score += 40;
    if (/liquidit|cash/.test(haystack)) score += 25;

    return score;
  };

  return items
    .map((item, index) => ({ item, index, score: scoreFor(item, index) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item }) => item);
}

function cleanRateRecommendations(value, limit = 3) {
  if (!Array.isArray(value)) return [];

  const cleaned = value
    .map((item) => {
      const text =
        typeof item === 'string'
          ? item
          : [item?.recommendation || item?.action, item?.reason || item?.rationale]
              .filter((part) => typeof part === 'string' && part.trim())
              .join(' ');
      return compactScenarioNarrative(text, { maxChars: 360, maxSentences: 2, preserveSentences: true });
    })
    .filter((item) => item && item !== 'N/A' && !isInternalWorkflowText(item));

  return prioritizeRateRecommendations(cleaned).slice(0, limit);
}

function fallbackRateImpactLevel(assetClassKey, assetClass = {}) {
  const equities = Number(assetClass.Equities);
  const bonds = Number(assetClass.Bonds);
  const gold = Number(assetClass.Commodities);
  const crypto = Number(assetClass.Crypto);

  if (assetClassKey === 'bonds') {
    if (Number.isFinite(bonds) && bonds >= 25) return 'High';
    if (Number.isFinite(bonds) && bonds > 0) return 'Medium';
    return 'NA';
  }

  if (assetClassKey === 'equities') {
    if (Number.isFinite(equities) && equities > 0) return 'Medium';
    return 'NA';
  }

  if (assetClassKey === 'gold') {
    if (Number.isFinite(gold) && gold > 0) return 'Medium';
    return 'NA';
  }

  if (assetClassKey === 'commodities') {
    return 'NA';
  }

  if (assetClassKey === 'crypto') {
    if (Number.isFinite(crypto) && crypto > 0) return 'Medium';
    return 'NA';
  }

  return 'NA';
}

function formatAllocationPct(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? `${Number(numeric.toFixed(1))}%` : 'not available';
}

function fallbackRateImpactComment(assetClassKey, impactLevel, assetClass = {}, contentLocale = 'it') {
  const it = contentLocale !== 'en';
  const equities = formatAllocationPct(assetClass.Equities);
  const bonds = formatAllocationPct(assetClass.Bonds);
  const commodities = formatAllocationPct(assetClass.Commodities);
  const crypto = formatAllocationPct(assetClass.Crypto);

  if (impactLevel === 'NA') return 'N/A';

  if (assetClassKey === 'bonds') {
    return it
      ? `La quota obbligazionaria (${bonds}) e la parte piu direttamente sensibile ai tassi: duration, curva e credito possono muovere valore e rendimento atteso. Privilegiare scadenze coerenti con il profilo riduce il rischio di sorprese.`
      : `The bond allocation (${bonds}) is the part most directly sensitive to rates: duration, curve moves and credit can affect value and expected return. Keeping maturities aligned with the profile reduces surprise risk.`;
  }

  if (assetClassKey === 'equities') {
    return it
      ? `La quota azionaria (${equities}) subisce i tassi soprattutto tramite valutazioni, costo del capitale e cambio. Un portafoglio diversificato resta esposto, ma meno dipendente da un singolo mercato o settore.`
      : `The equity allocation (${equities}) is affected by rates mainly through valuations, cost of capital and currency effects. A diversified portfolio remains exposed, but less dependent on a single market or sector.`;
  }

  if (assetClassKey === 'gold') {
    return it
      ? `La componente oro/commodity (${commodities}) puo reagire ai tassi reali e al dollaro. Mantenerla come diversificatore aiuta, ma va evitato un sovrappeso guidato solo dal breve periodo.`
      : `The gold/commodity allocation (${commodities}) can react to real rates and the dollar. Keeping it as a diversifier can help, but a short-term-driven overweight should be avoided.`;
  }

  if (assetClassKey === 'crypto') {
    return it
      ? `La componente crypto (${crypto}) e un satellite ad alta volatilita. I tassi possono influenzarla indirettamente, ma il controllo principale resta il suo peso limitato nel portafoglio.`
      : `The crypto allocation (${crypto}) is a high-volatility satellite. Rates may affect it indirectly, but its limited portfolio weight remains the primary control.`;
  }

  return 'N/A';
}

function buildFallbackRateAnalysis(assetClass = {}, contentLocale = 'it') {
  const it = contentLocale !== 'en';
  const assetClassImpact = {};
  ['equities', 'bonds', 'gold', 'commodities', 'crypto'].forEach((assetClassKey) => {
    const impactLevel = fallbackRateImpactLevel(assetClassKey, assetClass);
    const comment = fallbackRateImpactComment(assetClassKey, impactLevel, assetClass, contentLocale);
    if (impactLevel !== 'NA' || comment !== 'N/A') {
      assetClassImpact[assetClassKey] = {
        impact_level: impactLevel,
        comment,
      };
    }
  });

  const bonds = Number(assetClass.Bonds);
  const equities = Number(assetClass.Equities);
  const commodities = Number(assetClass.Commodities);
  const crypto = Number(assetClass.Crypto);
  const warnings = [];

  if (Number.isFinite(bonds) && bonds > 0) {
    warnings.push({
      region: 'Fixed income',
      comment: it
        ? 'La parte obbligazionaria e il blocco piu esposto a variazioni della curva dei tassi; controllare duration effettiva e valuta degli strumenti resta prioritario.'
        : 'The bond block is the area most exposed to changes in the rate curve; effective duration and instrument currency remain the main controls.',
    });
  }
  if (Number.isFinite(equities) && equities > 0) {
    warnings.push({
      region: 'Global equity',
      comment: it
        ? 'La componente azionaria puo risentire di tassi reali piu alti tramite multipli e cambio, soprattutto sulle aree dove le banche centrali restano restrittive.'
        : 'The equity component can be affected by higher real rates through valuations and currency moves, especially where central banks remain restrictive.',
    });
  }
  if (Number.isFinite(commodities) && commodities > 0) {
    warnings.push({
      region: 'Commodities',
      comment: it
        ? 'Oro e commodity aiutano la diversificazione, ma restano sensibili a dollaro e tassi reali; il peso va mantenuto coerente con il profilo di rischio.'
        : 'Gold and commodities help diversification, but remain sensitive to the dollar and real rates; their weight should stay consistent with the risk profile.',
    });
  }
  if (Number.isFinite(crypto) && crypto > 0) {
    warnings.push({
      region: 'Crypto',
      comment: it
        ? 'La crypto e un satellite ad alta volatilita: non sostituisce oro, obbligazioni o liquidita e deve restare entro il budget previsto dal profilo.'
        : 'Crypto is a high-volatility satellite: it does not replace gold, bonds or cash and must remain within the profile budget.',
    });
  }

  if (!warnings.length) {
    warnings.push({
      region: 'Portfolio',
      comment: it
        ? 'Il portafoglio non mostra una concentrazione evidente in asset class molto sensibili ai tassi, ma va comunque monitorato dopo movimenti rapidi delle curve.'
        : 'The portfolio does not show an obvious concentration in highly rate-sensitive asset classes, but it should still be monitored after rapid curve moves.',
    });
  }

  return {
    interest_rate_analysis: {
      asset_class_impact: assetClassImpact,
      country_specific_warnings: warnings.slice(0, 3),
      recommendations: it
        ? [
            'Verificare che la duration della quota obbligazionaria sia coerente con orizzonte temporale e tolleranza al drawdown.',
            'Controllare il rischio cambio degli strumenti non in valuta base, perche i differenziali di tasso possono amplificare la volatilita del portafoglio.',
            'Mantenere il ribilanciamento sulle soglie definite, evitando modifiche tattiche guidate solo dal movimento recente dei tassi.',
          ]
        : [
            'Check that the duration of the bond allocation is consistent with time horizon and drawdown tolerance.',
            'Monitor currency risk in non-base-currency instruments, because rate differentials can amplify portfolio volatility.',
            'Keep rebalancing tied to defined thresholds and avoid tactical changes driven only by recent rate moves.',
          ],
      summary: it
        ? "Analisi generata con fallback deterministico usando composizione del portafoglio e dati tassi disponibili: l'esposizione ai tassi e guidata soprattutto da obbligazioni, cambio e valutazioni azionarie. La lettura resta prudente e operativa, senza bloccare la diagnosi quando la risposta AI non e parseabile."
        : 'Analysis generated with a deterministic fallback using portfolio composition and available rate data: rate exposure is driven mainly by bonds, currency exposure and equity valuations. The read remains prudent and operational, without blocking the diagnosis when the AI response cannot be parsed.',
    },
  };
}

function normalizeInsightsResponse({ parsedInsights, context, contentLocale, usedInsightsParseFallback }) {
  const rawInsights = ensureRecord(parsedInsights.insights_v2 || parsedInsights);
  const rawOverview = ensureRecord(rawInsights.analysis_overview);
  const rawDecisionPulse = ensureRecord(rawInsights.decision_pulse);
  const rawRiskSignals = ensureRecord(rawInsights.risk_signals);
  const rawPortfolioSummary = ensureRecord(rawInsights.portfolio_summary);
  const rawScenarioFrame = ensureRecord(rawInsights.scenario_frame);
  const rawTechnicalNotes = ensureRecord(rawInsights.technical_notes);

  const assetClass = ensureRecord(context.investmentAllocation?.asset_class);
  const currencyExposure = ensureRecord(context.investmentAllocation?.currency_exposure);
  const diagonalVol = toFiniteNumber(context.investmentAllocation?.portfolio_volatility?.diagonal_portfolio_volatility, 2);
  const concentrationIndex = computeAssetClassConcentrationIndex(assetClass);
  const fxRiskSignal = buildFxRiskSignal({
    rawSignal: rawRiskSignals.currency_risk,
    context,
    contentLocale,
  });
  const equityWeight = toFiniteNumber(assetClass.Equities, 1);
  const equityStressImpact = typeof equityWeight === 'number' ? Number((equityWeight * -0.4).toFixed(1)) : null;
  const diagnosisEvidence = ensureRecord(context.diagnosisEvidence || context.investmentAllocation?.diagnosis_evidence);
  const standardClassificationCoverage = toFiniteNumber(diagnosisEvidence.classified_standard_asset_classes_weight_pct, 1);
  const outsideStandardWeight = toFiniteNumber(diagnosisEvidence.outside_standard_asset_classes_weight_pct, 1);
  const explicitStructuredWeight = toFiniteNumber(diagnosisEvidence.explicitly_structured_weight_pct, 1);
  const volatilityCoverage = toFiniteNumber(diagnosisEvidence.volatility_coverage_weight_pct, 1);
  // The displayed value is the diagonal estimate, not the weighted average of
  // holding volatilities. Keep its explanation and level on the same metric.
  const volatilityComment =
    typeof diagonalVol !== 'number'
      ? contentLocale === 'en'
        ? 'Volatility cannot be estimated from the available data.'
        : 'La volatilità non è stimabile con i dati disponibili.'
      : contentLocale === 'en'
      ? `Volatility estimate: ${diagonalVol}%, calculated without correlations between holdings. ${
          typeof volatilityCoverage === 'number'
            ? `Available data cover ${volatilityCoverage}% of portfolio weight.`
            : 'Data coverage is unavailable.'
        } This approximation may understate or overstate actual portfolio volatility.`
      : `Stima di volatilità: ${diagonalVol}%, calcolata senza correlazioni tra gli strumenti. ${
          typeof volatilityCoverage === 'number'
            ? `I dati disponibili coprono il ${volatilityCoverage}% del peso del portafoglio.`
            : 'La copertura dei dati non è disponibile.'
        } Questa approssimazione può sottostimare o sovrastimare la volatilità effettiva del portafoglio.`;
  const directCashWeight = toFiniteNumber(diagnosisEvidence.direct_cash_weight_pct, 2);
  const equityStressIsMeasurable = typeof equityStressImpact === 'number';
  const equityStressComment = equityStressIsMeasurable
    ? contentLocale === 'en'
      ? `Mechanical scenario: a -40% equity shock with all other components unchanged implies an estimated ${equityStressImpact}% portfolio impact. This is not a forecast.`
      : `Scenario meccanico: uno shock del -40% sulla componente azionaria, con le altre componenti invariate, implica un impatto stimato del ${equityStressImpact}% sul portafoglio. Non è una previsione.`
    : contentLocale === 'en'
    ? 'Equity stress is unavailable because the saved economic allocation does not contain a measurable equity weight.'
    : 'Lo stress azionario non è disponibile perché la composizione economica salvata non contiene un peso azionario misurabile.';

  const normalized = {
    analysis_overview: {
      summary: compactNarrative(pickString(rawOverview.summary), { maxChars: 420, maxSentences: 3 }),
      portfolio_resilience_score: normalizeScoreOutOfTen(rawOverview.portfolio_resilience_score),
      qualitative_resilience_score: normalizeScoreOutOfTen(rawOverview.qualitative_resilience_score),
      confidence: normalizeConfidence(rawOverview.confidence),
    },
    decision_pulse: {
      key_strength: pickString(
        rawDecisionPulse.key_strength,
        Array.isArray(rawPortfolioSummary.key_strengths) ? rawPortfolioSummary.key_strengths[0] : null
      ),
      key_risk: pickString(
        rawDecisionPulse.key_risk,
        Array.isArray(rawPortfolioSummary.key_weaknesses) ? rawPortfolioSummary.key_weaknesses[0] : null
      ),
      priority_action: pickString(rawDecisionPulse.priority_action),
    },
    risk_signals: {
      volatility: {
        level: levelFromThreshold(diagonalVol, { lowMax: 5, moderateMax: 10 }),
        value_pct: diagonalVol,
        comment: volatilityComment,
      },
      concentration: {
        level:
          concentrationIndex === null
            ? 'not_measurable'
            : levelFromThreshold(concentrationIndex, { lowMax: 30, moderateMax: 55 }),
        value: concentrationIndex,
        comment: fallbackConcentrationComment(concentrationIndex, assetClass, contentLocale),
      },
      currency_risk: {
        level: fxRiskSignal.level,
        fx_shock_5pct_pct: fxRiskSignal.fx_shock_5pct_pct,
        comment: fxRiskSignal.comment,
      },
      equity_stress: {
        level: equityStressIsMeasurable
          ? levelFromThreshold(Math.abs(equityStressImpact), { lowMax: 8, moderateMax: 18 })
          : 'not_measurable',
        estimated_impact_pct: equityStressImpact,
        estimated_impact_range: null,
        comment: equityStressComment,
      },
    },
    portfolio_summary: {
      key_strengths: cleanTextArray(rawPortfolioSummary.key_strengths, 3),
      key_weaknesses: cleanPortfolioWeaknesses(rawPortfolioSummary.key_weaknesses, 3),
    },
    scenario_frame: {
      optimistic: compactScenarioNarrative(pickString(rawScenarioFrame.optimistic), {
        maxSentences: 2,
        preserveSentences: true,
      }),
      neutral: compactScenarioNarrative(pickString(rawScenarioFrame.neutral), { maxSentences: 2, preserveSentences: true }),
      pessimistic: compactScenarioNarrative(pickString(rawScenarioFrame.pessimistic), {
        maxSentences: 2,
        preserveSentences: true,
      }),
    },
    recommended_actions: cleanActionItems(rawInsights.recommended_actions, 3),
    technical_notes: {
      limitations: cleanTextArray(rawTechnicalNotes.limitations, 3),
      notes: cleanTextArray(rawTechnicalNotes.notes, 3),
    },
  };

  if (usedInsightsParseFallback || normalized.analysis_overview.summary === 'N/A') {
    const riskLevels = [
      normalized.risk_signals.volatility.level,
      normalized.risk_signals.concentration.level,
      normalized.risk_signals.currency_risk.level,
      normalized.risk_signals.equity_stress.level,
    ];
    const highRiskCount = riskLevels.filter((level) => level === 'high').length;
    const moderateRiskCount = riskLevels.filter((level) => level === 'moderate').length;
    const fallbackScore = highRiskCount >= 2 ? 5.8 : highRiskCount === 1 ? 6.4 : moderateRiskCount >= 2 ? 7 : 7.4;
    const localeIsEnglish = contentLocale === 'en';

    normalized.analysis_overview.summary = localeIsEnglish
      ? 'The diagnosis was rebuilt from server-side portfolio metrics because the AI response was not valid JSON. The portfolio remains analyzable: the main controls are volatility, concentration, currency exposure and equity stress.'
      : 'La diagnosi e stata ricostruita dalle metriche server-side perche la risposta AI non era un JSON valido. Il portafoglio resta analizzabile: i controlli principali sono volatilita, concentrazione, rischio cambio e stress azionario.';
    normalized.analysis_overview.portfolio_resilience_score =
      normalized.analysis_overview.portfolio_resilience_score ?? fallbackScore;
    normalized.analysis_overview.qualitative_resilience_score =
      normalized.analysis_overview.qualitative_resilience_score ?? fallbackScore;
    normalized.analysis_overview.confidence = 'medium';
    normalized.decision_pulse.key_strength = localeIsEnglish
      ? 'The portfolio can still be assessed through complete quantitative metrics.'
      : 'Il portafoglio resta leggibile attraverso metriche quantitative complete.';
    normalized.decision_pulse.key_risk = localeIsEnglish
      ? 'The richest narrative layer was degraded because the AI output was malformed.'
      : 'La lettura narrativa piu ricca e degradata perche l output AI era malformato.';
    normalized.scenario_frame.optimistic = localeIsEnglish
      ? 'If risk assets hold up, the portfolio should benefit mainly through the equity component while diversified bond exposure helps smooth the path.'
      : 'Se gli asset rischiosi tengono, il portafoglio dovrebbe beneficiare soprattutto dalla componente azionaria, mentre la diversificazione obbligazionaria aiuta a smussare il percorso.';
    normalized.scenario_frame.neutral = localeIsEnglish
      ? 'In a sideways regime, discipline on weights and currency exposure matters more than tactical changes.'
      : 'In uno scenario laterale, la disciplina sui pesi e sul rischio cambio conta piu di modifiche tattiche frequenti.';
    normalized.scenario_frame.pessimistic = localeIsEnglish
      ? 'In a risk-off phase, equity stress and currency moves are the main variables to monitor before changing the plan.'
      : 'In una fase risk-off, stress azionario e movimenti valutari sono le variabili principali da monitorare prima di cambiare piano.';
    normalized.technical_notes.limitations = [
      localeIsEnglish
        ? 'Fallback diagnosis used because the AI response was not valid JSON.'
        : 'Diagnosi fallback usata perche la risposta AI non era un JSON valido.',
    ];
    normalized.technical_notes.notes = [
      localeIsEnglish
        ? 'Values are derived from portfolio metrics already computed by the server.'
        : 'I valori derivano dalle metriche di portafoglio gia calcolate dal server.',
    ];
  }

  if (normalized.analysis_overview.confidence === 'high' && normalized.technical_notes.limitations.length) {
    normalized.analysis_overview.confidence = 'medium';
  }

  if (fxRiskSignal.limitation) {
    normalized.technical_notes.limitations = [
      fxRiskSignal.limitation,
      ...normalized.technical_notes.limitations.filter((item) => item !== fxRiskSignal.limitation),
    ].slice(0, 3);
    if (normalized.analysis_overview.confidence === 'high') {
      normalized.analysis_overview.confidence = 'medium';
    }
  }

  const localeIsEnglish = contentLocale === 'en';
  const hasMismatchedDirectCashClaim = (value) => {
    if (typeof directCashWeight !== 'number') return false;
    const text = String(value || '');
    if (!/(?:liquidit[aà]|liquidity|cash)/i.test(text) || !/(?:esplicit|direct)/i.test(text)) return false;
    const claimedPercentages = text
      .split('%')
      .slice(0, -1)
      .map((segment) => segment.trim().split(/\s+/).pop())
      .map((token) => Number(String(token || '').replace(',', '.')));
    return claimedPercentages.some((valuePct) => Number.isFinite(valuePct) && Math.abs(valuePct - directCashWeight) > 0.1);
  };
  normalized.portfolio_summary.key_strengths = normalized.portfolio_summary.key_strengths.filter(
    (item) => !hasMismatchedDirectCashClaim(item)
  );
  if (hasMismatchedDirectCashClaim(normalized.decision_pulse.key_strength)) {
    normalized.decision_pulse.key_strength =
      normalized.portfolio_summary.key_strengths[0] ||
      (localeIsEnglish
        ? `Direct cash is ${directCashWeight}% of portfolio weight; money-market instruments are reported separately.`
        : `La cassa diretta è pari al ${directCashWeight}% del peso; gli strumenti monetari sono riportati separatamente.`);
  }

  if (typeof volatilityCoverage === 'number' && volatilityCoverage < 100) {
    const observedVolatility = normalized.risk_signals.volatility.value_pct;
    normalized.risk_signals.volatility.level = 'not_measurable';
    normalized.risk_signals.volatility.comment = localeIsEnglish
      ? `Observed volatility is ${
          typeof observedVolatility === 'number' ? `${observedVolatility}%` : 'available only as a partial measure'
        } on ${volatilityCoverage}% of portfolio weight. The assessment for the portfolio as a whole is not conclusive.`
      : `La volatilità osservata è ${
          typeof observedVolatility === 'number' ? `${observedVolatility}%` : 'disponibile solo come misura parziale'
        } sul ${volatilityCoverage}% del peso. Il giudizio sul portafoglio complessivo non è conclusivo.`;
    if (normalized.analysis_overview.confidence === 'high') normalized.analysis_overview.confidence = 'medium';

    const claimsFullPortfolioVolatility = (value) => {
      const text = String(value || '').toLowerCase();
      const fullPortfolioPhrases = [
        'intero portafoglio',
        'intero il portafoglio',
        'portafoglio complessivo',
        'whole portfolio',
        'portfolio as a whole',
        'entire portfolio',
        'full portfolio',
      ];
      return text.includes('volatil') && fullPortfolioPhrases.some((phrase) => text.includes(phrase));
    };
    normalized.portfolio_summary.key_strengths = normalized.portfolio_summary.key_strengths.filter(
      (item) => !claimsFullPortfolioVolatility(item)
    );
    if (claimsFullPortfolioVolatility(normalized.decision_pulse.key_strength)) {
      normalized.decision_pulse.key_strength =
        normalized.portfolio_summary.key_strengths[0] ||
        (localeIsEnglish
          ? `Volatility evidence is explicitly limited to ${volatilityCoverage}% of portfolio weight.`
          : `L'evidenza di volatilità è esplicitamente limitata al ${volatilityCoverage}% del peso del portafoglio.`);
    }
  }

  const durationEvidence = ensureRecord(diagnosisEvidence.duration);
  const bondWeight = toFiniteNumber(durationEvidence.bond_weight_pct, 1);
  const durationCoverage = toFiniteNumber(durationEvidence.coverage_pct_of_bond_weight, 1);
  const evidenceLimitations = [];

  if (typeof explicitStructuredWeight === 'number' && explicitStructuredWeight > 0) {
    evidenceLimitations.push(
      localeIsEnglish
        ? `${explicitStructuredWeight}% is explicitly identified as structured products; payoff, barrier, issuer and exit-condition data are required before assessing resilience or proposing sales.`
        : `Il ${explicitStructuredWeight}% è identificato come prodotti strutturati; servono payoff, barriera, emittente e condizioni di uscita prima di valutarne la resilienza o proporne la vendita.`
    );
  }

  if (typeof outsideStandardWeight === 'number' && outsideStandardWeight > 0) {
    let text = localeIsEnglish
      ? `${outsideStandardWeight}% of portfolio weight is outside the standard asset-class analysis perimeter.`
      : `Il ${outsideStandardWeight}% del peso è fuori dal perimetro di analisi delle classi standard.`;
    if (typeof explicitStructuredWeight === 'number' && explicitStructuredWeight > 0) {
      text += localeIsEnglish
        ? ` ${explicitStructuredWeight}% is explicitly identified as structured instruments.`
        : ` Il ${explicitStructuredWeight}% è identificato esplicitamente come strumenti strutturati.`;
    }
    evidenceLimitations.push(text);
  }

  if (typeof bondWeight === 'number' && bondWeight > 0 && typeof durationCoverage === 'number' && durationCoverage < 100) {
    evidenceLimitations.push(
      localeIsEnglish
        ? `Explicit duration evidence covers ${durationCoverage}% of bond weight; no conclusion is inferred from product names.`
        : `La duration esplicita copre il ${durationCoverage}% del peso obbligazionario; nessuna conclusione è dedotta dai nomi dei prodotti.`
    );
  }

  if (evidenceLimitations.length) {
    normalized.technical_notes.limitations = [
      ...(fxRiskSignal.limitation ? [fxRiskSignal.limitation] : []),
      ...evidenceLimitations,
      ...normalized.technical_notes.limitations.filter(
        (item) => item !== fxRiskSignal.limitation && !evidenceLimitations.includes(item)
      ),
    ].slice(0, 3);
    if (normalized.analysis_overview.confidence === 'high') normalized.analysis_overview.confidence = 'medium';
  }

  if (
    typeof explicitStructuredWeight === 'number' &&
    explicitStructuredWeight > 0 &&
    ((typeof durationCoverage === 'number' && durationCoverage < 100) || fxRiskSignal.evidenceStatus === 'partial')
  ) {
    normalized.analysis_overview.summary = localeIsEnglish
      ? `Available series, covering ${
          typeof volatilityCoverage === 'number' ? volatilityCoverage : 0
        }% of portfolio weight, show contained historical fluctuations, but overall resilience cannot be assessed with high confidence: ${explicitStructuredWeight}% is in structured products without complete payoff and barrier data, bond-duration coverage is ${
          typeof durationCoverage === 'number' ? durationCoverage : 0
        }%, and currency lookthrough is incomplete.`
      : `Le serie disponibili, coperte sul ${
          typeof volatilityCoverage === 'number' ? volatilityCoverage : 0
        }% del peso del portafoglio, mostrano oscillazioni storiche contenute, ma la resilienza complessiva non è valutabile con confidenza elevata: il ${explicitStructuredWeight}% è in prodotti strutturati senza dati completi su payoff e barriere, la copertura della duration obbligazionaria è ${
          typeof durationCoverage === 'number' ? durationCoverage : 0
        }% e il look-through valutario è incompleto.`;
    normalized.analysis_overview.confidence = 'low';
    if (typeof normalized.analysis_overview.qualitative_resilience_score === 'number') {
      normalized.analysis_overview.qualitative_resilience_score = Math.min(
        normalized.analysis_overview.qualitative_resilience_score,
        5
      );
    }
  }

  if (typeof standardClassificationCoverage === 'number' && standardClassificationCoverage < 100) {
    const coverageText = localeIsEnglish
      ? `Standard asset-class coverage: ${standardClassificationCoverage}%.`
      : `Copertura delle classi standard: ${standardClassificationCoverage}%.`;
    if (!normalized.risk_signals.concentration.comment.includes(coverageText)) {
      normalized.risk_signals.concentration.comment =
        `${normalized.risk_signals.concentration.comment} ${coverageText}`.trim();
    }
    if (normalized.analysis_overview.confidence === 'high') normalized.analysis_overview.confidence = 'medium';
  }

  const hasPartialClientEvidence =
    (typeof volatilityCoverage === 'number' && volatilityCoverage < 100) ||
    (typeof standardClassificationCoverage === 'number' && standardClassificationCoverage < 100) ||
    (typeof explicitStructuredWeight === 'number' && explicitStructuredWeight > 0);
  if (hasPartialClientEvidence) {
    const bondsWeight = toFiniteNumber(assetClass.Bonds, 2);
    const equitiesWeight = toFiniteNumber(assetClass.Equities, 2);
    const observations = [];
    if (typeof bondsWeight === 'number') {
      observations.push(
        localeIsEnglish
          ? `Bonds account for ${bondsWeight}% of the portfolio. This share alone does not establish a low level of risk.`
          : `Le obbligazioni rappresentano il ${bondsWeight}% del portafoglio. Questa quota, da sola, non dimostra un rischio contenuto.`
      );
    }
    if (typeof volatilityCoverage === 'number' && volatilityCoverage > 0) {
      observations.push(
        localeIsEnglish
          ? `Historical fluctuation data are available for ${volatilityCoverage}% of the portfolio; they do not establish the risk of the whole portfolio.`
          : `I dati sulle oscillazioni storiche sono disponibili per il ${volatilityCoverage}% del portafoglio; non bastano a valutarne il rischio complessivo.`
      );
    }
    if (typeof equitiesWeight === 'number') {
      observations.push(
        localeIsEnglish
          ? `Equities account for ${equitiesWeight}% of the portfolio and participate in both stock-market gains and losses.`
          : `Le azioni rappresentano il ${equitiesWeight}% del portafoglio e partecipano sia ai rialzi sia ai ribassi dei mercati.`
      );
    }
    normalized.portfolio_summary.key_strengths = observations.slice(0, 3);
    normalized.decision_pulse.key_strength = observations[0] || 'N/A';
    normalized.analysis_overview.portfolio_resilience_score = null;
    normalized.analysis_overview.qualitative_resilience_score = null;
  }

  if (!normalized.recommended_actions.length) {
    normalized.recommended_actions = buildFallbackInsightsActions({
      currencyRiskLevel: normalized.risk_signals.currency_risk.level,
      concentrationLevel: normalized.risk_signals.concentration.level,
      equityStressLevel: normalized.risk_signals.equity_stress.level,
      contentLocale,
    });
  }

  if (normalized.decision_pulse.priority_action === 'N/A' && normalized.recommended_actions[0]?.action) {
    normalized.decision_pulse.priority_action = normalized.recommended_actions[0].action;
  }

  if (
    normalized.recommended_actions[0]?.action &&
    /liquidit|liquid/i.test(normalized.decision_pulse.priority_action) &&
    !/liquidit|liquid/i.test(normalized.recommended_actions[0].action)
  ) {
    normalized.decision_pulse.priority_action = normalized.recommended_actions[0].action;
  }

  const narrativeEvidence = buildPortfolioNarrativeEvidence(context);
  const narrativeValidator = createPortfolioNarrativeValidator({ evidence: narrativeEvidence, locale: contentLocale });
  const validateTree = (value, subject) => {
    if (typeof value === 'string') return narrativeValidator.validate(value, { subject });
    if (Array.isArray(value)) return value.map((item) => validateTree(item, subject));
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          validateTree(item, ['rationale', 'tradeoff'].includes(key) ? value.action : undefined),
        ])
      );
    return value;
  };
  Object.keys(normalized).forEach((key) => {
    normalized[key] = validateTree(normalized[key]);
  });
  if (!narrativeEvidence.investorProfile.available) {
    const profileLimitation = localeIsEnglish
      ? 'Investor questionnaire unavailable: this is a portfolio-composition diagnosis, not an assessment of suitability for the investor.'
      : 'Questionario dell’investitore non disponibile: questa è una diagnosi della composizione, non una valutazione di adeguatezza per l’investitore.';
    const { limitations } = normalized.technical_notes;
    if (limitations.length < 3) limitations.push(profileLimitation);
    else limitations[2] = `${limitations[2]} ${profileLimitation}`;
  }

  return {
    analysis_overview: normalized.analysis_overview,
    decision_pulse: normalized.decision_pulse,
    risk_signals: normalized.risk_signals,
    portfolio_summary: normalized.portfolio_summary,
    scenario_frame: normalized.scenario_frame,
    recommended_actions: normalized.recommended_actions,
    technical_notes: normalized.technical_notes,
    client_report_evidence: {
      narrative_evidence: narrativeEvidence,
      corrected_narrative_categories: [...narrativeValidator.rejected],
      economic_allocation: assetClass,
      economic_allocation_source: 'saved_portfolio',
      standard_classification_coverage_pct: standardClassificationCoverage,
      outside_standard_classification_pct: outsideStandardWeight,
      explicitly_structured_pct: explicitStructuredWeight,
      structured_is_included_in_outside_standard:
        typeof explicitStructuredWeight === 'number' &&
        explicitStructuredWeight > 0 &&
        typeof outsideStandardWeight === 'number' &&
        outsideStandardWeight >= explicitStructuredWeight,
      volatility_coverage_pct: volatilityCoverage,
      direct_cash_pct: directCashWeight,
      concentration_index: concentrationIndex,
      concentration_method: 'hhi_saved_economic_allocation',
      client_scores_available: hasPartialClientEvidence === false,
    },
    quantitative_analysis: {
      correlation_matrix: {},
      drawdown_analysis: {},
      interest_rate_sensitivity: {},
      monte_carlo_simulation: {},
      beta_market_sensitivity: {},
      black_swan_event_impact: {
        equity_market_crash_impact: {
          estimated_portfolio_impact: normalized.risk_signals.equity_stress.estimated_impact_pct,
          estimated_portfolio_impact_range: normalized.risk_signals.equity_stress.estimated_impact_range,
          assessment: normalized.risk_signals.equity_stress.comment,
        },
      },
      portfolio_concentration: {
        concentration_index: normalized.risk_signals.concentration.value,
        assessment: normalized.risk_signals.concentration.comment,
      },
      currency_risk: {
        currency_allocation: currencyExposure,
        quote_currency_distribution: ensureRecord(context.investmentAllocation?.quote_currency_distribution),
        evidence_status: fxRiskSignal.evidenceStatus,
        risk_level: normalized.risk_signals.currency_risk.level,
        benchmark_deviation: 'NA',
        fx_5pct_depreciation_impact: normalized.risk_signals.currency_risk.fx_shock_5pct_pct,
        risk_warning: normalized.risk_signals.currency_risk.comment,
        mitigation_tips: normalized.recommended_actions.map((item) => item.action),
      },
      final_consideration: {
        summary: normalized.analysis_overview.summary,
        portfolio_resilience_score: normalized.analysis_overview.portfolio_resilience_score,
      },
    },
    qualitative_analysis: {
      portfolio_summary: normalized.portfolio_summary,
      market_forecast_impact: normalized.scenario_frame,
      strategic_recommendations: normalized.recommended_actions,
      defensive_strategies: [],
      final_consideration: {
        summary: normalized.analysis_overview.summary,
        qualitative_resilience_score: normalized.analysis_overview.qualitative_resilience_score,
      },
    },
  };
}

/**
 * Costruisce la diagnosi AI decision-useful del portfolio salvato.
 * Usato da POST /api/v1/portfolio/insights mantenendo cache, fallback e response shape.
 */
async function buildPortfolioInsightsResult({
  db,
  emailNorm,
  doc,
  investorDefaults,
  macroText,
  contentLocale,
  aiSetup,
  aiService,
  logger,
  logRequest,
  buildSavedPortfolioAnalysisContext,
  decisionUsefulInsightsPrompt,
  buildPortfolioAiFingerprint,
  findFreshAiSnapshot,
  saveAiSnapshot,
  serializeAiSnapshotMeta,
  withAiSnapshotMeta,
  mergeE2ERequestContext,
  safeJsonParse,
} = {}) {
  const portfolioId = String(doc._id);
  const portfolioFingerprint = buildDiagnosisAiFingerprint(doc, {
    segment: 'insights',
    investorDefaults,
    macroText,
    contentLocale,
    buildPortfolioAiFingerprint,
  });
  const cachedSnapshot = await findFreshAiSnapshot(db, {
    emailNorm,
    portfolioId,
    type: 'diagnosis',
    segment: 'insights',
    portfolioFingerprint,
  });

  if (cachedSnapshot) {
    const meta = serializeAiSnapshotMeta(cachedSnapshot, {
      source: 'cache',
      type: 'diagnosis',
      segment: 'insights',
      portfolioFingerprint,
    });
    return serviceResult(200, withAiSnapshotMeta(cachedSnapshot.value, meta));
  }

  const context = await buildSavedPortfolioAnalysisContext({
    db,
    doc,
    investorDefaults,
    emailNorm,
    portfolioId,
    macroText,
    contentLocale,
  });

  const prompt = appendSavedPortfolioAnalysisGuardrails(
    decisionUsefulInsightsPrompt(
      aiSetup?.engine || 'ChatGPT',
      context.legacyPortfolio.assets,
      context.investmentAllocation,
      contentLocale
    ),
    context,
    'insights'
  );

  const insightsResponse = await mergeE2ERequestContext({ aiPurpose: 'diagnosis' }, () =>
    aiService.invokeAI(aiSetup, prompt, 'You are an expert portfolio risk editor.')
  );

  if (!insightsResponse) {
    throw new Error('AI response is empty or null');
  }

  let parsedInsights = null;
  let usedInsightsParseFallback = false;
  try {
    parsedInsights = safeJsonParse(insightsResponse);
  } catch (parseError) {
    usedInsightsParseFallback = true;
    parsedInsights = {};
    logger.info('portfolio -> /insights AI JSON parse fallback: %s', parseError?.message || String(parseError));
  }
  if (!parsedInsights) {
    usedInsightsParseFallback = true;
    parsedInsights = {};
  }

  const responseFormatted = normalizeInsightsResponse({
    parsedInsights,
    context,
    contentLocale,
    usedInsightsParseFallback,
  });

  const savedSnapshot = await saveAiSnapshot(db, {
    emailNorm,
    portfolioId,
    type: 'diagnosis',
    segment: 'insights',
    portfolioFingerprint,
    value: responseFormatted,
    portfolioUpdatedAt: doc?.updatedAt || null,
    portfolioContextRevision: doc.contextRevision || 0,
    model: aiSetup?.model || null,
  });
  const meta = serializeAiSnapshotMeta(savedSnapshot, {
    source: 'generated',
    type: 'diagnosis',
    segment: 'insights',
    portfolioFingerprint,
  });

  logRequest(
    'portfolio -> /insights',
    {
      aiSetup,
      portfolio: context.legacyPortfolio,
      investment_allocation: context.investmentAllocation,
    },
    `Insights Prompt: ${prompt}`,
    responseFormatted
  );

  return serviceResult(200, withAiSnapshotMeta(responseFormatted, meta));
}

function normalizeRateResponse(parsedResponse, rateAssetClass, context, contentLocale) {
  const rawRateAnalysis = ensureRecord(parsedResponse?.interest_rate_analysis);
  const rawAssetImpact = ensureRecord(rawRateAnalysis.asset_class_impact);
  const diagnosisEvidence = ensureRecord(context?.diagnosisEvidence || context?.investmentAllocation?.diagnosis_evidence);
  const durationEvidence = ensureRecord(diagnosisEvidence.duration);
  const bondWeight = toFiniteNumber(durationEvidence.bond_weight_pct, 1);
  const durationCoverage = toFiniteNumber(durationEvidence.coverage_pct_of_bond_weight, 1);
  const standardClassificationCoverage = toFiniteNumber(diagnosisEvidence.classified_standard_asset_classes_weight_pct, 1);
  const equitiesWeight = toFiniteNumber(context?.investmentAllocation?.asset_class?.Equities, 1);
  const durationEvidenceIsPartial =
    typeof bondWeight === 'number' && bondWeight > 0 && typeof durationCoverage === 'number' && durationCoverage < 100;
  const rateEvidence = context?.rateEvidence || buildRateEvidence();
  const narrativeEvidence = buildPortfolioNarrativeEvidence(context);
  const portfolioValidator = createPortfolioNarrativeValidator({ evidence: narrativeEvidence, locale: contentLocale });
  const { validate: validateRateNarrative, rejected } = createRateNarrativeValidator({
    durationPartial: durationEvidenceIsPartial,
    locale: contentLocale,
    qualitativeOnly: Boolean(context?.rateEvidence),
  });
  const validateNarrative = (value) => portfolioValidator.validate(validateRateNarrative(value));
  const normalizedAssetImpact = {};

  ['equities', 'bonds', 'gold', 'commodities', 'crypto'].forEach((assetClassKey) => {
    const rawItem = ensureRecord(rawAssetImpact[assetClassKey]);
    const equityEvidenceIsPartial =
      assetClassKey === 'equities' &&
      typeof standardClassificationCoverage === 'number' &&
      standardClassificationCoverage < 100 &&
      !(
        typeof narrativeEvidence.classifiedEquitiesWeightPct === 'number' &&
        typeof equitiesWeight === 'number' &&
        narrativeEvidence.classifiedEquitiesWeightPct >= equitiesWeight - 1e-6
      );
    const cryptoOutsideStandard = assetClassKey === 'crypto' && narrativeEvidence.explicitCryptoWeightPct > 0;
    let impactLevel = cryptoOutsideStandard
      ? 'NA'
      : (assetClassKey === 'bonds' && durationEvidenceIsPartial) || equityEvidenceIsPartial
      ? 'Not measurable'
      : normalizeRateImpactLevel(rawItem.impact_level, fallbackRateImpactLevel(assetClassKey, rateAssetClass));
    let comment;
    if (cryptoOutsideStandard) {
      comment =
        contentLocale === 'en'
          ? `The explicitly identified crypto allocation is ${narrativeEvidence.explicitCryptoWeightPct}% and lies outside the standard rate-sensitivity model; this does not invalidate the classified equity allocation.`
          : `La componente crypto identificata esplicitamente è il ${narrativeEvidence.explicitCryptoWeightPct}% ed è fuori dal modello standard di sensibilità ai tassi; ciò non invalida la componente azionaria classificata.`;
    } else if (assetClassKey === 'bonds' && durationEvidenceIsPartial) {
      comment =
        contentLocale === 'en'
          ? `Bonds represent ${bondWeight}% of the portfolio. Interest-rate changes can affect their value, but the available information is insufficient to quantify this effect across all bonds held.`
          : `Le obbligazioni rappresentano il ${bondWeight}% del portafoglio. I tassi possono influenzarne il valore, ma i dati disponibili non permettono di quantificare questo effetto su tutti i titoli detenuti.`;
    } else if (equityEvidenceIsPartial) {
      comment =
        contentLocale === 'en'
          ? `The saved economic view reports ${
              typeof equitiesWeight === 'number' ? `${equitiesWeight}%` : 'an equity allocation'
            }, but standard classification covers ${standardClassificationCoverage}% of portfolio weight. Equity sensitivity to rates cannot therefore be measured reliably.`
          : `La vista economica salvata indica ${
              typeof equitiesWeight === 'number' ? `il ${equitiesWeight}% in azioni` : 'una componente azionaria'
            }, ma la classificazione standard copre il ${standardClassificationCoverage}% del peso. La sensibilità delle azioni ai tassi non è quindi misurabile con affidabilità.`;
    } else {
      comment = compactScenarioNarrative(validateNarrative(rawItem.comment), {
        maxChars: 320,
        maxSentences: 2,
      });
    }

    // A model rating or allocation-based default is unsupported once its
    // explanation has been removed; do not leave High/Medium beside N/A.
    if (comment === 'N/A') impactLevel = 'NA';
    if (impactLevel !== 'NA' || comment !== 'N/A') {
      normalizedAssetImpact[assetClassKey] = {
        impact_level: impactLevel,
        comment,
      };
    }
  });

  const narrativeSummary = compactScenarioNarrative(validateNarrative(rawRateAnalysis.summary), {
    maxChars: 420,
    maxSentences: 3,
  });
  const summaryParts = [
    nominalRateSentence(rateEvidence, contentLocale),
    narrativeSummary === 'N/A' ? '' : narrativeSummary,
  ];
  if (durationEvidenceIsPartial) {
    summaryParts.push(
      contentLocale === 'en'
        ? `Interest-rate changes can affect the bonds held, which represent ${bondWeight}% of the portfolio; the available information is insufficient to quantify this effect.`
        : `I tassi possono influenzare il valore delle obbligazioni, che rappresentano il ${bondWeight}% del portafoglio; i dati disponibili non permettono di quantificare questo effetto.`
    );
  }
  const summary =
    summaryParts.filter(Boolean).join(' ') ||
    (contentLocale === 'en'
      ? 'Rate sensitivity is unavailable from the supplied evidence.'
      : 'La sensibilità ai tassi non è disponibile dalle evidenze fornite.');
  const recommendations = cleanRateRecommendations(rawRateAnalysis.recommendations, 3)
    .map(validateNarrative)
    .filter((recommendation) => recommendation !== 'N/A');
  if (durationEvidenceIsPartial && !recommendations.length) {
    recommendations.push(
      contentLocale === 'en'
        ? 'Monitor interest-rate movements and the prices of the bond holdings, and obtain verified duration data before quantifying their price sensitivity.'
        : 'Monitorare i movimenti dei tassi e i prezzi degli strumenti obbligazionari e acquisire dati verificati di duration prima di quantificarne la sensibilità di prezzo.'
    );
  }

  return {
    interest_rate_analysis: {
      asset_class_impact: normalizedAssetImpact,
      country_specific_warnings: cleanRateWarningItems(rawRateAnalysis.country_specific_warnings, 3)
        .filter((warning) => {
          if (!context?.rateEvidence) return true;
          const region = String(warning.region || '')
            .trim()
            .toLowerCase();
          const matched = Object.entries(narrativeEvidence.economicGeography.weights).some(
            ([name, weight]) => name.trim().toLowerCase() === region && Number(weight) > 0
          );
          if (!matched) rejected.add('unsupported_country_exposure');
          return matched;
        })
        .map((warning) => ({
          ...warning,
          comment: validateNarrative(warning.comment),
          ...(context?.rateEvidence
            ? {
                exposureSource: 'verified_underlying_geography',
                geographyCoveragePct: narrativeEvidence.economicGeography.coveragePct,
              }
            : {}),
        }))
        .filter((warning) => warning.comment !== 'N/A'),
      recommendations,
      summary,
      evidence: {
        ...rateEvidence,
        portfolioExposure: narrativeEvidence,
        omittedNarrativeCategories: [...new Set([...rejected, ...portfolioValidator.rejected])],
      },
    },
  };
}

/**
 * Costruisce l'analisi AI di impatto tassi del portfolio salvato.
 * Usato da POST /api/v1/portfolio/interest-rates-check senza cambiare cache o contratto di risposta.
 */
async function buildInterestRatesCheckResult({
  db,
  emailNorm,
  doc,
  investorDefaults,
  macroText,
  contentLocale,
  aiSetup,
  aiService,
  financialDataService,
  logger,
  logRequest,
  buildSavedPortfolioAnalysisContext,
  interestRatesPrompt,
  buildPortfolioAiFingerprint,
  findFreshAiSnapshot,
  saveAiSnapshot,
  serializeAiSnapshotMeta,
  withAiSnapshotMeta,
  mergeE2ERequestContext,
  safeJsonParse,
  filterAssetClassImpact,
  removeEmptyArrays,
} = {}) {
  const portfolioId = String(doc._id);
  const portfolioFingerprint = buildDiagnosisAiFingerprint(doc, {
    segment: 'rates',
    investorDefaults,
    macroText,
    contentLocale,
    buildPortfolioAiFingerprint,
  });
  const cachedSnapshot = await findFreshAiSnapshot(db, {
    emailNorm,
    portfolioId,
    type: 'diagnosis',
    segment: 'rates',
    portfolioFingerprint,
  });

  if (cachedSnapshot) {
    const meta = serializeAiSnapshotMeta(cachedSnapshot, {
      source: 'cache',
      type: 'diagnosis',
      segment: 'rates',
      portfolioFingerprint,
    });
    return serviceResult(200, withAiSnapshotMeta(cachedSnapshot.value, meta));
  }

  const interestRates = await financialDataService.getInterestRates();
  if (!hasInterestRatesPayload(interestRates)) {
    throw new Error('Unable to fetch interest rates from financial data service.');
  }

  const context = await buildSavedPortfolioAnalysisContext({
    db,
    doc,
    investorDefaults,
    emailNorm,
    portfolioId,
    macroText,
    contentLocale,
  });
  const rateAssetClass = ensureRecord(context.investmentAllocation?.asset_class);
  context.rateEvidence = buildRateEvidence(
    interestRates,
    context.legacyPortfolio?.currencyPreference || context.legacyPortfolio?.baseCurrency || null
  );

  const prompt = appendSavedPortfolioAnalysisGuardrails(
    interestRatesPrompt(aiSetup?.engine || 'ChatGPT', context.legacyPortfolio, context.rateEvidence),
    context,
    'interest-rates'
  );
  const system = 'You are a financial analyst.';
  const aiResponse = await mergeE2ERequestContext({ aiPurpose: 'interest_rates_check' }, () =>
    aiService.invokeAI(aiSetup, prompt, system)
  );

  let parsedResponse = null;
  let usedRateParseFallback = false;
  try {
    parsedResponse = safeJsonParse(aiResponse);
  } catch (parseError) {
    usedRateParseFallback = true;
    logger.info('portfolio -> /interest-rates-check AI JSON parse fallback: %s', parseError?.message || String(parseError));
  }
  if (!parsedResponse || !parsedResponse.interest_rate_analysis) {
    if (!usedRateParseFallback) {
      logger.info('portfolio -> /interest-rates-check AI schema fallback: missing interest_rate_analysis');
    }
    usedRateParseFallback = true;
    parsedResponse = buildFallbackRateAnalysis(rateAssetClass, contentLocale);
  }
  parsedResponse = filterAssetClassImpact(parsedResponse);
  parsedResponse = normalizeRateResponse(parsedResponse, rateAssetClass, context, contentLocale);

  const cleanResponse = removeEmptyArrays(parsedResponse);
  const savedSnapshot = await saveAiSnapshot(db, {
    emailNorm,
    portfolioId,
    type: 'diagnosis',
    segment: 'rates',
    portfolioFingerprint,
    value: cleanResponse,
    portfolioUpdatedAt: doc?.updatedAt || null,
    portfolioContextRevision: doc.contextRevision || 0,
    model: aiSetup?.model || null,
  });
  const meta = serializeAiSnapshotMeta(savedSnapshot, {
    source: 'generated',
    type: 'diagnosis',
    segment: 'rates',
    portfolioFingerprint,
  });

  logRequest(
    'portfolio -> /interest-rates-check',
    {
      aiSetup,
      portfolio: context.legacyPortfolio,
    },
    prompt,
    parsedResponse
  );

  return serviceResult(200, withAiSnapshotMeta(cleanResponse, meta));
}

module.exports = {
  DIAGNOSIS_EQUITY_STRESS_VERSION,
  buildDiagnosisAiFingerprint,
  appendSavedPortfolioAnalysisGuardrails,
  buildFxRiskSignal,
  buildFallbackInsightsActions,
  buildFallbackRateAnalysis,
  buildInterestRatesCheckResult,
  buildPortfolioInsightsResult,
  cleanActionItems,
  cleanPortfolioWeaknesses,
  cleanTextArray,
  computeForeignCurrencyShock,
  ensureRecord,
  hasInterestRatesPayload,
  normalizeConfidence,
  compactScenarioNarrative,
  normalizeInsightsResponse,
  normalizeRateResponse,
  normalizeRiskLevel,
  normalizeScoreOutOfTen,
  pickString,
  prioritizeInsightsActions,
};
