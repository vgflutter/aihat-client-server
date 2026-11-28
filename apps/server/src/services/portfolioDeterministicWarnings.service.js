const CAPITAL_PROTECTION_WARNINGS = Object.freeze({
  it: 'La protezione del capitale è un obiettivo, non una garanzia. Anche gli strumenti difensivi possono subire oscillazioni o perdite.',
  en: 'Capital protection is an objective, not a guarantee. Defensive instruments can also fluctuate or incur losses.',
});

const WHOLE_SHARE_DRIFT_WARNINGS = Object.freeze({
  it: 'Le quote intere acquistabili possono lasciare alcuni pesi effettivi leggermente inferiori agli obiettivi di allocazione.',
  en: 'Purchasable whole shares can leave some realized weights slightly below their allocation targets.',
});

const USER_DIRECTED_ALL_EQUITY_WARNINGS = Object.freeze({
  it: 'Hai scelto esplicitamente un portafoglio 100% azionario. Il profilo investitore non è stato modificato: questa allocazione può oscillare molto e non mantiene una componente strategica per stabilità, prelievi o entrate periodiche.',
  en: 'You explicitly chose a 100% equity portfolio. Your investor profile was not changed: this allocation can fluctuate significantly and keeps no strategic allocation for stability, withdrawals or periodic income.',
});

const { isUserDirectedAllEquityOverride } = require('./portfolioAllEquityPolicy.service');

function normalizeText(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function isCapitalProtectionWarning(value) {
  const normalized = normalizeText(value).toLowerCase();
  if (!normalized) return false;

  const mentionsCapitalProtection =
    normalized.includes('protezione del capitale') || normalized.includes('capital protection');
  const mentionsNoGuarantee =
    normalized.includes('non una garanzia') ||
    normalized.includes('non costituisce una garanzia') ||
    normalized.includes('non rappresenta una garanzia') ||
    normalized.includes('not a guarantee') ||
    normalized.includes('not guaranteed') ||
    normalized.includes('does not represent a guarantee');

  return mentionsCapitalProtection && mentionsNoGuarantee;
}

function isWholeShareDriftWarning(value) {
  const normalized = normalizeText(value).toLowerCase();
  if (!normalized) return false;

  const mentionsWholeShares =
    normalized.includes('quote intere') ||
    normalized.includes('whole shares') ||
    normalized.includes('whole-share') ||
    normalized.includes('purchasable');
  const mentionsWeight =
    normalized.includes('peso effettivo') ||
    normalized.includes('pesi effettivi') ||
    normalized.includes('realized weight') ||
    normalized.includes('effective weight');

  return mentionsWholeShares && mentionsWeight;
}

function addDeterministicPortfolioWarnings(proposal, { portfolioInput, contentLocale = 'it', executionIssues = [] } = {}) {
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) return proposal;

  const riskUsage = normalizeText(portfolioInput?.riskUsage).toLowerCase();
  const objective = normalizeText(portfolioInput?.objective).toLowerCase();
  const requiresCapitalProtectionWarning =
    riskUsage === 'capital_protection' || ['capital_preservation', 'capital_protection'].includes(objective);
  const requiresWholeShareDriftWarning = (Array.isArray(executionIssues) ? executionIssues : []).some(
    (issue) => issue?.issueType === 'holding_weight_drift'
  );
  const requiresUserDirectedAllEquityWarning = isUserDirectedAllEquityOverride(portfolioInput);
  if (!requiresCapitalProtectionWarning && !requiresWholeShareDriftWarning && !requiresUserDirectedAllEquityWarning)
    return proposal;

  const locale = contentLocale === 'en' ? 'en' : 'it';
  const existingWarnings = Array.isArray(proposal.warnings) ? proposal.warnings : [];
  const remainingWarnings = existingWarnings
    .map(normalizeText)
    .filter(Boolean)
    .filter((warning) => !requiresCapitalProtectionWarning || !isCapitalProtectionWarning(warning))
    .filter((warning) => !requiresWholeShareDriftWarning || !isWholeShareDriftWarning(warning));
  const deterministicWarnings = [
    ...(requiresUserDirectedAllEquityWarning ? [USER_DIRECTED_ALL_EQUITY_WARNINGS[locale]] : []),
    ...(requiresCapitalProtectionWarning ? [CAPITAL_PROTECTION_WARNINGS[locale]] : []),
    ...(requiresWholeShareDriftWarning ? [WHOLE_SHARE_DRIFT_WARNINGS[locale]] : []),
  ];

  return {
    ...proposal,
    warnings: [...deterministicWarnings, ...remainingWarnings],
  };
}

module.exports = {
  CAPITAL_PROTECTION_WARNINGS,
  USER_DIRECTED_ALL_EQUITY_WARNINGS,
  WHOLE_SHARE_DRIFT_WARNINGS,
  addDeterministicPortfolioWarnings,
  isCapitalProtectionWarning,
  isWholeShareDriftWarning,
};
