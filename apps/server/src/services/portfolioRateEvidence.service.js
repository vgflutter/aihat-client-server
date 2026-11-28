/* Rate facts are copied from typed provider fields; model prose is never a data source. */
const { splitNarrativeSentences } = require('../utils/narrativeSentences');

function buildRateEvidence(interestRates = {}, baseCurrency = null) {
  const rows = [
    ...(Array.isArray(interestRates.referenceRates)
      ? interestRates.referenceRates.map((row) => ({ ...row, family: 'reference' }))
      : []),
    ...(Array.isArray(interestRates.policyRates)
      ? interestRates.policyRates.map((row) => ({ ...row, family: 'policy' }))
      : []),
  ].filter((row) => typeof row.rate === 'number' && Number.isFinite(row.rate) && row.code && row.date);
  const isIndex = (row) => String(row.rateType || '').toLowerCase() === 'index' || row.code === 'SOFRINDEX';
  return {
    version: 'nominal_rate_evidence_v2',
    provider: interestRates.provider || null,
    baseCurrency,
    nominalRates: rows.filter((row) => !isIndex(row)).map((row) => ({ ...row, basis: 'nominal', unit: 'percent' })),
    referenceIndices: rows.filter(isIndex).map(({ rate, ...row }) => ({ ...row, value: rate, unit: 'index_points' })),
    realRates: { available: false, reason: 'No inflation-adjusted rate or matched inflation expectations supplied.' },
    hedgeCosts: { available: false, reason: 'No currency-pair hedge-cost observations supplied.' },
  };
}

function nominalRateSentence(evidence, locale) {
  const row = evidence.nominalRates.find((item) => item.family === 'reference' && item.currency === evidence.baseCurrency);
  if (!row) return '';
  return locale === 'en'
    ? `Nominal reference rate ${row.code} (${row.currency}): ${row.rate}% as of ${row.date}, source ${
        row.source || evidence.provider || 'provider'
      }.`
    : `Tasso nominale di riferimento ${row.code} (${row.currency}): ${row.rate}% al ${row.date}, fonte ${
        row.source || evidence.provider || 'provider'
      }.`;
}

function rateNarrativeCautions(locale) {
  return {
    real_rate:
      locale === 'en'
        ? 'The current level and direction of real interest rates cannot be established from the available nominal rates.'
        : 'Il livello e l’andamento attuali dei tassi reali non sono ricavabili dai soli tassi nominali disponibili.',
    hedge_cost:
      locale === 'en'
        ? 'Currency hedging cost is unavailable and cannot be inferred from fund domicile or listing currency.'
        : 'Il costo della copertura valutaria non è disponibile e non si deduce dal domicilio del fondo o dalla valuta di quotazione.',
    hedge_interest_rate:
      locale === 'en'
        ? 'Currency hedging can reduce exchange-rate risk, but does not remove interest-rate risk.'
        : 'La copertura valutaria può ridurre il rischio di cambio, ma non elimina il rischio tassi.',
  };
}

function isDirectEquityHolding(holding) {
  if (holding.isEtf === true || holding.isFund === true) return false;
  const types = [holding.k, holding.type, holding.productType, holding.securityType]
    .filter((value) => typeof value === 'string')
    .map((value) => value.trim().toLowerCase());
  if (types.some((value) => /etf|fund/.test(value))) return false;
  return types.some((value) => ['stock', 'common stock', 'ordinary share', 'ordinary shares'].includes(value));
}

function buildPortfolioNarrativeEvidence(context = {}) {
  const allocation = context.investmentAllocation || {};
  const diagnosis = context.diagnosisEvidence || allocation.diagnosis_evidence || {};
  const holdings = Array.isArray(context.enrichedHoldings) ? context.enrichedHoldings : [];
  const total = holdings.reduce((sum, row) => sum + (Number(row.weight) || 0), 0);
  const largest = holdings.slice().sort((a, b) => Number(b.weight) - Number(a.weight))[0];
  let equityWeight =
    diagnosis.classified_standard_asset_classes_weight_pct === 100 ? allocation.asset_class?.Equities ?? null : null;
  if (total > 0) {
    equityWeight =
      (holdings
        .filter((row) => ['equity', 'equities'].includes(String(row.assetClass).toLowerCase()))
        .reduce((sum, row) => sum + Number(row.weight), 0) /
        total) *
      100;
  }
  const profile = context.investorProfileEvidence || { available: false, label: null, source: 'unavailable' };
  const equityHoldings = holdings.filter((row) => ['equity', 'equities'].includes(String(row.assetClass).toLowerCase()));
  return {
    investorProfile: profile,
    positionConcentration: {
      largestHoldingIsin: largest?.isin || null,
      largestHoldingWeightPct: largest && total > 0 ? Number(((Number(largest.weight) / total) * 100).toFixed(4)) : null,
      scope: 'investment_vehicle_weight',
      issuerExposureAvailable: false,
      equityHoldingCount: equityHoldings.length,
      directEquityHoldings: equityHoldings.filter(isDirectEquityHolding).map((holding) => ({
        isin: holding.isin || null,
        name: holding.name || null,
        symbol: holding.symbol || null,
        weightPct: total > 0 ? Number(((Number(holding.weight) / total) * 100).toFixed(4)) : null,
      })),
    },
    classifiedEquitiesWeightPct: equityWeight == null ? null : Number(equityWeight.toFixed(4)),
    explicitCryptoWeightPct: Number(allocation.asset_class?.Crypto) || 0,
    economicGeography: {
      weights: allocation.geography || {},
      coveragePct: diagnosis.geography_lookthrough_coverage_weight_pct ?? null,
    },
    sectorExposure: {
      weights: allocation.sectors || {},
      coveragePct: diagnosis.sector_lookthrough_coverage_weight_pct ?? null,
    },
    quotationCurrencyIsEconomicExposure: false,
  };
}

function hasDirectIssuerSubject(sentence, subject, concentration) {
  const directHoldings = concentration.directEquityHoldings || [];
  const text = `${subject || ''} ${sentence}`.toLowerCase();
  // A direct stock does not establish the issuer exposure of another fund or
  // of the whole portfolio. Implicit equity references require a single stock.
  if (
    /\bfond[oi]\b|\betf\b|\bfunds?\b|\bportafoglio\b|\bportfolio\b|\b(?:all|every|entire|whole) (?:of )?(?:the )?(?:investments?|holdings?|assets?|capital|savings)\b|\b(?:tutt[aeio]|inter[oa]) (?:gli |i |il |le )?(?:investimenti|titoli|posizioni|capitale|risparmi)\b|veicol|vehicle|posizione maggiore|largest (?:holding|position)/i.test(
      text
    )
  )
    return false;
  const named = directHoldings.filter((holding) =>
    [holding.isin, holding.name, holding.symbol].some(
      (name) => typeof name === 'string' && name.length > 2 && text.includes(name.toLowerCase())
    )
  );
  const equitySubject = /componente azionaria|posizione azionaria|equity (?:holding|position|allocation)/i.test(text);
  let holding = named.length === 1 ? named[0] : null;
  if (!holding && concentration.equityHoldingCount === 1 && directHoldings.length === 1 && equitySubject) {
    [holding] = directHoldings;
  }
  if (!holding) return false;
  const percentages = [...sentence.matchAll(/(\d[\d.,]*)\s*%/g)];
  return percentages.every((match) => Math.abs(Number(match[1].replace(',', '.')) - holding.weightPct) < 0.01);
}

/** Render qualified facts when model prose exceeds the supplied evidence. */
function createPortfolioNarrativeValidator({ evidence, locale }) {
  const rejected = new Set();
  const english = locale === 'en';
  const replacements = {
    investor_profile: english
      ? 'An investor questionnaire is unavailable: the allocation describes the portfolio, but suitability for a prudent or other investor profile has not been assessed.'
      : 'Il questionario dell’investitore non è disponibile: la composizione descrive il portafoglio, ma l’adeguatezza a un profilo prudente o diverso non è stata valutata.',
    issuer_exposure: english
      ? 'Assessing concentration in individual issuers requires information on the securities held.'
      : 'Per valutare la concentrazione sui singoli emittenti servono dati sui titoli detenuti.',
    geography_inference: english
      ? 'Listing currency and fund domicile alone do not establish currency risk or exposure to interest rates in a country.'
      : 'Valuta di quotazione e domicilio del fondo, da soli, non indicano i rischi valutari o l’esposizione ai tassi dei diversi paesi.',
  };
  const canonicalSentences = new Set([...Object.values(replacements), ...Object.values(rateNarrativeCautions(locale))]);
  function validate(value, { subject = null } = {}) {
    const output = [];
    for (const sentence of splitNarrativeSentences(value)) {
      let reason;
      const canonical = canonicalSentences.has(sentence);
      const profileDenial =
        /non implica (?:da solo )?un profilo|adeguatezza.{0,60}non (?:è|viene)|does not (?:by itself )?imply.{0,35}profile/i.test(
          sentence
        );
      const issuerDenial =
        /non (?:misura|equivale).{0,70}emittent|non quella in singoli emittenti|does not measure.{0,70}issuer|not concentration in individual issuers|(?:issuer|emittent\w*).{0,45}(?:unavailable|manc\w*|non disponibil)/i.test(
          sentence
        );
      const geographyDenial =
        /(?:valuta di quotazione|quote currency|listing currency|domicile).{0,50}(?:non descriv|non identific|non consent|non misur|non equival|does not|not evidence)/i.test(
          sentence
        );
      if (
        !canonical &&
        !profileDenial &&
        !evidence.investorProfile.available &&
        /profil[oe].{0,55}(?:pruden|difens|conserv|bilanc|aggress)|(?:pruden|defens|conserv|balanced).{0,35}profile|\b(?:adatto|adeguato|suitable|suited)\b/i.test(
          sentence
        )
      )
        reason = 'investor_profile';
      else if (
        !canonical &&
        !issuerDenial &&
        !evidence.positionConcentration.issuerExposureAvailable &&
        !hasDirectIssuerSubject(sentence, subject, evidence.positionConcentration) &&
        /\bemittent\w*|\bissuers?\b/i.test(sentence)
      )
        reason = 'issuer_exposure';
      else if (
        !canonical &&
        !geographyDenial &&
        /quotat|quotazion|listing|listed|denominat|domicil|valuta base|base currency/i.test(sentence) &&
        /tass|\brates?\b|\bFed\b|\bBCE\b|esposizion|espost[oaie]|exposure|sensibil|currency risk|exchange.rate risk|rischio (?:di )?cambio|rischi? valutar|(?:moviment|movement).{0,30}(?:dollar|sterlin|franc)|(?:dollar|sterlin|franc).{0,60}(?:alter|reag|risch|risk|return)|rischio.rendimento/i.test(
          sentence
        )
      )
        reason = 'geography_inference';
      if (reason) rejected.add(reason);
      const text = reason ? replacements[reason] : sentence;
      if (!output.includes(text)) output.push(text);
    }
    return output.join(' ') || 'N/A';
  }
  return { validate, rejected };
}

/**
 * The model's rate channel is qualitative. Quantitative statements are rendered
 * separately from provider evidence. Explicitly unsupported subjects receive a
 * complete, qualified explanation instead of a guessed figure or clipped clause.
 */
function isNegatedRateClaim(sentence, index) {
  const words = sentence.slice(0, index).trim().toLowerCase().replaceAll('’', "'").split(/\s+/);
  const modifiers = [
    'fully',
    'completely',
    'completamente',
    'pienamente',
    'può',
    'possono',
    'potrebbe',
    'potrebbero',
    'can',
    'could',
  ];
  for (let skipped = 0; skipped < 2 && modifiers.includes(words.at(-1)); skipped += 1) words.pop();
  return ['non', 'not', 'never', 'without', 'cannot', "can't", "doesn't", "don't"].includes(words.at(-1));
}

function createRateNarrativeValidator({ durationPartial, locale, qualitativeOnly = true }) {
  const rejected = new Set();
  const replacements = rateNarrativeCautions(locale);
  const canonicalSentences = new Set(Object.values(replacements));
  function validate(value) {
    const result = [];
    splitNarrativeSentences(value).forEach((sentence) => {
      if (canonicalSentences.has(sentence)) {
        if (!result.includes(sentence)) result.push(sentence);
        return;
      }
      let reason = null;
      // The sector name is not a real-rate observation; an actual real-yield
      // claim elsewhere in the same sentence still requires evidence.
      const withoutSectorName = sentence.replace(/\breal\s+estate\b/gi, '');
      const realRateSubject =
        /\breal[ei]?\b/i.test(withoutSectorName) && /(?:tass|rendiment|rates?|yields?|interest)/i.test(withoutSectorName);
      const hedgeSubject =
        /hedg/i.test(sentence) ||
        (/copertur/i.test(sentence) &&
          /(?:valutar|cambio|\bFX\b|\bEUR\b|\bUSD\b|\bGBP\b|\bCHF\b|dollar|sterlin|franc|differenzial)/i.test(sentence));
      const hedgeCostClaim = sentence.split(/;|\b(?:ma|but|tuttavia|however)\b/i).some((clause) => {
        const qualified =
          /(?:costo|costi|costs?).{0,80}(?:non (?:è|sono) (?:disponibil|not|quantificabil)|unavailable|unknown|not (?:available|known))/i.test(
            clause
          );
        const observation =
          /(?:cost[oi]?|costi|costs?|differenzial\w*|differential).{0,45}(?:è |sono |is |are |elevat|bass[oi]|high|low|favorevol|sfavorevol|unfavou?rable|favou?rable)/i.test(
            clause
          );
        const effect =
          /expensive|costly|costos[aoei]|oneros[aoei]|riduc\w*.{0,25}rendiment|reduc\w*.{0,25}(?:yield|return)/i.test(
            clause
          );
        const conditional = /\b(?:può|possono|potrebbe|potrebbero|can|may|could)\b/i.test(clause);
        return (observation && !qualified) || (effect && !conditional);
      });
      const removesRateRisk = [...sentence.matchAll(/\b(?:elimin\w*|annull\w*|azzer\w*|remov\w*)/gi)].some((match) => {
        const followingClause = sentence
          .slice(match.index + match[0].length, match.index + match[0].length + 100)
          .split(/[;,.]|\b(?:ma|but|tuttavia|however|and|e)\b/i)[0];
        return (
          /rischio (?:di )?tass|interest.rate risk/i.test(followingClause) && !isNegatedRateClaim(sentence, match.index)
        );
      });
      // Check each protection claim independently: a negation in another clause
      // must not excuse a claim that FX hedging protects against rate changes.
      const protectsAgainstRates = [...sentence.matchAll(/\b(?:protect|shield|insulat|protegg|proteg|ripara)\w*/gi)].some(
        (match) => {
          const following = sentence.slice(match.index + match[0].length, match.index + match[0].length + 100);
          const rateSubject = following.replace(/\bexchange[ -]rates?\b/gi, '');
          if (!/\brates?\b|\btassi\b/i.test(rateSubject)) return false;
          return !isNegatedRateClaim(sentence, match.index);
        }
      );
      if (realRateSubject) reason = 'real_rate';
      else if (hedgeSubject && (removesRateRisk || protectsAgainstRates)) reason = 'hedge_interest_rate';
      else if (hedgeSubject && hedgeCostClaim) reason = 'hedge_cost';
      else if (durationPartial && /\b(duration|maturity|maturit[aà]|scadenz\w*)\b/i.test(sentence)) reason = 'duration';
      else if (qualitativeOnly && /\d/.test(sentence)) reason = 'quantitative_prose';
      if (reason) {
        rejected.add(reason);
        if (replacements[reason] && !result.includes(replacements[reason])) result.push(replacements[reason]);
      } else result.push(sentence);
    });
    return result.join(' ') || 'N/A';
  }
  return { validate, rejected };
}

module.exports = {
  buildRateEvidence,
  nominalRateSentence,
  createRateNarrativeValidator,
  buildPortfolioNarrativeEvidence,
  createPortfolioNarrativeValidator,
};
