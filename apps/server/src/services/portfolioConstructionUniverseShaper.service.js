const { applyEquityArchitecturePolicy } = require('./equityArchitecturePolicy.service');
const { getCategoryConstructionMeta } = require('./categoryConstructionMeta.service');
const { buildExistingHoldingsExposureSummary } = require('./portfolioConstructionExposureSummary.service');
const {
  buildCandidatePreferencePriorityIndex,
  buildMembershipMetadataIndex,
  getExplicitPreferenceTags,
} = require('./portfolioCandidatePriority.service');
const { applyConcentrationPolicyToCandidates } = require('./portfolioConcentrationPolicy.service');
const { architectureIsExecutable, getArchitectureCategoryRequirements } = require('./portfolioFeasibility.service');
const { isAllEquityRiskUsage } = require('./portfolioAllEquityPolicy.service');

const PORTFOLIO_AWARE_FLOWS = new Set(['import_improved', 'rebalance_suggest', 'rebalance_adapt']);
const PORTFOLIO_AWARE_BASELINE_GLOBAL_CORE_REMOVE = new Set([
  'developed_core',
  'emerging_core',
  'developed_ex_us_component',
  'regional_tilt',
]);
const PORTFOLIO_AWARE_BASELINE_MODULAR_REMOVE = new Set(['global_core', 'developed_ex_us_component']);
const PORTFOLIO_AWARE_BASELINE_DEVELOPED_EX_US_REMOVE = new Set(['developed_ex_us_component']);

function normalizePolicyMode(mode) {
  if (mode == null) return 'enabled';
  return String(mode).trim().toLowerCase() === 'enabled' ? 'enabled' : 'disabled';
}

function resolvePolicyMode(mode = process.env.PORTFOLIO_EQUITY_ARCHITECTURE_POLICY_MODE) {
  return normalizePolicyMode(mode);
}

function getPromptUniverseCandidates(promptUniverse) {
  if (Array.isArray(promptUniverse)) return promptUniverse;
  if (Array.isArray(promptUniverse?.candidates)) return promptUniverse.candidates;
  return [];
}

function getClassificationUniverseCandidates(classificationUniverse, fallbackCandidates) {
  if (classificationUniverse == null) return fallbackCandidates;

  const candidates = getPromptUniverseCandidates(classificationUniverse);
  return candidates.length ? candidates : fallbackCandidates;
}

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
  return normalizeIsin(candidate?.i || candidate?.isin);
}

function getCandidateCategoryId(candidate) {
  return normalizeCategoryId(candidate?.cat || candidate?.categoryId || candidate?.category);
}

function getCandidateEquityRole(candidate) {
  const meta = getCategoryConstructionMeta(getCandidateCategoryId(candidate));
  if (meta?.equityArchitectureRole) return meta.equityArchitectureRole;

  const kind = normalizeText(candidate?.k || candidate?.type || candidate?.kind).toUpperCase();
  if (kind === 'STOCK') return 'single_stock';
  return null;
}

function getAuditedPreferencePriorityIsins(promptUniverse) {
  const detected = Array.isArray(promptUniverse?.filterAudit?.stages?.preferencePriority?.detected)
    ? promptUniverse.filterAudit.stages.preferencePriority.detected
    : [];
  return new Set(
    detected
      .filter((row) => row?.eligible === true)
      .map((row) => normalizeIsin(row?.isin))
      .filter(Boolean)
  );
}

function resolveExplicitPreferencePriorityIsins({
  promptUniverse,
  candidates,
  classificationCandidates,
  portfolioInput,
  requestedChanges,
}) {
  const candidateIsins = new Set((Array.isArray(candidates) ? candidates : []).map(getCandidateIsin).filter(Boolean));
  const protectedIsins = getAuditedPreferencePriorityIsins(promptUniverse);
  const requestedPreferenceTags = getExplicitPreferenceTags(requestedChanges);
  const preferenceSource = {
    preferenceTags: requestedPreferenceTags.length ? requestedPreferenceTags : getExplicitPreferenceTags(portfolioInput),
  };
  let resolutionCandidates = [];
  if (Array.isArray(classificationCandidates) && classificationCandidates.length) {
    resolutionCandidates = classificationCandidates;
  } else if (Array.isArray(candidates)) {
    resolutionCandidates = candidates;
  }

  if (preferenceSource.preferenceTags.length) {
    const priorityIndex = buildCandidatePreferencePriorityIndex(resolutionCandidates, preferenceSource);
    priorityIndex.matchesByIsin.forEach((_match, isin) => protectedIsins.add(normalizeIsin(isin)));
  }

  return new Set(Array.from(protectedIsins).filter((isin) => candidateIsins.has(isin)));
}

function isLikelyEquityCandidate(candidate) {
  const categoryId = getCandidateCategoryId(candidate);
  const kind = normalizeText(candidate?.k || candidate?.type || candidate?.kind).toUpperCase();
  const assetClass = normalizeText(candidate?.ac || candidate?.assetClass).toLowerCase();

  return (
    Boolean(getCandidateEquityRole(candidate)) ||
    categoryId.startsWith('EQ_') ||
    kind === 'STOCK' ||
    kind.startsWith('ETF_EQ') ||
    assetClass === 'equity' ||
    assetClass === 'equities'
  );
}

function makeRemovedCandidate(candidate, reason, classificationCandidate = candidate) {
  const categoryId = getCandidateCategoryId(classificationCandidate) || getCandidateCategoryId(candidate);
  const equityArchitectureRole = getCandidateEquityRole(classificationCandidate) || getCandidateEquityRole(candidate);

  return {
    isin: getCandidateIsin(candidate),
    name: normalizeText(candidate?.l || candidate?.label || candidate?.name || getCandidateIsin(candidate)),
    categoryId,
    equityArchitectureRole,
    reason,
  };
}

function buildClassificationCandidateByIsin({ candidates, classificationCandidates }) {
  const map = new Map();
  const rowsByIsin = new Map();
  const membershipIndex = buildMembershipMetadataIndex(classificationCandidates);

  classificationCandidates.forEach((candidate) => {
    const isin = getCandidateIsin(candidate);
    if (!isin) return;
    const rows = rowsByIsin.get(isin) || [];
    rows.push(candidate);
    rowsByIsin.set(isin, rows);
  });

  rowsByIsin.forEach((rows, isin) => {
    const classificationCandidate = { ...rows[0] };
    if (membershipIndex.ambiguousIsins.has(isin)) {
      delete classificationCandidate.cat;
      delete classificationCandidate.categoryId;
      delete classificationCandidate.category;
      delete classificationCandidate.rank;
      delete classificationCandidate.membershipRank;
    } else {
      const membership = membershipIndex.uniqueByIsin.get(isin);
      if (membership) {
        classificationCandidate.cat = membership.categoryId;
        classificationCandidate.rank = membership.rank;
      }
    }
    map.set(isin, classificationCandidate);
  });

  candidates.forEach((candidate) => {
    const isin = getCandidateIsin(candidate);
    if (isin && !map.has(isin)) map.set(isin, candidate);
  });

  return map;
}

function getClassificationCandidate(candidate, classificationCandidateByIsin) {
  const isin = getCandidateIsin(candidate);
  return (isin && classificationCandidateByIsin.get(isin)) || candidate;
}

function buildClassificationMetadataWarnings(candidates, classificationCandidateByIsin) {
  const unclassifiedEquityCandidates = [];

  candidates.forEach((candidate) => {
    const classificationCandidate = getClassificationCandidate(candidate, classificationCandidateByIsin);
    const likelyEquity = isLikelyEquityCandidate(candidate) || isLikelyEquityCandidate(classificationCandidate);
    if (!likelyEquity || getCandidateEquityRole(classificationCandidate)) return;

    const isin = getCandidateIsin(candidate);
    if (isin) unclassifiedEquityCandidates.push(isin);
  });

  if (!unclassifiedEquityCandidates.length) return [];

  const isins = Array.from(new Set(unclassifiedEquityCandidates)).sort();
  return [
    {
      code: 'CANDIDATE_CLASSIFICATION_METADATA_MISSING',
      message:
        'Some equity prompt candidates could not be mapped to construction metadata; portfolio-aware shaping may be incomplete.',
      count: isins.length,
      isins: isins.slice(0, 20),
    },
  ];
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

function setArchitectureMetadata(promptUniverse, architecture, architectureFeasible) {
  if (!promptUniverse || typeof promptUniverse !== 'object') return promptUniverse;
  const annotated = Array.isArray(promptUniverse)
    ? Object.assign([...promptUniverse], promptUniverse)
    : { ...promptUniverse };
  annotated.architecture = architecture;
  annotated.architectureRequirements = getArchitectureCategoryRequirements(architecture);
  annotated.architectureFeasible = architectureFeasible;
  return annotated;
}

function setExplicitPreferenceExclusions(promptUniverse, exclusions) {
  if (!promptUniverse || typeof promptUniverse !== 'object' || !Array.isArray(exclusions) || !exclusions.length) {
    return promptUniverse;
  }
  const annotated = Array.isArray(promptUniverse)
    ? Object.assign([...promptUniverse], promptUniverse)
    : { ...promptUniverse };
  annotated.explicitPreferenceExclusions = exclusions;
  return annotated;
}

function buildExplicitPreferenceExclusions({ candidates, excluded, explicitPreferencePriorityIsins }) {
  const candidateByIsin = new Map(
    (Array.isArray(candidates) ? candidates : []).map((candidate) => [getCandidateIsin(candidate), candidate])
  );

  return (Array.isArray(excluded) ? excluded : []).flatMap((item) => {
    const isin = normalizeIsin(item?.isin);
    if (!explicitPreferencePriorityIsins.has(isin)) return [];

    const candidate = candidateByIsin.get(isin);
    if (item?.reason === 'mw_exceeds_policy_cap') {
      return [
        {
          isin,
          label: normalizeText(candidate?.l || candidate?.label || candidate?.name || isin),
          reason: 'whole_share_minimum_exceeds_candidate_cap',
          minimumWeightPct: Number(item?.policy?.minimumWeightIntegerPct),
          capPct: Number(item?.policy?.effectiveCapPct),
        },
      ];
    }

    if (item?.reason === 'policy_cap_zero') {
      return [
        {
          isin,
          label: normalizeText(candidate?.l || candidate?.label || candidate?.name || isin),
          reason: 'construction_policy_excludes_candidate',
          minimumWeightPct: null,
          capPct: 0,
        },
      ];
    }

    return [];
  });
}

function applyConcentrationPolicy({
  promptUniverse,
  candidates,
  flow,
  portfolioInput,
  riskProfile,
  architecture,
  existingHoldings,
}) {
  const concentration = applyConcentrationPolicyToCandidates({
    candidates,
    flow,
    riskProfileResult: riskProfile,
    portfolioInput,
    architecture,
    existingHoldings,
  });
  const shaped = withPromptUniverseCandidates(promptUniverse, concentration.candidates);

  for (const key of ['aggregateBudgets', 'policiesByIsin', 'profileResolution', 'currentGroupWeights']) {
    const value = concentration[key];
    if (shaped && typeof shaped === 'object') shaped[key] = value;
  }

  return { promptUniverse: shaped, concentration };
}

function restorePromptCandidateShape(promptUniverse, sourceCandidates, concentrationResult) {
  const sourceByIsin = new Map(sourceCandidates.map((candidate) => [getCandidateIsin(candidate), candidate]));
  const candidates = concentrationResult.concentration.candidates.map((candidate) => {
    const source = sourceByIsin.get(getCandidateIsin(candidate)) || candidate;
    return {
      ...source,
      ...(candidate.mw !== undefined ? { mw: candidate.mw } : {}),
      cap: candidate.cap,
      ...(candidate.budgetGroup ? { budgetGroup: candidate.budgetGroup } : {}),
    };
  });
  const shaped = withPromptUniverseCandidates(promptUniverse, candidates);
  for (const key of ['aggregateBudgets', 'policiesByIsin', 'profileResolution', 'currentGroupWeights']) {
    if (concentrationResult.promptUniverse?.[key] !== undefined) {
      shaped[key] = concentrationResult.promptUniverse[key];
    }
  }
  return shaped;
}

function buildReview({
  applied,
  mode,
  flow,
  reason,
  beforeCount,
  afterCount,
  equityArchitecturePolicyReview = null,
  portfolioAware = false,
  existingHoldingsExposureSummary = null,
  warnings = [],
  removedCandidates = [],
}) {
  return {
    applied,
    mode,
    flow,
    reason,
    portfolioAware,
    equityArchitecturePolicyReview,
    beforeCount,
    afterCount,
    existingHoldingsExposureSummary,
    warnings,
    removedCandidates,
  };
}

function toArray(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (value instanceof Set) return Array.from(value);
  return [value];
}

function getRequestedExcludeIsins(requestedChanges) {
  const changes = requestedChanges && typeof requestedChanges === 'object' ? requestedChanges : {};
  const set = new Set();

  toArray(changes.excludeIsins).forEach((value) => {
    const isin = normalizeIsin(typeof value === 'object' && value !== null ? value.isin || value.i : value);
    if (isin) set.add(isin);
  });

  const constraints = Array.isArray(changes.isinConstraints) ? changes.isinConstraints : [];
  constraints.forEach((item) => {
    const action = normalizeText(item?.action).toLowerCase();
    if (action !== 'exclude' && action !== 'remove' && action !== 'avoid') return;

    const isin = normalizeIsin(item?.isin || item?.i);
    if (isin) set.add(isin);
  });

  return set;
}

function getProtectedPortfolioAwareIsins(existingHoldingsExposureSummary) {
  const set = new Set();
  const holdings = Array.isArray(existingHoldingsExposureSummary?.holdings) ? existingHoldingsExposureSummary.holdings : [];

  holdings.forEach((holding) => {
    const isin = normalizeIsin(holding?.isin);
    if (!isin) return;
    if (holding.source === 'baseline' || holding.requestedKeep || holding.requestedAdd) {
      set.add(isin);
    }
  });

  return set;
}

function getActiveEquityExposure(existingHoldingsExposureSummary) {
  const activeEquityHoldings = (
    Array.isArray(existingHoldingsExposureSummary?.holdings) ? existingHoldingsExposureSummary.holdings : []
  ).filter(
    (holding) => holding?.assetClass === 'equity' && holding?.requestedExclude !== true && holding?.requestedReplace !== true
  );
  const roles = new Set(activeEquityHoldings.map((holding) => holding?.equityArchitectureRole));
  return {
    hasGlobalCore: roles.has('global_core'),
    hasDevelopedCore: roles.has('developed_core'),
    hasDevelopedPlusEmergingCore: roles.has('developed_core') && roles.has('emerging_core'),
    hasWorldExUs: roles.has('developed_ex_us_component'),
  };
}

function getBaselineArchitecture(existingHoldingsExposureSummary, flow) {
  const exposure = getActiveEquityExposure(existingHoldingsExposureSummary);
  if (exposure.hasGlobalCore) return 'global_core';
  if (exposure.hasDevelopedPlusEmergingCore) return 'modular_core';
  if (flow === 'import_improved' && exposure.hasDevelopedCore) return 'none';
  return null;
}

function buildPolicyKeptIsins(policyResult) {
  return new Set(
    (Array.isArray(policyResult?.candidates) ? policyResult.candidates : []).map(getCandidateIsin).filter(Boolean)
  );
}

function getPortfolioAwareReasonScope(flow) {
  return flow === 'import_improved' ? 'import' : flow;
}

function getPortfolioAwareCandidateRemovalReason({
  flow,
  architecture,
  role,
  equityExposure,
  policyKeptIsins,
  candidateIsin,
}) {
  if (!role) return null;

  const scope = getPortfolioAwareReasonScope(flow);

  if (equityExposure?.hasGlobalCore && PORTFOLIO_AWARE_BASELINE_GLOBAL_CORE_REMOVE.has(role)) {
    return `removed_by_${scope}_baseline_global_core_overlap`;
  }

  if (equityExposure?.hasDevelopedPlusEmergingCore && PORTFOLIO_AWARE_BASELINE_MODULAR_REMOVE.has(role)) {
    return `removed_by_${scope}_baseline_modular_core_overlap`;
  }

  if (
    equityExposure?.hasDevelopedCore &&
    equityExposure?.hasWorldExUs &&
    PORTFOLIO_AWARE_BASELINE_DEVELOPED_EX_US_REMOVE.has(role)
  ) {
    return `removed_by_${scope}_baseline_developed_with_world_ex_us_overlap`;
  }

  if (!policyKeptIsins.has(candidateIsin)) {
    return `removed_by_${getPortfolioAwareReasonScope(flow)}_${architecture}`;
  }

  return null;
}

function getPortfolioAwareReviewReason({ flow, removedCandidates }) {
  if (flow === 'import_improved') {
    return removedCandidates.length ? 'IMPORT_IMPROVED_PORTFOLIO_AWARE_SHAPED' : 'NO_IMPORT_IMPROVED_SHAPING_NEEDED';
  }

  if (flow === 'rebalance_suggest') {
    return removedCandidates.length ? 'REBALANCE_SUGGEST_PORTFOLIO_AWARE_SHAPED' : 'NO_REBALANCE_SUGGEST_SHAPING_NEEDED';
  }

  if (flow === 'rebalance_adapt') {
    return removedCandidates.length ? 'REBALANCE_ADAPT_PORTFOLIO_AWARE_SHAPED' : 'NO_REBALANCE_ADAPT_SHAPING_NEEDED';
  }

  return removedCandidates.length ? 'PORTFOLIO_AWARE_SHAPED' : 'NO_PORTFOLIO_AWARE_SHAPING_NEEDED';
}

function shapePortfolioAwarePromptUniverse({
  flow,
  promptUniverse,
  classificationUniverse,
  candidates,
  portfolioInput,
  riskProfile,
  existingHoldings,
  requestedChanges,
  policyOptions,
  mode,
}) {
  const beforeCount = candidates.length;

  if (policyOptions?.portfolioAware !== true) {
    const concentrationResult = applyConcentrationPolicy({
      promptUniverse,
      candidates,
      flow,
      portfolioInput,
      riskProfile,
      architecture: 'none',
      existingHoldings,
    });
    concentrationResult.promptUniverse = setArchitectureMetadata(concentrationResult.promptUniverse, 'none', true);
    return {
      promptUniverse: concentrationResult.promptUniverse,
      review: {
        ...buildReview({
          applied: true,
          mode,
          flow,
          reason: 'PORTFOLIO_AWARE_DISABLED',
          beforeCount,
          afterCount: concentrationResult.concentration.candidates.length,
          removedCandidates: concentrationResult.concentration.excluded,
        }),
        concentrationPolicy: {
          aggregateBudgets: concentrationResult.concentration.aggregateBudgets,
          policiesByIsin: concentrationResult.concentration.policiesByIsin,
          profileResolution: concentrationResult.concentration.profileResolution,
          architecture: 'none',
          architectureRequirements: [],
          architectureFeasible: true,
        },
      },
    };
  }

  if (!Array.isArray(existingHoldings) || !existingHoldings.length) {
    const concentrationResult = applyConcentrationPolicy({
      promptUniverse,
      candidates,
      flow,
      portfolioInput,
      riskProfile,
      architecture: 'none',
      existingHoldings: [],
    });
    concentrationResult.promptUniverse = setArchitectureMetadata(concentrationResult.promptUniverse, 'none', true);
    return {
      promptUniverse: concentrationResult.promptUniverse,
      review: {
        ...buildReview({
          applied: true,
          mode,
          flow,
          reason: 'MISSING_EXISTING_HOLDINGS',
          portfolioAware: true,
          beforeCount,
          afterCount: concentrationResult.concentration.candidates.length,
          removedCandidates: concentrationResult.concentration.excluded,
        }),
        concentrationPolicy: {
          aggregateBudgets: concentrationResult.concentration.aggregateBudgets,
          policiesByIsin: concentrationResult.concentration.policiesByIsin,
          profileResolution: concentrationResult.concentration.profileResolution,
          architecture: 'none',
          architectureRequirements: [],
          architectureFeasible: true,
        },
      },
    };
  }

  const classificationCandidates = getClassificationUniverseCandidates(classificationUniverse, candidates);
  const explicitPreferencePriorityIsins = resolveExplicitPreferencePriorityIsins({
    promptUniverse,
    candidates,
    classificationCandidates,
    portfolioInput,
    requestedChanges,
  });
  const classificationCandidateByIsin = buildClassificationCandidateByIsin({
    candidates,
    classificationCandidates,
  });
  const classificationUniverseForSummary =
    classificationUniverse == null
      ? promptUniverse
      : withPromptUniverseCandidates(classificationUniverse, classificationCandidates);
  const existingHoldingsExposureSummary = buildExistingHoldingsExposureSummary({
    existingHoldings,
    promptUniverse: classificationUniverseForSummary,
    requestedChanges,
  });
  const preserveBaselineArchitecture = !isAllEquityRiskUsage(portfolioInput);
  const protectedIsins = new Set([
    ...(preserveBaselineArchitecture ? getProtectedPortfolioAwareIsins(existingHoldingsExposureSummary) : []),
    ...explicitPreferencePriorityIsins,
  ]);
  const baselineArchitecture = preserveBaselineArchitecture
    ? getBaselineArchitecture(existingHoldingsExposureSummary, flow)
    : null;
  const requestedExcludeIsins = getRequestedExcludeIsins(requestedChanges);
  const policyCandidates = candidates.map((candidate) =>
    getClassificationCandidate(candidate, classificationCandidateByIsin)
  );
  const baselineConcentration = baselineArchitecture
    ? applyConcentrationPolicy({
        promptUniverse,
        candidates: policyCandidates,
        flow,
        portfolioInput,
        riskProfile,
        architecture: baselineArchitecture,
        existingHoldings,
      }).concentration
    : null;
  const executableBaselineArchitecture =
    baselineArchitecture && architectureIsExecutable(baselineConcentration?.candidates, baselineArchitecture)
      ? baselineArchitecture
      : null;
  const policyResult = applyEquityArchitecturePolicy(
    policyCandidates,
    {
      portfolioInput,
      riskProfile,
      riskProfileResult: riskProfile,
      existingHoldings,
      requestedChanges,
      policyOptions: {
        ...(policyOptions || {}),
        explicitPreferencePriorityIsins: Array.from(explicitPreferencePriorityIsins),
        ...(executableBaselineArchitecture
          ? { forceArchitecture: executableBaselineArchitecture, forceArchitectureReason: 'baseline_existing_holdings' }
          : {}),
      },
    },
    { enabled: true }
  );
  const policyReview = policyResult?.review || null;
  const policyKeptIsins = buildPolicyKeptIsins(policyResult);
  // Removed positions must not suppress the core candidates needed by the replacement portfolio.
  const equityExposure = preserveBaselineArchitecture ? getActiveEquityExposure(existingHoldingsExposureSummary) : {};
  const keptCandidates = [];
  const removedCandidates = [];

  candidates.forEach((candidate) => {
    const candidateIsin = getCandidateIsin(candidate);
    const classificationCandidate = getClassificationCandidate(candidate, classificationCandidateByIsin);
    if (requestedExcludeIsins.has(candidateIsin)) {
      removedCandidates.push(
        makeRemovedCandidate(candidate, `removed_by_${flow}_requested_exclude`, classificationCandidate)
      );
      return;
    }

    if (protectedIsins.has(candidateIsin)) {
      keptCandidates.push(candidate);
      return;
    }

    const role = getCandidateEquityRole(classificationCandidate);
    const reason = getPortfolioAwareCandidateRemovalReason({
      flow,
      architecture: policyReview?.selectedArchitecture || 'none',
      role,
      equityExposure,
      policyKeptIsins,
      candidateIsin,
    });

    if (reason) {
      removedCandidates.push(makeRemovedCandidate(candidate, reason, classificationCandidate));
      return;
    }

    keptCandidates.push(candidate);
  });

  const exposureWarnings = Array.isArray(existingHoldingsExposureSummary.warnings)
    ? existingHoldingsExposureSummary.warnings
    : [];
  const classificationWarnings = buildClassificationMetadataWarnings(candidates, classificationCandidateByIsin);

  const concentrationResult = applyConcentrationPolicy({
    promptUniverse,
    candidates: keptCandidates.map((candidate) => {
      const classificationCandidate = getClassificationCandidate(candidate, classificationCandidateByIsin);
      return { ...classificationCandidate, ...candidate };
    }),
    flow,
    portfolioInput,
    riskProfile,
    architecture: policyReview?.selectedArchitecture || 'none',
    existingHoldings,
  });
  let concentrationPromptUniverse = restorePromptCandidateShape(promptUniverse, keptCandidates, concentrationResult);
  const architecture = policyReview?.selectedArchitecture || 'none';
  const architectureFeasible = architectureIsExecutable(concentrationResult.concentration.candidates, architecture);
  concentrationPromptUniverse = setArchitectureMetadata(concentrationPromptUniverse, architecture, architectureFeasible);

  return {
    promptUniverse: concentrationPromptUniverse,
    review: {
      ...buildReview({
        applied: true,
        mode,
        flow,
        reason: getPortfolioAwareReviewReason({ flow, removedCandidates }),
        portfolioAware: true,
        equityArchitecturePolicyReview: policyReview,
        beforeCount,
        afterCount: keptCandidates.length,
        existingHoldingsExposureSummary,
        warnings: [...exposureWarnings, ...classificationWarnings],
        removedCandidates: [
          ...removedCandidates,
          ...concentrationResult.concentration.excluded.map((item) => ({
            isin: item.isin,
            reason: item.reason,
            policy: item.policy,
          })),
        ],
      }),
      concentrationPolicy: {
        aggregateBudgets: concentrationResult.concentration.aggregateBudgets,
        policiesByIsin: concentrationResult.concentration.policiesByIsin,
        profileResolution: concentrationResult.concentration.profileResolution,
        currentGroupWeights: concentrationResult.concentration.currentGroupWeights,
        architecture,
        architectureRequirements: getArchitectureCategoryRequirements(architecture),
        architectureFeasible,
      },
    },
  };
}

function shapePromptUniverseForPortfolioConstruction({
  flow,
  promptUniverse,
  classificationUniverse,
  portfolioInput,
  riskProfile,
  existingHoldings,
  requestedChanges,
  policyOptions,
  mode = 'enabled',
} = {}) {
  const normalizedMode = normalizePolicyMode(mode);
  const normalizedFlow = typeof flow === 'string' ? flow.trim() : '';
  const candidates = getPromptUniverseCandidates(promptUniverse);
  const beforeCount = candidates.length;

  if (normalizedFlow !== 'create' && !PORTFOLIO_AWARE_FLOWS.has(normalizedFlow)) {
    return {
      promptUniverse,
      review: buildReview({
        applied: false,
        mode: normalizedMode,
        flow: normalizedFlow || null,
        reason: 'FLOW_NOT_ENABLED',
        beforeCount,
        afterCount: beforeCount,
      }),
    };
  }

  if (normalizedMode !== 'enabled') {
    const concentrationResult = applyConcentrationPolicy({
      promptUniverse,
      candidates,
      flow: normalizedFlow,
      portfolioInput,
      riskProfile,
      architecture: 'none',
      existingHoldings,
    });
    concentrationResult.promptUniverse = setArchitectureMetadata(concentrationResult.promptUniverse, 'none', true);
    return {
      promptUniverse: concentrationResult.promptUniverse,
      review: {
        ...buildReview({
          applied: true,
          mode: normalizedMode,
          flow: normalizedFlow,
          reason: 'MODE_DISABLED',
          beforeCount,
          afterCount: concentrationResult.concentration.candidates.length,
          removedCandidates: concentrationResult.concentration.excluded,
        }),
        concentrationPolicy: {
          aggregateBudgets: concentrationResult.concentration.aggregateBudgets,
          policiesByIsin: concentrationResult.concentration.policiesByIsin,
          profileResolution: concentrationResult.concentration.profileResolution,
          architecture: 'none',
          architectureRequirements: [],
          architectureFeasible: true,
        },
      },
    };
  }

  if (PORTFOLIO_AWARE_FLOWS.has(normalizedFlow)) {
    return shapePortfolioAwarePromptUniverse({
      flow: normalizedFlow,
      promptUniverse,
      classificationUniverse,
      candidates,
      portfolioInput,
      riskProfile,
      existingHoldings,
      requestedChanges,
      policyOptions,
      mode: normalizedMode,
    });
  }

  const explicitPreferencePriorityIsins = resolveExplicitPreferencePriorityIsins({
    promptUniverse,
    candidates,
    portfolioInput,
    requestedChanges,
  });

  let policyResult = applyEquityArchitecturePolicy(
    candidates,
    {
      portfolioInput,
      riskProfile,
      riskProfileResult: riskProfile,
      existingHoldings,
      requestedChanges,
      policyOptions: {
        ...(policyOptions || {}),
        explicitPreferencePriorityIsins: Array.from(explicitPreferencePriorityIsins),
      },
    },
    { enabled: true }
  );
  const shapedCandidates = Array.isArray(policyResult?.candidates) ? policyResult.candidates : candidates;
  let concentrationResult = applyConcentrationPolicy({
    promptUniverse,
    candidates: shapedCandidates,
    flow: 'create',
    portfolioInput,
    riskProfile,
    architecture: policyResult?.review?.selectedArchitecture || 'none',
    existingHoldings,
  });
  let architecture = policyResult?.review?.selectedArchitecture || 'none';
  let architectureReselected = false;

  if (
    architecture === 'global_core' &&
    !architectureIsExecutable(concentrationResult.concentration.candidates, architecture)
  ) {
    const modularPolicyResult = applyEquityArchitecturePolicy(
      candidates,
      {
        portfolioInput,
        riskProfile,
        riskProfileResult: riskProfile,
        existingHoldings,
        requestedChanges,
        policyOptions: {
          ...(policyOptions || {}),
          explicitPreferencePriorityIsins: Array.from(explicitPreferencePriorityIsins),
          forceArchitecture: 'modular_core',
          forceArchitectureReason: 'executable_capacity',
        },
      },
      { enabled: true }
    );
    const modularCandidates = Array.isArray(modularPolicyResult?.candidates) ? modularPolicyResult.candidates : [];
    const modularConcentration = applyConcentrationPolicy({
      promptUniverse,
      candidates: modularCandidates,
      flow: 'create',
      portfolioInput,
      riskProfile,
      architecture: 'modular_core',
      existingHoldings,
    });
    if (architectureIsExecutable(modularConcentration.concentration.candidates, 'modular_core')) {
      policyResult = modularPolicyResult;
      concentrationResult = modularConcentration;
      architecture = 'modular_core';
      architectureReselected = true;
    }
  }
  const architectureFeasible = architectureIsExecutable(concentrationResult.concentration.candidates, architecture);
  concentrationResult.promptUniverse = setArchitectureMetadata(
    concentrationResult.promptUniverse,
    architecture,
    architectureFeasible
  );
  concentrationResult.promptUniverse = setExplicitPreferenceExclusions(
    concentrationResult.promptUniverse,
    buildExplicitPreferenceExclusions({
      candidates,
      excluded: concentrationResult.concentration.excluded,
      explicitPreferencePriorityIsins,
    })
  );

  return {
    promptUniverse: concentrationResult.promptUniverse,
    review: {
      ...buildReview({
        applied: true,
        mode: normalizedMode,
        flow: 'create',
        reason: policyResult?.review?.reason || null,
        equityArchitecturePolicyReview: policyResult?.review || null,
        beforeCount,
        afterCount: concentrationResult.concentration.candidates.length,
        removedCandidates: concentrationResult.concentration.excluded.map((item) => ({
          isin: item.isin,
          reason: item.reason,
          policy: item.policy,
        })),
      }),
      concentrationPolicy: {
        aggregateBudgets: concentrationResult.concentration.aggregateBudgets,
        policiesByIsin: concentrationResult.concentration.policiesByIsin,
        profileResolution: concentrationResult.concentration.profileResolution,
        currentGroupWeights: concentrationResult.concentration.currentGroupWeights,
        architecture,
        architectureRequirements: getArchitectureCategoryRequirements(architecture),
        architectureFeasible,
        architectureReselected,
      },
    },
  };
}

module.exports = {
  normalizePolicyMode,
  resolvePolicyMode,
  shapePromptUniverseForPortfolioConstruction,
};
