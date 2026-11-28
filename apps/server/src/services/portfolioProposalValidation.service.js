const { getEffectivePortfolioHoldingRangeForInput } = require('../utils/portfolioHoldingRange');
const { normalizePortfolioIsin: normalizeImportedIsin } = require('../utils/portfolioIsin');
const { evaluatePortfolioConcentrationConstraints } = require('./portfolioConcentrationPolicy.service');
const {
  candidateAllocationBucket,
  evaluateProfileConsistency,
  evaluatePortfolioArchitecture,
} = require('./portfolioFeasibility.service');
const {
  getAllEquityAllocationIssue,
  getAllEquityEligibilityIssue,
  getEffectiveMaxEquityPct,
} = require('./portfolioAllEquityPolicy.service');
const { resolvePortfolioLiquidityPolicy } = require('./portfolioLiquidityPolicy.service');
const { getConstructionLimits } = require('./portfolioConstructionPolicy.service');
const { CURRENCY_HEDGE_MODES, normalizeCurrencyHedgeMode } = require('./portfolioCurrencyHedgePolicy.service');

function universeKindToAllocationBucket(kind) {
  return candidateAllocationBucket({ k: kind });
}

function createProposalValidationIssue(code, message, details = {}) {
  return {
    code,
    message,
    details,
  };
}

function getIntegerPct(value) {
  const numberValue = Number(value);
  return Number.isInteger(numberValue) ? numberValue : null;
}

function getFinitePct(value) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
}

const PERCENTAGE_TOLERANCE = 0.000001;

function getDefensiveCurrencyPreference(portfolioInput) {
  const baseCurrency =
    typeof portfolioInput?.baseCurrency === 'string' ? portfolioInput.baseCurrency.trim().toUpperCase() : '';
  const mode = normalizeCurrencyHedgeMode(portfolioInput?.currencyHedge);
  if (
    !/^[A-Z]{3}$/.test(baseCurrency) ||
    (mode !== CURRENCY_HEDGE_MODES.REDUCE_FX_RISK && mode !== CURRENCY_HEDGE_MODES.BONDS_ONLY)
  )
    return null;
  return { baseCurrency, mode };
}

function getBaseCurrencyContext(portfolioInput) {
  const baseCurrency =
    typeof portfolioInput?.baseCurrency === 'string' ? portfolioInput.baseCurrency.trim().toUpperCase() : '';
  const mode = normalizeCurrencyHedgeMode(portfolioInput?.currencyHedge);
  if (!/^[A-Z]{3}$/.test(baseCurrency)) return null;
  return {
    baseCurrency,
    mode: mode || 'unspecified',
  };
}

function isDefensiveCandidate(candidate) {
  const kind = typeof candidate?.k === 'string' ? candidate.k.trim().toUpperCase() : '';
  const categoryId =
    typeof (candidate?.cat || candidate?.categoryId) === 'string'
      ? (candidate.cat || candidate.categoryId).trim().toUpperCase()
      : '';
  const assetClass = typeof candidate?.ac === 'string' ? candidate.ac.trim().toLowerCase() : '';
  return (
    kind === 'BOND' ||
    kind.startsWith('ETF_BD') ||
    kind.startsWith('ETF_MM') ||
    categoryId.startsWith('BD_') ||
    categoryId.startsWith('CASH_') ||
    assetClass === 'bond' ||
    assetClass === 'bonds' ||
    assetClass === 'cash'
  );
}

function getDefensiveCurrencyIssue(candidate, portfolioInput, isin) {
  const preference = getDefensiveCurrencyPreference(portfolioInput);
  if (!preference || !isDefensiveCandidate(candidate)) return null;

  const hedged = candidate?.h === true || candidate?.hedged === true;
  const hedgeTo = String(candidate?.ht || candidate?.hedgeTo || '')
    .trim()
    .toUpperCase();
  const quoteCurrency = String(candidate?.qc || candidate?.quoteCurrency || '')
    .trim()
    .toUpperCase();
  if ((hedged && !hedgeTo) || (!hedged && !quoteCurrency)) return null;
  const compatible = hedged ? hedgeTo === preference.baseCurrency : quoteCurrency === preference.baseCurrency;
  if (compatible) return null;

  return createProposalValidationIssue(
    'PORTFOLIO_DEFENSIVE_CURRENCY_INCOMPATIBLE',
    'Portfolio proposal contains a defensive holding incompatible with the requested base-currency protection.',
    {
      isin,
      baseCurrency: preference.baseCurrency,
      currencyHedge: preference.mode,
      quoteCurrency: quoteCurrency || null,
      hedged,
      hedgeTo: hedgeTo || null,
    }
  );
}

function getThirdCurrencyHedgeIssue(candidate, portfolioInput, isin) {
  const currencyContext = getBaseCurrencyContext(portfolioInput);
  if (!currencyContext) return null;

  const hedged = candidate?.h === true || candidate?.hedged === true;
  const hedgeTo = String(candidate?.ht || candidate?.hedgeTo || '')
    .trim()
    .toUpperCase();
  if (!hedged || !hedgeTo || hedgeTo === currencyContext.baseCurrency) return null;

  return createProposalValidationIssue(
    'PORTFOLIO_THIRD_CURRENCY_HEDGE_INCOMPATIBLE',
    'Portfolio proposal contains a holding hedged to a currency different from the requested base currency.',
    {
      isin,
      baseCurrency: currencyContext.baseCurrency,
      currencyHedge: currencyContext.mode,
      hedgeTo,
    }
  );
}

function getHardLimitValue(riskProfileResult, key) {
  const value = Number(getConstructionLimits(riskProfileResult)[key]);
  return Number.isFinite(value) ? value : null;
}

function buildCandidateRowsByIsin(candidateUniverse) {
  let rows = [];
  if (Array.isArray(candidateUniverse)) rows = candidateUniverse;
  else if (Array.isArray(candidateUniverse?.candidates)) rows = candidateUniverse.candidates;
  return new Map(rows.map((row) => [normalizeImportedIsin(row?.i || row?.isin), row]).filter(([isin]) => isin));
}

function isStringArray(value) {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function getCandidateDisplayName(candidate, fallbackName, fallbackIsin) {
  const candidateName = candidate?.l || candidate?.label || candidate?.name;
  if (typeof candidateName === 'string' && candidateName.trim()) return candidateName.trim();
  if (typeof fallbackName === 'string' && fallbackName.trim()) return fallbackName.trim();
  return fallbackIsin;
}

function findCandidateEntryByDisplayName(candidateByIsin, name) {
  const normalizedName = typeof name === 'string' ? name.trim().toLowerCase() : '';
  if (!normalizedName) return null;
  return (
    [...candidateByIsin.entries()].find(([, candidate]) => {
      const candidateName = getCandidateDisplayName(candidate, '', '').trim().toLowerCase();
      return candidateName === normalizedName;
    }) || null
  );
}

function normalizeInstrumentPreference(portfolioInput) {
  const value = portfolioInput?.instruments;
  if (value === 'etf_only' || value === 'etf_plus_bonds' || value === 'dont_know') return value;
  if (typeof value !== 'string') return 'dont_know';

  const raw = value.trim().toLowerCase();
  if (!raw) return 'dont_know';
  if (raw === 'etf_etc_bonds') return 'etf_plus_bonds';
  if (raw.includes('obblig') || raw.includes('bond')) return 'etf_plus_bonds';
  if (raw.includes('etf') || raw.includes('etc')) return 'etf_only';
  return 'dont_know';
}

function isInstrumentAllowed(kind, portfolioInput) {
  const normalizedKind = typeof kind === 'string' ? kind.trim().toUpperCase() : '';
  const instruments = normalizeInstrumentPreference(portfolioInput);

  if (!normalizedKind) return false;
  if (instruments === 'etf_only') return normalizedKind.startsWith('ETF_') || normalizedKind === 'ETC';
  if (instruments === 'etf_plus_bonds') {
    return normalizedKind.startsWith('ETF_') || normalizedKind === 'ETC' || normalizedKind === 'BOND';
  }
  return true;
}

function validateGeneratedPortfolioProposal(
  proposal,
  {
    candidateUniverse,
    executableUniverse,
    riskProfileResult,
    portfolioInput,
    allowEnrichedHoldings = false,
    enforceHoldingCount = true,
    feasibleMinHoldings,
    technicalOnly = false,
    adaptationMaxEquityPct = null,
    baselineMaxEquityPct = null,
  } = {}
) {
  if (!technicalOnly) {
    const allEquityEligibilityIssue = getAllEquityEligibilityIssue(portfolioInput, riskProfileResult);
    if (allEquityEligibilityIssue) return allEquityEligibilityIssue;
  }

  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) {
    return createProposalValidationIssue('PORTFOLIO_PROPOSAL_INVALID', 'Portfolio proposal is not an object.');
  }

  const requiredKeys = [
    'summary_en',
    'strategy_en',
    'asset_allocation',
    'holdings',
    'strengths',
    'future_watchouts',
    'warnings',
    'error',
  ];
  const missingKeys = requiredKeys.filter((key) => !Object.prototype.hasOwnProperty.call(proposal, key));
  if (missingKeys.length) {
    return createProposalValidationIssue(
      'PORTFOLIO_PROPOSAL_SCHEMA_INVALID',
      'Portfolio proposal is missing required keys.',
      { missingKeys }
    );
  }

  if (typeof proposal.summary_en !== 'string' || typeof proposal.strategy_en !== 'string') {
    return createProposalValidationIssue(
      'PORTFOLIO_PROPOSAL_SCHEMA_INVALID',
      'Portfolio proposal summary_en and strategy_en must be strings.'
    );
  }

  for (const key of ['strengths', 'future_watchouts', 'warnings']) {
    if (!isStringArray(proposal[key])) {
      return createProposalValidationIssue(
        'PORTFOLIO_PROPOSAL_SCHEMA_INVALID',
        'Portfolio proposal narrative arrays must contain strings.',
        { key }
      );
    }
  }

  if (proposal.error !== null) {
    const { error } = proposal;
    if (
      !error ||
      typeof error !== 'object' ||
      Array.isArray(error) ||
      typeof error.code !== 'string' ||
      typeof error.message !== 'string'
    ) {
      return createProposalValidationIssue(
        'PORTFOLIO_PROPOSAL_SCHEMA_INVALID',
        'Portfolio proposal error must be null or an object with code and message.'
      );
    }

    return createProposalValidationIssue('PORTFOLIO_PROPOSAL_MODEL_ERROR', 'Model returned an error proposal.', {
      modelError: proposal.error,
    });
  }

  const allocation =
    proposal.asset_allocation && typeof proposal.asset_allocation === 'object' && !Array.isArray(proposal.asset_allocation)
      ? proposal.asset_allocation
      : null;
  if (!allocation) {
    return createProposalValidationIssue('PORTFOLIO_ASSET_ALLOCATION_REQUIRED', 'Portfolio asset_allocation is required.');
  }

  const holdings = Array.isArray(proposal.holdings) ? proposal.holdings : null;
  if (!holdings || !holdings.length) {
    return createProposalValidationIssue('PORTFOLIO_HOLDINGS_REQUIRED', 'Portfolio proposal must include holdings.');
  }

  if (enforceHoldingCount) {
    const holdingRange = getEffectivePortfolioHoldingRangeForInput(portfolioInput || {}, {
      feasibleMinHoldings,
    });
    if (holdings.length < holdingRange.min || holdings.length > holdingRange.max) {
      return createProposalValidationIssue(
        'PORTFOLIO_HOLDING_COUNT_OUT_OF_RANGE',
        'Portfolio proposal holdings count does not match the requested range.',
        { count: holdings.length, min: holdingRange.min, max: holdingRange.max, mode: holdingRange.mode }
      );
    }
  }

  const candidateByIsin = buildCandidateRowsByIsin(candidateUniverse || executableUniverse);
  if (!candidateByIsin.size) {
    return createProposalValidationIssue('PORTFOLIO_CANDIDATE_UNIVERSE_REQUIRED', 'Candidate universe is empty.');
  }

  const allowedRawHoldingKeys = new Set(['isin', 'name', 'weight']);
  const computedAllocation = { equities: 0, bonds: 0, commodities: 0, cash: 0 };
  const seenIsins = new Set();
  let holdingsWeightSum = 0;
  const requestedHoldingRows = holdings.map((holding) => ({
    isin: normalizeImportedIsin(holding?.isin),
    name: typeof holding?.name === 'string' ? holding.name.trim() : '',
    weight: holding?.weight ?? null,
  }));

  const duplicateIsin = requestedHoldingRows
    .map((holding) => holding.isin)
    .find((isin, index, rows) => isin && candidateByIsin.has(isin) && rows.indexOf(isin) !== index);
  if (duplicateIsin) {
    const conflictingRows = requestedHoldingRows
      .filter((holding) => holding.isin === duplicateIsin)
      .map((holding) => {
        const matchingCandidate = findCandidateEntryByDisplayName(candidateByIsin, holding.name);
        return {
          requestedName: holding.name || null,
          requestedIsin: duplicateIsin,
          weight: holding?.weight ?? null,
          matchingCandidateIsin: matchingCandidate?.[0] || null,
          matchingCandidateName: matchingCandidate
            ? getCandidateDisplayName(matchingCandidate[1], holding.name, matchingCandidate[0])
            : null,
        };
      });
    return createProposalValidationIssue('PORTFOLIO_DUPLICATE_ISIN', 'Portfolio proposal contains duplicate ISINs.', {
      isin: duplicateIsin,
      conflictingRows,
    });
  }

  for (const holding of holdings) {
    if (!holding || typeof holding !== 'object' || Array.isArray(holding)) {
      return createProposalValidationIssue(
        'PORTFOLIO_HOLDING_SCHEMA_INVALID',
        'Portfolio holdings must be objects with isin, name and weight.'
      );
    }

    if (!allowEnrichedHoldings) {
      const extraKeys = Object.keys(holding).filter((key) => !allowedRawHoldingKeys.has(key));
      if (extraKeys.length) {
        return createProposalValidationIssue(
          'PORTFOLIO_HOLDING_SCHEMA_INVALID',
          'Raw portfolio holdings may only contain isin, name and weight.',
          { extraKeys }
        );
      }
    }

    if (typeof holding.name !== 'string') {
      return createProposalValidationIssue('PORTFOLIO_HOLDING_SCHEMA_INVALID', 'Portfolio holding name must be a string.', {
        isin: holding?.isin || null,
      });
    }

    const isin = normalizeImportedIsin(holding?.isin);
    if (!isin || !candidateByIsin.has(isin)) {
      return createProposalValidationIssue(
        'PORTFOLIO_HOLDING_OUTSIDE_CANDIDATE_UNIVERSE',
        'Portfolio proposal contains an ISIN outside the candidate universe.',
        { isin: isin || holding?.isin || null }
      );
    }

    if (seenIsins.has(isin)) {
      return createProposalValidationIssue('PORTFOLIO_DUPLICATE_ISIN', 'Portfolio proposal contains duplicate ISINs.', {
        isin,
      });
    }
    seenIsins.add(isin);

    const candidate = candidateByIsin.get(isin);
    holding.isin = isin;
    holding.name = getCandidateDisplayName(candidate, holding.name, isin);

    if (!technicalOnly) {
      const defensiveCurrencyIssue = getDefensiveCurrencyIssue(candidate, portfolioInput, isin);
      if (defensiveCurrencyIssue) return defensiveCurrencyIssue;
      const thirdCurrencyHedgeIssue = getThirdCurrencyHedgeIssue(candidate, portfolioInput, isin);
      if (thirdCurrencyHedgeIssue) return thirdCurrencyHedgeIssue;
    }

    const weight = technicalOnly ? getFinitePct(holding?.weight) : getIntegerPct(holding?.weight);
    if (weight === null || weight <= 0) {
      return createProposalValidationIssue(
        'PORTFOLIO_HOLDING_WEIGHT_INVALID',
        technicalOnly
          ? 'Portfolio holding weights must be positive percentages.'
          : 'Portfolio holding weights must be positive integers.',
        { isin, weight: holding?.weight }
      );
    }

    const bucket = candidateAllocationBucket(candidate);
    if (!bucket) {
      return createProposalValidationIssue(
        'PORTFOLIO_UNKNOWN_ASSET_BUCKET',
        'Portfolio proposal contains a candidate with unknown asset allocation bucket.',
        { isin, kind: candidate?.k || null }
      );
    }

    if (!technicalOnly && !isInstrumentAllowed(candidate?.k, portfolioInput)) {
      return createProposalValidationIssue(
        'PORTFOLIO_INSTRUMENT_NOT_ALLOWED',
        'Portfolio proposal contains an instrument type not allowed by portfolioInput.instruments.',
        { isin, kind: candidate?.k || null, instruments: portfolioInput?.instruments || null }
      );
    }

    computedAllocation[bucket] += weight;
    holdingsWeightSum += weight;
  }

  if (!technicalOnly) {
    const concentrationIssue = evaluatePortfolioConcentrationConstraints({
      holdings,
      candidateUniverse: candidateUniverse || executableUniverse,
      riskProfileResult,
    });
    if (concentrationIssue) {
      const issueIsin = normalizeImportedIsin(concentrationIssue?.details?.isin);
      const requestedRow = requestedHoldingRows.find((holding) => holding.isin === issueIsin) || null;
      const candidate = candidateByIsin.get(issueIsin) || null;
      const intendedCandidate = findCandidateEntryByDisplayName(candidateByIsin, requestedRow?.name);
      return createProposalValidationIssue(concentrationIssue.code, concentrationIssue.message, {
        ...concentrationIssue.details,
        candidateName: candidate ? getCandidateDisplayName(candidate, requestedRow?.name, issueIsin) : null,
        requestedName: requestedRow?.name || null,
        matchingCandidateIsin: intendedCandidate?.[0] || null,
        matchingCandidateName: intendedCandidate
          ? getCandidateDisplayName(intendedCandidate[1], requestedRow?.name, intendedCandidate[0])
          : null,
      });
    }
  }

  if (technicalOnly ? Math.abs(holdingsWeightSum - 100) > PERCENTAGE_TOLERANCE : holdingsWeightSum !== 100) {
    return createProposalValidationIssue('PORTFOLIO_HOLDING_WEIGHTS_SUM_INVALID', 'Portfolio holdings must sum to 100.', {
      sum: holdingsWeightSum,
    });
  }

  const normalizedAllocation = {};
  for (const key of ['equities', 'bonds', 'commodities', 'cash']) {
    const value = technicalOnly ? getFinitePct(allocation[key]) : getIntegerPct(allocation[key]);
    if (value === null || value < 0) {
      return createProposalValidationIssue(
        'PORTFOLIO_ASSET_ALLOCATION_INVALID',
        technicalOnly
          ? 'Portfolio asset_allocation values must be non-negative percentages.'
          : 'Portfolio asset_allocation values must be non-negative integers.',
        { key, value: allocation[key] }
      );
    }
    normalizedAllocation[key] = value;
  }

  const allocationTotal = Object.values(normalizedAllocation).reduce((sum, value) => sum + value, 0);
  if (technicalOnly ? Math.abs(allocationTotal - 100) > PERCENTAGE_TOLERANCE : allocationTotal !== 100) {
    return createProposalValidationIssue(
      'PORTFOLIO_ASSET_ALLOCATION_SUM_INVALID',
      'Portfolio asset_allocation must sum to 100.',
      { sum: allocationTotal }
    );
  }

  for (const key of ['equities', 'bonds', 'commodities', 'cash']) {
    const allocationMatches = technicalOnly
      ? Math.abs(normalizedAllocation[key] - computedAllocation[key]) <= PERCENTAGE_TOLERANCE
      : normalizedAllocation[key] === computedAllocation[key];
    if (!allocationMatches) {
      return createProposalValidationIssue(
        'PORTFOLIO_ASSET_ALLOCATION_INCOHERENT',
        'Portfolio asset_allocation must match selected holdings.',
        { key, declared: normalizedAllocation[key], computed: computedAllocation[key] }
      );
    }
  }

  if (!technicalOnly) {
    const architectureEvaluation = evaluatePortfolioArchitecture({
      holdings,
      candidateUniverse: candidateUniverse || executableUniverse,
    });
    if (!architectureEvaluation.respected) {
      return createProposalValidationIssue(
        'PORTFOLIO_EQUITY_ARCHITECTURE_NOT_RESPECTED',
        'Portfolio proposal does not use the selected equity architecture.',
        architectureEvaluation
      );
    }

    const profileMaxEquityPct =
      getEffectiveMaxEquityPct(portfolioInput, riskProfileResult) ?? getHardLimitValue(riskProfileResult, 'maxEquityPct');
    const normalizedAdaptationMaxEquityPct = Number(adaptationMaxEquityPct);
    const hasAdaptationEquityLimit =
      adaptationMaxEquityPct !== null &&
      adaptationMaxEquityPct !== undefined &&
      Number.isFinite(normalizedAdaptationMaxEquityPct) &&
      normalizedAdaptationMaxEquityPct >= 0 &&
      normalizedAdaptationMaxEquityPct <= 100;
    const normalizedBaselineMaxEquityPct = Number(baselineMaxEquityPct);
    const hasBaselineEquityLimit =
      baselineMaxEquityPct !== null &&
      baselineMaxEquityPct !== undefined &&
      Number.isFinite(normalizedBaselineMaxEquityPct) &&
      normalizedBaselineMaxEquityPct >= 0 &&
      normalizedBaselineMaxEquityPct <= 100;
    const effectiveMaxEquityPct = [
      profileMaxEquityPct,
      hasAdaptationEquityLimit ? normalizedAdaptationMaxEquityPct : null,
      hasBaselineEquityLimit ? normalizedBaselineMaxEquityPct : null,
    ]
      .filter((value) => value !== null && value !== undefined && Number.isFinite(Number(value)))
      .reduce((minimum, value) => Math.min(minimum, Number(value)), Number.POSITIVE_INFINITY);
    if (Number.isFinite(effectiveMaxEquityPct) && normalizedAllocation.equities > effectiveMaxEquityPct) {
      if (hasAdaptationEquityLimit && normalizedAdaptationMaxEquityPct <= Number(profileMaxEquityPct ?? 100)) {
        return createProposalValidationIssue(
          'PORTFOLIO_ADAPTATION_EQUITY_INCREASE_NOT_REQUESTED',
          'Portfolio adaptation increases equity without an explicit growth request.',
          {
            equities: normalizedAllocation.equities,
            maxEquityPct: normalizedAdaptationMaxEquityPct,
          }
        );
      }
      if (hasBaselineEquityLimit && normalizedBaselineMaxEquityPct <= Number(profileMaxEquityPct ?? 100)) {
        return createProposalValidationIssue(
          'PORTFOLIO_BASELINE_EQUITY_INCREASE_EXCEEDED',
          'Portfolio proposal increases equity beyond the allowed baseline tolerance.',
          {
            equities: normalizedAllocation.equities,
            maxEquityPct: normalizedBaselineMaxEquityPct,
          }
        );
      }
      return createProposalValidationIssue('PORTFOLIO_MAX_EQUITY_EXCEEDED', 'Portfolio exceeds max equity limit.', {
        equities: normalizedAllocation.equities,
        maxEquityPct: effectiveMaxEquityPct,
      });
    }

    const maxCommoditiesPct = getHardLimitValue(riskProfileResult, 'maxCommoditiesPct');
    if (maxCommoditiesPct !== null && normalizedAllocation.commodities > maxCommoditiesPct) {
      return createProposalValidationIssue(
        'PORTFOLIO_MAX_COMMODITIES_EXCEEDED',
        'Portfolio exceeds max commodities limit.',
        {
          commodities: normalizedAllocation.commodities,
          maxCommoditiesPct,
        }
      );
    }

    const liquidityPolicy = resolvePortfolioLiquidityPolicy(portfolioInput);
    const { minLiquidityPct } = liquidityPolicy;
    if (minLiquidityPct !== null && normalizedAllocation.cash < minLiquidityPct) {
      return createProposalValidationIssue(
        'PORTFOLIO_MIN_CASH_NOT_RESPECTED',
        'Portfolio does not respect min cash limit.',
        {
          cash: normalizedAllocation.cash,
          minLiquidityPct,
        }
      );
    }

    const allEquityAllocationIssue = getAllEquityAllocationIssue(normalizedAllocation, portfolioInput);
    if (allEquityAllocationIssue) return allEquityAllocationIssue;
  }

  return null;
}

function validateCreatePortfolioProposal(proposal, context = {}) {
  const issue = validateGeneratedPortfolioProposal(proposal, context);
  if (issue) return issue;

  const consistency = evaluateProfileConsistency(
    proposal.asset_allocation,
    context?.portfolioInput,
    context?.riskProfileResult
  );
  if (consistency.respected) return null;

  return createProposalValidationIssue(
    'PORTFOLIO_PROFILE_CONSISTENT_RISK_MISMATCH',
    'Portfolio proposal risk is not consistent with the investor risk profile.',
    {
      investorRisk: consistency.investorRisk,
      portfolioRisk: consistency.portfolioRisk,
      investorRiskRank: consistency.investorRiskRank,
      portfolioRiskRank: consistency.portfolioRiskRank,
      riskDistance: consistency.riskDistance,
      equities: Number(proposal.asset_allocation?.equities || 0),
      bonds: Number(proposal.asset_allocation?.bonds || 0),
      cash: Number(proposal.asset_allocation?.cash || 0),
    }
  );
}

function buildPreviousProposalRepairSnapshot(proposal) {
  if (!proposal || typeof proposal !== 'object') return null;

  const holdings = Array.isArray(proposal.holdings)
    ? proposal.holdings
        .map((holding) => {
          const isin = normalizeImportedIsin(holding?.isin);
          const weight = Number(holding?.weight);
          if (!isin || !Number.isFinite(weight)) return null;
          return { isin, weight };
        })
        .filter(Boolean)
    : [];
  if (!holdings.length) return null;

  const assetAllocation = {};
  ['equities', 'bonds', 'commodities', 'cash'].forEach((key) => {
    const value = Number(proposal.asset_allocation?.[key]);
    if (Number.isFinite(value)) assetAllocation[key] = value;
  });

  return {
    ...(Object.keys(assetAllocation).length ? { asset_allocation: assetAllocation } : {}),
    holdings,
  };
}

function buildPortfolioValidationRetryPrompt(prompt, issue = {}, context = {}) {
  if (issue?.code === 'PORTFOLIO_PROPOSAL_MODEL_ERROR' && issue?.details?.modelError?.code === 'NO_VALID_ISINS') {
    return `${prompt}

VALIDATION RETRY (MUST FOLLOW):
Your previous response reported NO_VALID_ISINS, but the server has already verified that the supplied candidate universe is executable for this request.

Retry the construction once using only the same candidate universe.
Do not invent ISINs and do not return an error merely because the choice is constrained.
Continue to respect every candidate mw and cap, every aggregate budget, the selected equity architecture and every hard suitability limit.
Keep the same client objective, risk profile, portfolio constraints and language.
Return the same JSON schema only.
- Keep integer holdings weights summing exactly to 100 and keep asset_allocation coherent with holdings.
- Return JSON only.`;
  }

  if (issue?.code === 'PORTFOLIO_DUPLICATE_ISIN') {
    const isin =
      typeof issue?.details?.isin === 'string' && issue.details.isin.trim()
        ? issue.details.isin.trim().toUpperCase()
        : 'the duplicated ISIN';

    const conflictingRows = Array.isArray(issue?.details?.conflictingRows) ? issue.details.conflictingRows : [];
    const exactMappings = conflictingRows
      .filter((row) => row?.matchingCandidateIsin && row?.matchingCandidateName)
      .map((row) => `- ${row.matchingCandidateName} -> ${row.matchingCandidateIsin}`)
      .filter((line, index, lines) => lines.indexOf(line) === index);

    return `${prompt}

VALIDATION RETRY (MUST FOLLOW):
Your previous proposal used the same ISIN more than once.

Violation:
- Duplicate ISIN: ${isin}
${exactMappings.length ? `\nExact candidate mappings for the names you confused:\n${exactMappings.join('\n')}` : ''}

Fix only this structural issue.
Every final holding must use a distinct ISIN from the same candidate universe.
For every selected ISIN, copy the exact matching candidate label into holdings[].name.
Merge duplicate exposure into one holding or choose a different valid candidate when needed.
Continue to respect every mw, cap, aggregate budget, architecture requirement and hard suitability limit.
Keep the same client objective, risk profile, portfolio constraints and language.
Return the same JSON schema only.
- Keep integer holdings weights summing exactly to 100 and keep asset_allocation coherent with holdings.
- Return JSON only.`;
  }

  if (issue?.code === 'PORTFOLIO_PROFILE_CONSISTENT_RISK_MISMATCH') {
    const details = issue.details && typeof issue.details === 'object' ? issue.details : {};
    const investorRisk =
      typeof details.investorRisk === 'string' && details.investorRisk ? details.investorRisk : 'the investor profile';
    const portfolioRisk =
      typeof details.portfolioRisk === 'string' && details.portfolioRisk ? details.portfolioRisk : 'an incompatible level';

    return `${prompt}

VALIDATION RETRY (MUST FOLLOW):
Your previous proposal was not compatible with riskUsage=profile_consistent.

Violation:
- Investor risk: ${investorRisk}
- Inferred portfolio risk: ${portfolioRisk}
- The two risk levels are two ranks apart.

Fix only this issue.
Use the same deterministic classification used by server validation:
- conservative: equities <= 45% AND bonds + cash >= 35%;
- aggressive: equities >= 75% AND bonds + cash <= 20%;
- balanced: every other allocation.
The inferred portfolio risk must be no more than one rank away from the investor risk.
Keep the same client objective, risk profile, portfolio constraints and language.
Respect all hard limits and use only the same candidate universe.
Return the same JSON schema only.
- Regenerate the portfolio using the same user input, same candidate universe and same output schema.
- Keep integer holdings weights summing exactly to 100 and keep asset_allocation coherent with holdings.
- Return JSON only.`;
  }

  if (issue?.code === 'PORTFOLIO_ALL_EQUITY_ALLOCATION_REQUIRED') {
    return `${prompt}

VALIDATION RETRY (MUST FOLLOW):
Your previous proposal did not respect the explicit all-equity mode.

Fix only this allocation issue.
- asset_allocation must be exactly 100% equities, 0% bonds, 0% commodities and 0% cash.
- Every selected holding must be an equity instrument from the same candidate universe.
- Keep integer holding weights summing exactly to 100.
- Continue to respect every holding cap, aggregate budget, architecture requirement and hard suitability limit.
- Do not use leverage and do not invent ISINs.
- Return the same JSON schema only.
- Return JSON only.`;
  }

  if (
    issue?.code === 'PORTFOLIO_HOLDING_WEIGHT_INVALID' ||
    issue?.code === 'PORTFOLIO_HOLDING_WEIGHTS_SUM_INVALID' ||
    issue?.code === 'PORTFOLIO_ASSET_ALLOCATION_INCOHERENT'
  ) {
    const details = issue.details && typeof issue.details === 'object' ? issue.details : {};
    const isWeightSumIssue = issue.code === 'PORTFOLIO_HOLDING_WEIGHTS_SUM_INVALID';
    const isHoldingWeightIssue = issue.code === 'PORTFOLIO_HOLDING_WEIGHT_INVALID';
    const sum = Number(details.sum);
    const isin = typeof details.isin === 'string' && details.isin ? details.isin : 'the invalid holding';
    const weight = Number(details.weight);
    const key = typeof details.key === 'string' && details.key ? details.key : 'an allocation bucket';
    const declared = Number(details.declared);
    const computed = Number(details.computed);
    let violation;
    if (isHoldingWeightIssue) {
      violation = `- ${isin}: weight ${Number.isFinite(weight) ? `${weight}%` : 'invalid'}`;
    } else if (isWeightSumIssue) {
      violation = `- Holdings weight sum: ${Number.isFinite(sum) ? `${sum}%` : 'not 100%'}`;
    } else {
      violation = `- ${key}: declared ${Number.isFinite(declared) ? `${declared}%` : 'invalid'}, computed from holdings ${
        Number.isFinite(computed) ? `${computed}%` : 'invalid'
      }`;
    }

    return `${prompt}

VALIDATION RETRY (MUST FOLLOW):
Your previous proposal was structurally inconsistent.

Violation:
${violation}

Fix only the weights and allocation coherence issue.
Preserve the same prudent/aggressive intent expressed by the previous strategy and the same client objective, riskUsage, horizon, income need, planned withdrawals, hedge preference and yield preference.
Use the same holdings when feasible; if a holding weight changes, keep the intended asset-class composition as close as possible.
Remove any zero-weight holding instead of returning it in holdings[].
Use only the same candidate universe and continue to respect every hard limit.
Return the same JSON schema only.
- Every holdings[].weight must be a positive integer and all holding weights must sum exactly to 100.
- asset_allocation must use non-negative integers, sum exactly to 100 and match the selected holdings exactly.
- Return JSON only.`;
  }

  if (issue?.code === 'PORTFOLIO_HOLDING_OUTSIDE_CANDIDATE_UNIVERSE') {
    const details = issue.details && typeof issue.details === 'object' ? issue.details : {};
    const isin =
      typeof details.isin === 'string' && details.isin.trim() ? details.isin.trim().toUpperCase() : 'the invalid ISIN';

    return `${prompt}

VALIDATION RETRY (MUST FOLLOW):
Your previous proposal used an ISIN outside the candidate universe.

Invalid holding:
- ${isin}

Fix only this issue.
Use ONLY ISINs explicitly listed in the same candidate universe.
Do not invent new instruments.
Do not keep, add or replace with instruments outside the candidate universe.
Keep the same client objective, risk profile, portfolio constraints and language.
Return the same JSON schema only.
- The previous proposal is invalid because ${isin} is not available in the candidate universe.
- Regenerate the portfolio using the same user input, same candidate universe and same output schema.
- Every holdings[].isin MUST appear in the candidate universe already provided in this prompt.
- Keep integer weights summing exactly to 100 and keep asset_allocation coherent with holdings.
- Return JSON only.`;
  }

  if (issue?.code === 'PORTFOLIO_DEFENSIVE_CURRENCY_INCOMPATIBLE') {
    const details = issue.details && typeof issue.details === 'object' ? issue.details : {};
    const isin = typeof details.isin === 'string' ? details.isin : 'the incompatible defensive holding';
    const baseCurrency = typeof details.baseCurrency === 'string' ? details.baseCurrency : 'the base currency';
    const exposure = details.hedged
      ? `hedged to ${details.hedgeTo || 'another currency'}`
      : `quoted in ${details.quoteCurrency || 'another currency'} without an explicit hedge`;

    return `${prompt}

VALIDATION RETRY (MUST FOLLOW):
Your previous proposal used a defensive holding incompatible with the requested currency protection.

Violation:
- ${isin} is ${exposure}; the requested base currency is ${baseCurrency}.

Fix only this issue.
Replace the incompatible bond/cash-like holding with a defensive candidate from the same supplied universe that is either explicitly hedged to ${baseCurrency} or unhedged and quoted in ${baseCurrency}.
Do not weaken the requested currency protection and do not invent ISINs.
Keep the same client objective, risk profile, allocation intent, portfolio constraints and language.
Continue to respect every mw, cap, aggregate budget and architecture requirement.
Return the same JSON schema only.
- Keep integer holdings weights summing exactly to 100 and keep asset_allocation coherent with holdings.
- Return JSON only.`;
  }

  if (
    issue?.code === 'PORTFOLIO_MAX_EQUITY_EXCEEDED' ||
    issue?.code === 'PORTFOLIO_ADAPTATION_EQUITY_INCREASE_NOT_REQUESTED' ||
    issue?.code === 'PORTFOLIO_MAX_COMMODITIES_EXCEEDED' ||
    issue?.code === 'PORTFOLIO_MIN_CASH_NOT_RESPECTED'
  ) {
    const details = issue.details && typeof issue.details === 'object' ? issue.details : {};
    let current = Number(details.cash);
    let limit = Number(details.minLiquidityPct);
    let label = 'cash allocation';

    if (
      issue.code === 'PORTFOLIO_MAX_EQUITY_EXCEEDED' ||
      issue.code === 'PORTFOLIO_ADAPTATION_EQUITY_INCREASE_NOT_REQUESTED'
    ) {
      current = Number(details.equities);
      limit = Number(details.maxEquityPct);
      label = 'equity allocation';
    } else if (issue.code === 'PORTFOLIO_MAX_COMMODITIES_EXCEEDED') {
      current = Number(details.commodities);
      limit = Number(details.maxCommoditiesPct);
      label = 'commodities allocation';
    }

    const rule =
      issue.code === 'PORTFOLIO_MIN_CASH_NOT_RESPECTED'
        ? `Cash must be at least ${Number.isFinite(limit) ? `${Number(limit.toFixed(2))}%` : 'the minimum limit'}.`
        : `${label} must not exceed ${Number.isFinite(limit) ? `${Number(limit.toFixed(2))}%` : 'the maximum limit'}.`;
    const currentText = Number.isFinite(current) ? `${Number(current.toFixed(2))}%` : 'invalid';

    return `${prompt}

VALIDATION RETRY (MUST FOLLOW):
Your previous proposal violated a hard asset-allocation limit.

Violation:
- ${label}: ${currentText}
- Rule: ${rule}

Fix only this issue.
${
  issue.code === 'PORTFOLIO_ADAPTATION_EQUITY_INCREASE_NOT_REQUESTED'
    ? '- The client did not request more growth: finance new thematic equity holdings by reducing other equity holdings, not by increasing total equity.\n'
    : ''
}If the user provided an incompatible manual allocation, adapt it minimally to respect the client risk profile and explain the adjustment in warnings.
Keep the same client objective, risk profile, portfolio constraints and language.
Use only the same candidate universe.
Return the same JSON schema only.
- Regenerate the portfolio using the same user input, same candidate universe and same output schema.
- Keep integer holdings weights summing exactly to 100 and keep asset_allocation coherent with holdings.
- Return JSON only.`;
  }

  if (issue?.code === 'PORTFOLIO_CANDIDATE_CAP_EXCEEDED') {
    const details = issue.details && typeof issue.details === 'object' ? issue.details : {};
    const isin = typeof details.isin === 'string' ? details.isin : 'the holding';
    const weight = Number(details.weight);
    const cap = Number(details.cap);
    const candidateName = typeof details.candidateName === 'string' ? details.candidateName : null;
    const requestedName = typeof details.requestedName === 'string' ? details.requestedName : null;
    const matchingCandidateIsin = typeof details.matchingCandidateIsin === 'string' ? details.matchingCandidateIsin : null;
    const matchingCandidateName = typeof details.matchingCandidateName === 'string' ? details.matchingCandidateName : null;
    const previousProposal = buildPreviousProposalRepairSnapshot(context?.proposal);
    const minimalRepairRules = previousProposal
      ? `
Previous proposal to repair (compact server snapshot):
${JSON.stringify(previousProposal)}

Minimal repair requirements:
- Preserve asset_allocation exactly when feasible.
- Preserve every non-violating holding; do not remove or replace it.
- Reduce the reported holding to its cap. If another holding also violates its own cap, repair it minimally too.
- Change weights of compliant holdings only to absorb the exact excess weight, preferably inside the same asset class.
- Add the minimum number of new holdings needed and do not reweight unrelated holdings.
- If an exact minimal repair is infeasible because of mw, cap, aggregate budgets, architecture or hard limits, make only the smallest additional changes required.
- Update client-facing narrative only as needed to match the repaired holdings and allocation.
`
      : '';
    return `${prompt}

VALIDATION RETRY (MUST FOLLOW):
Your previous proposal exceeded a candidate-specific concentration cap.

Violation:
- ${isin}: ${Number.isFinite(weight) ? `${weight}%` : 'invalid weight'}
- Candidate cap: ${Number.isFinite(cap) ? `${cap}%` : 'invalid cap'}
${candidateName ? `- Exact candidate mapping: ${candidateName} -> ${isin}` : ''}
${
  requestedName && matchingCandidateName && matchingCandidateIsin && matchingCandidateIsin !== isin
    ? `- You labelled that row as ${requestedName}; the exact matching candidate is ${matchingCandidateName} -> ${matchingCandidateIsin}`
    : ''
}
${minimalRepairRules}

Fix only this issue.
Every selected holding must have an integer weight between its mw and cap fields.
Continue to respect aggregateBudgets for every budgetGroup.
Use only the same candidate universe and return the same JSON schema only.
- Return JSON only.`;
  }

  if (issue?.code === 'PORTFOLIO_AGGREGATE_BUDGET_EXCEEDED') {
    const details = issue.details && typeof issue.details === 'object' ? issue.details : {};
    const budgetGroup = typeof details.budgetGroup === 'string' ? details.budgetGroup : 'the aggregate group';
    const weight = Number(details.weight);
    const budget = Number(details.budget);
    return `${prompt}

VALIDATION RETRY (MUST FOLLOW):
Your previous proposal exceeded an aggregate concentration budget.

Violation:
- budgetGroup: ${budgetGroup}
- Selected total: ${Number.isFinite(weight) ? `${weight}%` : 'invalid total'}
- Aggregate budget: ${Number.isFinite(budget) ? `${budget}%` : 'invalid budget'}

Fix only this issue.
Reduce the total weight of all holdings with budgetGroup=${budgetGroup} to the aggregate budget or below.
Continue to respect each holding's mw and cap fields.
Use only the same candidate universe and return the same JSON schema only.
- Return JSON only.`;
  }

  if (issue?.code === 'PORTFOLIO_EQUITY_ARCHITECTURE_NOT_RESPECTED') {
    const details = issue.details && typeof issue.details === 'object' ? issue.details : {};
    const architecture = typeof details.architecture === 'string' ? details.architecture : 'the selected architecture';
    const requirements = Array.isArray(details.missingRequirements) ? details.missingRequirements : [];
    const requirementText = requirements.length
      ? requirements
          .map((requirement) => `- one holding from: ${(Array.isArray(requirement) ? requirement : []).join(', ')}`)
          .join('\n')
      : '- use the required core category already selected for this portfolio';

    return `${prompt}

VALIDATION RETRY (MUST FOLLOW):
Your previous proposal did not implement the selected equity architecture.

Selected architecture: ${architecture}
Missing category requirements:
${requirementText}

Fix only this issue.
Select at least one holding from each missing category requirement.
Continue to respect every candidate mw and cap, every aggregate budget and every hard suitability limit.
Use only the same candidate universe and return the same JSON schema only.
- Keep integer holdings weights summing exactly to 100 and keep asset_allocation coherent with holdings.
- Return JSON only.`;
  }

  return null;
}

function createPortfolioProposalValidationError(issue) {
  const error = new Error(issue?.message || 'Portfolio proposal failed server-side validation.');
  error.code = issue?.code || 'PORTFOLIO_PROPOSAL_INVALID';
  error.validationIssue = issue;
  return error;
}

function buildPortfolioProposalValidationErrorPayload(issue) {
  return {
    error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
    code: issue?.code || 'PORTFOLIO_PROPOSAL_INVALID',
    message: issue?.message || 'Portfolio proposal failed server-side validation.',
    details: issue?.details || {},
  };
}

function assertValidGeneratedPortfolioProposal(proposal, context = {}) {
  const issue = validateGeneratedPortfolioProposal(proposal, context);
  if (issue) throw createPortfolioProposalValidationError(issue);
  return proposal;
}

module.exports = {
  assertValidGeneratedPortfolioProposal,
  buildPortfolioProposalValidationErrorPayload,
  buildPortfolioValidationRetryPrompt,
  createPortfolioProposalValidationError,
  createProposalValidationIssue,
  getHardLimitValue,
  universeKindToAllocationBucket,
  validateCreatePortfolioProposal,
  validateGeneratedPortfolioProposal,
};
