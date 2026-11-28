const { normalizePortfolioPreferenceThemeIds } = require('../config/portfolioPreferenceThemes');
const { CURRENCY_HEDGE_MODES, normalizeCurrencyHedgeMode } = require('./portfolioCurrencyHedgePolicy.service');

function normalizeText(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function normalizeIsin(value) {
  return normalizeText(value).toUpperCase();
}

function normalizeCategoryId(value) {
  return normalizeText(value).toUpperCase();
}

function getCandidateIsin(candidate) {
  return normalizeIsin(candidate?.i || candidate?.isin || candidate?.assetId || candidate?.assetIsin);
}

function getExplicitPreferenceTags(source) {
  if (!source || typeof source !== 'object' || !Array.isArray(source.preferenceTags)) return [];
  return normalizePortfolioPreferenceThemeIds(source.preferenceTags);
}

function getEffectivePreferenceTags(portfolioInput, requestedChanges) {
  const requestedPreferenceTags = getExplicitPreferenceTags(requestedChanges);
  if (requestedChanges?.preferenceTagsProvided === true) return requestedPreferenceTags;
  return requestedPreferenceTags.length ? requestedPreferenceTags : getExplicitPreferenceTags(portfolioInput);
}

function getCandidatePreferenceThemeIds(candidate) {
  return Array.from(
    new Set(
      normalizePortfolioPreferenceThemeIds(
        Array.isArray(candidate?.preferenceThemeIds) ? candidate.preferenceThemeIds : [],
        { limit: Number.MAX_SAFE_INTEGER }
      )
    )
  );
}

function buildCandidatePreferencePriorityIndex(candidates, preferenceSource) {
  const rows = Array.isArray(candidates) ? candidates : [];
  const preferenceTags = getExplicitPreferenceTags(preferenceSource);
  const matchesByIsin = new Map();
  rows.forEach((candidate) => {
    const preferenceThemeIds = new Set(getCandidatePreferenceThemeIds(candidate));
    const matchedTags = preferenceTags.filter((tag) => preferenceThemeIds.has(tag));
    const isin = getCandidateIsin(candidate);
    if (!isin || !matchedTags.length) return;
    matchesByIsin.set(isin, {
      matchType: 'canonical_theme',
      matchedTags,
      score: 100 + matchedTags.length,
    });
  });
  return {
    matchType: matchesByIsin.size > 0 ? 'canonical_theme' : null,
    preferenceTags,
    matchesByIsin,
  };
}

function applyContextualPreferencePriorities(candidates, preferenceSource, { resolutionCandidates } = {}) {
  const rows = Array.isArray(candidates) ? candidates : [];
  const priorityIndex = buildCandidatePreferencePriorityIndex(resolutionCandidates || rows, preferenceSource);
  return {
    candidates: rows.map((candidate) => {
      const preferencePriority = priorityIndex.matchesByIsin.get(getCandidateIsin(candidate));
      if (!preferencePriority) return candidate;
      return {
        ...candidate,
        contextualRank: 1,
        preferencePriority,
      };
    }),
    priorityIndex,
  };
}

function getCandidateCategoryId(candidate) {
  return normalizeCategoryId(candidate?.cat || candidate?.categoryId || candidate?.category);
}

function getPromptUniverseCandidates(promptUniverse) {
  if (Array.isArray(promptUniverse)) return promptUniverse;
  if (Array.isArray(promptUniverse?.candidates)) return promptUniverse.candidates;
  return [];
}

function withPromptUniverseCandidates(promptUniverse, candidates) {
  if (Array.isArray(promptUniverse)) {
    for (const key of [
      'aggregateBudgets',
      'policiesByIsin',
      'profileResolution',
      'currentGroupWeights',
      'architecture',
      'architectureRequirements',
      'architectureFeasible',
    ]) {
      if (promptUniverse[key] !== undefined) Object.assign(candidates, { [key]: promptUniverse[key] });
    }
    return candidates;
  }
  if (promptUniverse && typeof promptUniverse === 'object') {
    return {
      ...promptUniverse,
      candidates,
    };
  }
  return candidates;
}

function buildMembershipMetadataIndex(rows) {
  const membershipsByIsin = new Map();

  (Array.isArray(rows) ? rows : []).forEach((row) => {
    if (row?.enabled === false) return;
    const isin = getCandidateIsin(row);
    const categoryId = getCandidateCategoryId(row);
    const rank = Number(row?.rank ?? row?.membershipRank);
    if (!isin || !categoryId || !Number.isFinite(rank)) return;

    const memberships = membershipsByIsin.get(isin) || [];
    memberships.push({ categoryId, rank });
    membershipsByIsin.set(isin, memberships);
  });

  const uniqueByIsin = new Map();
  const ambiguousIsins = new Set();
  membershipsByIsin.forEach((memberships, isin) => {
    if (memberships.length === 1) uniqueByIsin.set(isin, memberships[0]);
    else ambiguousIsins.add(isin);
  });

  return {
    uniqueByIsin,
    ambiguousIsins,
  };
}

function getFirstDefined(source, keys) {
  for (const key of keys) {
    if (source && source[key] !== undefined && source[key] !== null && source[key] !== '') return source[key];
  }
  return undefined;
}

function withValueIfMissing(target, key, value) {
  if (target[key] !== undefined || value === undefined) return target;
  return { ...target, [key]: value };
}

function compactCandidateMetadata(candidate, classificationCandidate) {
  let compact = { ...candidate };
  const sources = [candidate, classificationCandidate].filter(Boolean);

  sources.forEach((source) => {
    compact = withValueIfMissing(compact, 'y', getFirstDefined(source, ['y', 'yield']));
    compact = withValueIfMissing(compact, 'qc', getFirstDefined(source, ['qc', 'quoteCurrency']));
    compact = withValueIfMissing(compact, 'h', getFirstDefined(source, ['h', 'hedged']));
    compact = withValueIfMissing(compact, 'ht', getFirstDefined(source, ['ht', 'hedgeTo']));
    compact = withValueIfMissing(compact, 'p', getFirstDefined(source, ['p', 'price']));
    compact = withValueIfMissing(compact, 'mw', getFirstDefined(source, ['mw', 'minimumWeight']));
    compact = withValueIfMissing(compact, 'fee', getFirstDefined(source, ['fee', 'annualFundCostPct']));
  });

  delete compact.yield;
  delete compact.quoteCurrency;
  delete compact.hedged;
  delete compact.hedgeTo;
  delete compact.price;
  delete compact.minimumWeight;

  return compact;
}

function enrichExecutableCandidatesWithClassificationMetadata({ promptUniverse, classificationUniverse } = {}) {
  const promptCandidates = getPromptUniverseCandidates(promptUniverse);
  const classificationCandidates = getPromptUniverseCandidates(classificationUniverse);
  const classificationByIsin = new Map();

  classificationCandidates.forEach((candidate) => {
    const isin = getCandidateIsin(candidate);
    if (!isin) return;
    const rows = classificationByIsin.get(isin) || [];
    rows.push(candidate);
    classificationByIsin.set(isin, rows);
  });

  const membershipIndex = buildMembershipMetadataIndex(classificationCandidates);
  const candidates = promptCandidates.map((candidate) => {
    const isin = getCandidateIsin(candidate);
    const classificationRows = classificationByIsin.get(isin) || [];
    const classificationCandidate = classificationRows[0] || null;
    const compact = compactCandidateMetadata(candidate, classificationCandidate);

    delete compact.categoryId;
    delete compact.category;
    delete compact.membershipRank;

    if (membershipIndex.ambiguousIsins.has(isin)) {
      delete compact.cat;
      delete compact.rank;
      return compact;
    }

    const membership = membershipIndex.uniqueByIsin.get(isin);
    if (membership) {
      compact.cat = membership.categoryId;
      compact.rank = membership.rank;
      return compact;
    }

    const existingCategoryId = getCandidateCategoryId(candidate);
    const existingRank = Number(candidate?.rank ?? candidate?.membershipRank);
    if (existingCategoryId) compact.cat = existingCategoryId;
    if (Number.isFinite(existingRank)) compact.rank = existingRank;
    return compact;
  });

  const promptIsins = new Set(promptCandidates.map(getCandidateIsin).filter(Boolean));
  const ambiguousMembershipIsins = Array.from(membershipIndex.ambiguousIsins)
    .filter((isin) => promptIsins.has(isin))
    .sort();
  return {
    promptUniverse: withPromptUniverseCandidates(promptUniverse, candidates),
    diagnostics: {
      ambiguousMembershipCount: ambiguousMembershipIsins.length,
      ambiguousMembershipIsins,
    },
  };
}

function toArray(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (value instanceof Set) return Array.from(value);
  return [value];
}

function addIsins(target, values) {
  toArray(values).forEach((value) => {
    const isin = normalizeIsin(typeof value === 'object' && value !== null ? value.isin || value.i : value);
    if (isin) target.add(isin);
  });
}

function buildPriorityIsinSets({ existingHoldings, requestedChanges } = {}) {
  const existingIsins = new Set();
  const requestedKeepIsins = new Set();
  const requestedAddIsins = new Set();
  const changes = requestedChanges && typeof requestedChanges === 'object' ? requestedChanges : {};

  addIsins(existingIsins, existingHoldings);
  addIsins(requestedKeepIsins, changes.keepIsins);
  addIsins(requestedAddIsins, changes.addIsins);
  addIsins(requestedAddIsins, changes.addHoldings);

  (Array.isArray(changes.isinConstraints) ? changes.isinConstraints : []).forEach((constraint) => {
    const action = normalizeText(constraint?.action).toLowerCase();
    if (action === 'keep') addIsins(requestedKeepIsins, constraint);
    if (action === 'add') addIsins(requestedAddIsins, constraint);
  });

  return {
    existingIsins,
    requestedKeepIsins,
    requestedAddIsins,
  };
}

function getExplicitHedgePreference(portfolioInput) {
  const mode = normalizeCurrencyHedgeMode(portfolioInput?.currencyHedge);
  if (mode !== CURRENCY_HEDGE_MODES.REDUCE_FX_RISK && mode !== CURRENCY_HEDGE_MODES.BONDS_ONLY) return null;
  const baseCurrency = normalizeText(portfolioInput?.baseCurrency).toUpperCase();
  if (!/^[A-Z]{3}$/.test(baseCurrency)) return null;
  return { mode, baseCurrency };
}

function getCurrencyPreference(portfolioInput) {
  const baseCurrency = normalizeText(portfolioInput?.baseCurrency).toUpperCase();
  if (!/^[A-Z]{3}$/.test(baseCurrency)) return null;
  const mode = normalizeCurrencyHedgeMode(portfolioInput?.currencyHedge) || 'unspecified';
  return { mode, baseCurrency };
}

function isBondOrCashLike(candidate) {
  const kind = normalizeText(candidate?.k || candidate?.kind || candidate?.type).toUpperCase();
  const categoryId = getCandidateCategoryId(candidate);
  const assetClass = normalizeText(candidate?.ac || candidate?.assetClass).toLowerCase();
  return (
    kind === 'BOND' ||
    kind.startsWith('ETF_BD') ||
    kind.startsWith('ETF_MM') ||
    assetClass === 'bond' ||
    assetClass === 'bonds' ||
    assetClass === 'cash' ||
    categoryId.startsWith('BD_') ||
    categoryId.startsWith('CASH_')
  );
}

function getCurrencyCompatibilityTier(candidate, portfolioInput) {
  const preference = getCurrencyPreference(portfolioInput);
  if (!preference) return 0;

  const defensive = isBondOrCashLike(candidate);
  const hedged = candidate?.h === true || candidate?.hedged === true;
  const hedgeTo = normalizeText(candidate?.ht || candidate?.hedgeTo).toUpperCase();
  const quoteCurrency = normalizeText(candidate?.qc || candidate?.quoteCurrency).toUpperCase();
  const hedgedToBase = hedged && hedgeTo === preference.baseCurrency;
  const hedgedToOther = hedged && Boolean(hedgeTo) && hedgeTo !== preference.baseCurrency;
  const quotedInBase = quoteCurrency === preference.baseCurrency;

  if (hedgedToOther) return 4;

  if (preference.mode === 'none') {
    if (!hedged) return defensive && quotedInBase ? 0 : 1;
    return 3;
  }

  if (
    preference.mode === CURRENCY_HEDGE_MODES.REDUCE_FX_RISK ||
    (preference.mode === CURRENCY_HEDGE_MODES.BONDS_ONLY && defensive)
  ) {
    if (hedgedToBase) return 0;
    if (!hedged && defensive && quotedInBase) return 1;
    if (!hedged) return 2;
    return 3;
  }

  if (preference.mode === CURRENCY_HEDGE_MODES.BONDS_ONLY) {
    if (!hedged) return 0;
    if (hedgedToBase) return 2;
    return 3;
  }

  if (!hedged) return defensive && quotedInBase ? 0 : 1;
  if (hedgedToBase) return 1;
  return 3;
}

function hasPreferredHedge(candidate, hedgePreference) {
  if (!hedgePreference) return false;
  if (hedgePreference.mode === CURRENCY_HEDGE_MODES.BONDS_ONLY && !isBondOrCashLike(candidate)) return false;
  const hedged = candidate?.h === true || candidate?.hedged === true;
  const hedgeTo = normalizeText(candidate?.ht || candidate?.hedgeTo).toUpperCase();
  return hedged && hedgeTo === hedgePreference.baseCurrency;
}

function hasPreferredQuoteCurrency(candidate, portfolioInput) {
  if (!isBondOrCashLike(candidate)) return false;
  const baseCurrency = normalizeText(portfolioInput?.baseCurrency).toUpperCase();
  if (!/^[A-Z]{3}$/.test(baseCurrency)) return false;
  const quoteCurrency = normalizeText(candidate?.qc || candidate?.quoteCurrency).toUpperCase();
  return quoteCurrency === baseCurrency;
}

function getExplicitYieldPreference(portfolioInput) {
  const preference = normalizeText(portfolioInput?.yieldPreference).toLowerCase();
  if (preference === 'accumulation' || preference === 'accumulating') return 'accumulating';
  if (preference === 'distribution' || preference === 'distributing') return 'distributing';
  return null;
}

function getCandidateYield(candidate) {
  const value = normalizeText(candidate?.y || candidate?.yield).toLowerCase();
  if (value === 'accumulation' || value === 'accumulating') return 'accumulating';
  if (value === 'distribution' || value === 'distributing') return 'distributing';
  return null;
}

function hasStrongPlannedWithdrawal(portfolioInput) {
  return (Array.isArray(portfolioInput?.plannedWithdrawals) ? portfolioInput.plannedWithdrawals : []).some(
    (withdrawal) => withdrawal?.probability === 'certain' || withdrawal?.probability === 'probable'
  );
}

function usesShortMaturityPriority(portfolioInput) {
  const objective = normalizeText(portfolioInput?.objective).toLowerCase();
  const riskUsage = normalizeText(portfolioInput?.riskUsage).toLowerCase();
  return (
    portfolioInput?.horizonBucket === 'lt_12m' &&
    (riskUsage === 'capital_protection' || objective === 'capital_preservation' || objective === 'cash_parking') &&
    hasStrongPlannedWithdrawal(portfolioInput)
  );
}

function getExplicitMaturityRange(candidate) {
  const label = normalizeText(candidate?.l || candidate?.label || candidate?.name).toLowerCase();
  const range = label.match(/(\d+)\s*[-–]\s*(\d+)\s*(month|months|mo|mth|mese|mesi|y|yr|yrs|year|years|anno|anni)?\b/);
  if (!range) return null;

  const minimum = Number(range[1]);
  const maximum = Number(range[2]);
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || maximum < minimum) return null;

  const unit = range[3] || 'years';
  const multiplier = /^(month|months|mo|mth|mese|mesi)$/.test(unit) ? 1 : 12;
  return {
    minimumMonths: minimum * multiplier,
    maximumMonths: maximum * multiplier,
  };
}

function compareExplicitMaturity(left, right, portfolioInput) {
  if (!usesShortMaturityPriority(portfolioInput)) return 0;
  const leftRange = getExplicitMaturityRange(left);
  const rightRange = getExplicitMaturityRange(right);
  if (!leftRange || !rightRange) return 0;
  return leftRange.maximumMonths - rightRange.maximumMonths || leftRange.minimumMonths - rightRange.minimumMonths;
}

function compareBooleanPriority(a, b) {
  if (a === b) return 0;
  return a ? -1 : 1;
}

function compareFiniteNumbers(a, b) {
  const left = a === null || a === undefined || a === '' ? Number.NaN : Number(a);
  const right = b === null || b === undefined || b === '' ? Number.NaN : Number(b);
  const leftFinite = Number.isFinite(left);
  const rightFinite = Number.isFinite(right);
  if (leftFinite && rightFinite && left !== right) return left - right;
  if (leftFinite !== rightFinite) return leftFinite ? -1 : 1;
  return 0;
}

function buildIntraCategoryComparator({
  portfolioInput,
  existingHoldings,
  requestedChanges,
  preferencePrioritiesByIsin,
} = {}) {
  const { existingIsins, requestedKeepIsins, requestedAddIsins } = buildPriorityIsinSets({
    existingHoldings,
    requestedChanges,
  });
  const hedgePreference = getExplicitHedgePreference(portfolioInput);
  const yieldPreference = getExplicitYieldPreference(portfolioInput);
  return (left, right) => {
    const leftIsin = getCandidateIsin(left);
    const rightIsin = getCandidateIsin(right);
    const leftPreferenceMatch = preferencePrioritiesByIsin?.get(leftIsin) || left?.preferencePriority || null;
    const rightPreferenceMatch = preferencePrioritiesByIsin?.get(rightIsin) || right?.preferencePriority || null;
    const priorities = [
      compareFiniteNumbers(
        getCurrencyCompatibilityTier(left, portfolioInput),
        getCurrencyCompatibilityTier(right, portfolioInput)
      ),
      compareBooleanPriority(existingIsins.has(leftIsin), existingIsins.has(rightIsin)),
      compareBooleanPriority(requestedKeepIsins.has(leftIsin), requestedKeepIsins.has(rightIsin)),
      compareBooleanPriority(requestedAddIsins.has(leftIsin), requestedAddIsins.has(rightIsin)),
      compareBooleanPriority(leftPreferenceMatch !== null, rightPreferenceMatch !== null),
      compareFiniteNumbers(rightPreferenceMatch?.score, leftPreferenceMatch?.score),
      compareBooleanPriority(hasPreferredHedge(left, hedgePreference), hasPreferredHedge(right, hedgePreference)),
      compareBooleanPriority(
        hasPreferredQuoteCurrency(left, portfolioInput),
        hasPreferredQuoteCurrency(right, portfolioInput)
      ),
      compareBooleanPriority(
        yieldPreference !== null && getCandidateYield(left) === yieldPreference,
        yieldPreference !== null && getCandidateYield(right) === yieldPreference
      ),
      compareExplicitMaturity(left, right, portfolioInput),
      compareFiniteNumbers(left?.rank ?? left?.membershipRank, right?.rank ?? right?.membershipRank),
      compareFiniteNumbers(left?.mw ?? left?.minimumWeight, right?.mw ?? right?.minimumWeight),
    ];

    const priority = priorities.find((value) => value !== 0);
    if (priority !== undefined) return priority;
    return leftIsin.localeCompare(rightIsin);
  };
}

function reorderCandidatesWithinCategorySlots({
  promptUniverse,
  portfolioInput,
  existingHoldings,
  requestedChanges,
  preferencePrioritiesByIsin,
} = {}) {
  const candidates = getPromptUniverseCandidates(promptUniverse);
  const indicesByCategory = new Map();

  candidates.forEach((candidate, index) => {
    const categoryId = getCandidateCategoryId(candidate);
    if (!categoryId) return;
    const indices = indicesByCategory.get(categoryId) || [];
    indices.push(index);
    indicesByCategory.set(categoryId, indices);
  });

  const reordered = [...candidates];
  const preferenceSource = {
    preferenceTags: getEffectivePreferenceTags(portfolioInput, requestedChanges),
  };
  const resolvedPreferencePriorities =
    preferencePrioritiesByIsin instanceof Map
      ? preferencePrioritiesByIsin
      : buildCandidatePreferencePriorityIndex(candidates, preferenceSource).matchesByIsin;
  const compare = buildIntraCategoryComparator({
    portfolioInput,
    existingHoldings,
    requestedChanges,
    preferencePrioritiesByIsin: resolvedPreferencePriorities,
  });
  indicesByCategory.forEach((indices) => {
    const categoryId = getCandidateCategoryId(candidates[indices[0]]);
    const categoryCandidates = indices.map((index) => candidates[index]).sort(compare);
    const rankedCategoryCandidates =
      categoryId === 'BD_GOV_SHORT_CORE' && usesShortMaturityPriority(portfolioInput)
        ? categoryCandidates.map((candidate, position) => ({ ...candidate, contextualRank: position + 1 }))
        : categoryCandidates;
    indices.forEach((index, position) => {
      reordered[index] = rankedCategoryCandidates[position];
    });
  });

  return withPromptUniverseCandidates(promptUniverse, reordered);
}

function prepareExecutablePromptUniverse({
  promptUniverse,
  classificationUniverse,
  portfolioInput,
  existingHoldings,
  requestedChanges,
} = {}) {
  const enrichment = enrichExecutableCandidatesWithClassificationMetadata({
    promptUniverse,
    classificationUniverse,
  });
  const preferenceSource = {
    preferenceTags: getEffectivePreferenceTags(portfolioInput, requestedChanges),
  };
  const classificationCandidates = getPromptUniverseCandidates(classificationUniverse);
  const priorityIndex = buildCandidatePreferencePriorityIndex(
    classificationCandidates.length ? classificationCandidates : getPromptUniverseCandidates(enrichment.promptUniverse),
    preferenceSource
  );
  const reordered = reorderCandidatesWithinCategorySlots({
    promptUniverse: enrichment.promptUniverse,
    portfolioInput,
    existingHoldings,
    requestedChanges,
    preferencePrioritiesByIsin: priorityIndex.matchesByIsin,
  });
  const prioritizedCandidates = getPromptUniverseCandidates(reordered).map((candidate) => {
    const contextualRank = Number(candidate?.contextualRank);
    const prioritized = {
      ...candidate,
      ...(Number.isFinite(contextualRank) ? { rank: contextualRank } : {}),
      ...(priorityIndex.matchesByIsin.has(getCandidateIsin(candidate)) ? { rank: 1 } : {}),
    };
    delete prioritized.contextualRank;
    return prioritized;
  });
  return {
    promptUniverse: withPromptUniverseCandidates(reordered, prioritizedCandidates),
    diagnostics: enrichment.diagnostics,
  };
}

module.exports = {
  applyContextualPreferencePriorities,
  buildCandidatePreferencePriorityIndex,
  buildIntraCategoryComparator,
  buildMembershipMetadataIndex,
  enrichExecutableCandidatesWithClassificationMetadata,
  getExplicitPreferenceTags,
  prepareExecutablePromptUniverse,
  reorderCandidatesWithinCategorySlots,
};
