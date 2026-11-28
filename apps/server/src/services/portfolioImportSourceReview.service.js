const { normalizePortfolioIsin: normalizeImportedIsin } = require('../utils/portfolioIsin');
const { buildPortfolioWeightPctReader } = require('../utils/portfolioWeightScale');

function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function getHoldingName(holding) {
  const value = holding?.name || holding?.sourceName || holding?.symbol;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function getProposalAmountBase(holding) {
  return finiteNumber(holding?.calc?.targetBase ?? holding?.amountBase ?? holding?.amount);
}

function isUnresolvableSourceHolding(holding) {
  const providerStatus = String(holding?.verification?.providerStatus || holding?.marketData?.providerStatus || '')
    .trim()
    .toLowerCase();
  const verification = holding?.verification;
  const positiveEvidence =
    verification?.inUniverse === true ||
    verification?.providerSymbolResolved === true ||
    verification?.historicalAvailable === true ||
    holding?.marketData?.inUniverse === true ||
    holding?.marketData?.historicalAvailable === true;
  if (positiveEvidence) return false;

  const explicitlyUnresolvable = Boolean(
    verification &&
      verification.inUniverse === false &&
      verification.providerSymbolResolved === false &&
      verification.historicalAvailable === false
  );
  return explicitlyUnresolvable || providerStatus === 'unavailable' || providerStatus === 'unresolved';
}

function buildCurrencyExclusionIndex(shortlistReview) {
  return new Set(
    (Array.isArray(shortlistReview?.currencyCompatibility?.excluded) ? shortlistReview.currencyCompatibility.excluded : [])
      .map((holding) => normalizeImportedIsin(holding?.isin || holding?.i))
      .filter(Boolean)
  );
}

function buildRequestedExclusionIndex(requestedChanges) {
  const changes = requestedChanges && typeof requestedChanges === 'object' ? requestedChanges : {};
  const exclusions = new Set(
    (Array.isArray(changes.excludeIsins) ? changes.excludeIsins : [])
      .map((value) => normalizeImportedIsin(value?.isin || value))
      .filter(Boolean)
  );

  (Array.isArray(changes.isinConstraints) ? changes.isinConstraints : []).forEach((constraint) => {
    const action = String(constraint?.action || '')
      .trim()
      .toLowerCase();
    if (!['exclude', 'remove', 'avoid'].includes(action)) return;
    const isin = normalizeImportedIsin(constraint?.isin || constraint?.i);
    if (isin) exclusions.add(isin);
  });

  return exclusions;
}

function buildPortfolioImportSourceReview({ importedPortfolio, proposal, shortlistReview, requestedChanges } = {}) {
  const sourceHoldings = Array.isArray(importedPortfolio?.holdings) ? importedPortfolio.holdings : [];
  const proposalHoldings = Array.isArray(proposal?.holdings) ? proposal.holdings : [];
  const sourceIsins = new Set(sourceHoldings.map((holding) => normalizeImportedIsin(holding?.isin)).filter(Boolean));
  const selectedIsins = new Set(proposalHoldings.map((holding) => normalizeImportedIsin(holding?.isin)).filter(Boolean));
  const getSourceWeightPct = buildPortfolioWeightPctReader(sourceHoldings);
  const getProposalWeightPct = buildPortfolioWeightPctReader(proposalHoldings);
  const currencyExcludedIsins = buildCurrencyExclusionIndex(shortlistReview);
  const requestedExcludedIsins = buildRequestedExclusionIndex(requestedChanges);
  const excludedHoldings = sourceHoldings
    .filter((holding) => {
      const isin = normalizeImportedIsin(holding?.isin);
      return !isin || !selectedIsins.has(isin);
    })
    .map((holding) => {
      const isin = normalizeImportedIsin(holding?.isin) || null;
      let reason = 'RECOGNIZED_NOT_SELECTED';
      if (isin && requestedExcludedIsins.has(isin)) reason = 'USER_REQUESTED_EXCLUSION';
      else if (isUnresolvableSourceHolding(holding)) reason = 'UNRESOLVABLE_INSTRUMENT';
      else if (isin && currencyExcludedIsins.has(isin)) reason = 'EXCLUDED_BY_FX_POLICY';

      return {
        isin,
        name: getHoldingName(holding),
        sourceWeightPct: getSourceWeightPct(holding),
        sourceAmountBase: finiteNumber(holding?.amount),
        reason,
      };
    });
  const addedHoldings = proposalHoldings
    .filter((holding) => {
      const isin = normalizeImportedIsin(holding?.isin);
      return isin && !sourceIsins.has(isin);
    })
    .map((holding) => ({
      isin: normalizeImportedIsin(holding?.isin),
      name: getHoldingName(holding),
      proposedWeightPct: getProposalWeightPct(holding),
      proposedAmountBase: getProposalAmountBase(holding),
    }));
  const excludedWeightPct = excludedHoldings.reduce((sum, holding) => sum + (finiteNumber(holding.sourceWeightPct) || 0), 0);
  const excludedAmountBase = excludedHoldings.reduce(
    (sum, holding) => sum + (finiteNumber(holding.sourceAmountBase) || 0),
    0
  );

  return {
    version: 3,
    status: excludedHoldings.length > 0 ? 'completed_with_exclusions' : 'completed',
    assessmentMode: 'post_generation_disclosure',
    excludedHoldings,
    addedHoldings,
    excludedWeightPct: Number(excludedWeightPct.toFixed(2)),
    excludedAmountBase: Number(excludedAmountBase.toFixed(2)),
    capitalReallocated: excludedHoldings.length > 0,
    userConsent: {
      mode: 'explicit_improve_action',
      confirmed: true,
    },
  };
}

module.exports = {
  buildPortfolioImportSourceReview,
  isUnresolvableSourceHolding,
};
