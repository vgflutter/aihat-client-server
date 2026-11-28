const { getCategoryConstructionMeta } = require('./categoryConstructionMeta.service');
const { EQUITY_ARCHITECTURE_BUDGETS } = require('../config/portfolioConcentrationPolicy');

const GLOBAL_CORE_EMERGING_TILT_MAX_PCT = EQUITY_ARCHITECTURE_BUDGETS.global_core.globalCoreEmergingTilt;

const REGIONAL_COVERAGE_GROUPS = new Set(['usa', 'europe', 'japan', 'pacific_ex_japan', 'home_bias', 'developed_ex_us']);
const REGIONAL_ARCHITECTURE_ROLES = new Set(['regional_tilt', 'home_bias_tilt', 'developed_ex_us_component']);
const SATELLITE_EQUITY_ROLES = new Set(['single_stock', 'sector_tilt', 'thematic_tilt']);
const CORE_EQUITY_ROLES = new Set(['global_core', 'developed_core', 'emerging_core']);
const EFFECTIVE_CORE_CONSTRUCTION_CLASSES = new Set([
  'all_world_equity_core',
  'developed_equity_core',
  'emerging_markets_core',
]);
const EFFECTIVE_SATELLITE_CONSTRUCTION_CLASSES = new Set(['single_stock', 'equity_thematic', 'crypto_satellite']);

function normalizeIsin(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function normalizeString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function isEquityCandidate(candidate, meta) {
  const assetClass = normalizeString(candidate?.ac || candidate?.assetClass || meta?.assetClass).toLowerCase();
  const kind = normalizeString(candidate?.k || candidate?.kind || candidate?.type).toUpperCase();
  return (
    meta?.assetClass === 'equity' ||
    assetClass === 'equity' ||
    assetClass === 'equities' ||
    kind === 'STOCK' ||
    kind.startsWith('ETF_EQ')
  );
}

function buildCandidateByIsin(candidateUniverse) {
  const map = new Map();
  (Array.isArray(candidateUniverse) ? candidateUniverse : []).forEach((candidate) => {
    const isin = normalizeIsin(candidate?.i || candidate?.isin);
    if (isin) map.set(isin, candidate);
  });
  return map;
}

function sumWeight(holdings) {
  return holdings.reduce((sum, holding) => sum + (Number(holding.weight) || 0), 0);
}

function roundPct(value) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? Number(numberValue.toFixed(2)) : 0;
}

function getHoldingWeight(holding) {
  const value = Number(holding?.weight ?? holding?.weightPct);
  return Number.isFinite(value) ? value : 0;
}

function holdingsByArchitectureRole(equityHoldings, role) {
  return equityHoldings.filter((holding) => holding.equityArchitectureRole === role);
}

function holdingsByArchitectureRoles(equityHoldings, roles) {
  return equityHoldings.filter((holding) => roles.has(holding.equityArchitectureRole));
}

function createWarning(code, severity, message, holdings) {
  return {
    code,
    severity,
    message,
    holdings: holdings.map((holding) => ({
      isin: holding.isin,
      name: holding.name,
      weight: holding.weight,
      categoryId: holding.categoryId,
      equityArchitectureRole: holding.equityArchitectureRole,
      coverageGroup: holding.coverageGroup,
    })),
  };
}

function createTiltWarning(code, severity, message) {
  return {
    code,
    severity,
    message,
  };
}

function detectEquityArchitecture(equityHoldings, overlapWarnings) {
  if (!equityHoldings.length) return 'none';

  const codes = new Set(overlapWarnings.map((warning) => warning.code));
  const hasGlobalCore = equityHoldings.some((holding) => holding.equityArchitectureRole === 'global_core');
  const hasDevelopedCore = equityHoldings.some((holding) => holding.equityArchitectureRole === 'developed_core');
  const hasEmergingCore = equityHoldings.some((holding) => holding.equityArchitectureRole === 'emerging_core');
  const hasDevelopedExUs = equityHoldings.some((holding) => holding.equityArchitectureRole === 'developed_ex_us_component');

  if (
    codes.has('EQUITY_ARCHITECTURE_MIXED') ||
    (hasGlobalCore && hasDevelopedCore) ||
    (hasDevelopedCore && hasDevelopedExUs)
  ) {
    return 'mixed_overlap';
  }

  if (hasGlobalCore) return 'global_core';
  if (hasDevelopedCore && hasEmergingCore) return 'modular_core';
  const regionalCoverageCount = new Set(
    equityHoldings
      .map((holding) => holding.coverageGroup)
      .filter((coverageGroup) => REGIONAL_COVERAGE_GROUPS.has(coverageGroup))
  ).size;
  if (!hasGlobalCore && !hasDevelopedCore && regionalCoverageCount > 1) return 'regional_modular';

  return 'unclassified';
}

function getManualEquityTargetPct(context) {
  const value = Number(context?.portfolioInput?.allocation?.equities);
  return Number.isFinite(value) ? value : null;
}

function buildEquityTiltBudgetReview(equityHoldings, context = {}) {
  const selectedArchitecture = context?.selectedArchitecture || 'none';
  const manualEquityTargetPct = getManualEquityTargetPct(context);
  const equityTotalPct = roundPct(sumWeight(equityHoldings));
  const equityCorePct = roundPct(
    sumWeight(equityHoldings.filter((holding) => CORE_EQUITY_ROLES.has(holding.equityArchitectureRole)))
  );
  const globalCorePct = roundPct(
    sumWeight(equityHoldings.filter((holding) => holding.equityArchitectureRole === 'global_core'))
  );
  const homeBiasPct = roundPct(
    sumWeight(equityHoldings.filter((holding) => holding.equityArchitectureRole === 'home_bias_tilt'))
  );
  const regionalTiltPct = roundPct(
    sumWeight(equityHoldings.filter((holding) => holding.equityArchitectureRole === 'regional_tilt'))
  );
  const factorTiltPct = roundPct(
    sumWeight(equityHoldings.filter((holding) => holding.equityArchitectureRole === 'factor_tilt'))
  );
  const reitPct = roundPct(sumWeight(equityHoldings.filter((holding) => holding.equityArchitectureRole === 'reit_tilt')));
  const equitySatellitePct = roundPct(sumWeight(holdingsByArchitectureRoles(equityHoldings, SATELLITE_EQUITY_ROLES)));
  const equityTiltPct = roundPct(Math.max(0, equityTotalPct - equityCorePct));
  const coreShareOfEquityPct = equityTotalPct > 0 ? roundPct((equityCorePct / equityTotalPct) * 100) : 0;
  const tiltShareOfEquityPct = equityTotalPct > 0 ? roundPct((equityTiltPct / equityTotalPct) * 100) : 0;
  const warnings = [];
  const notes = [];

  if (equityTotalPct <= 0) {
    notes.push('No equity holdings selected.');
  }

  if (selectedArchitecture === 'global_core' && equityTotalPct > 0 && globalCorePct / equityTotalPct < 0.5) {
    warnings.push(
      createTiltWarning(
        'GLOBAL_CORE_LOW_CORE_SHARE',
        'warning',
        'Global equity core is less than 50% of total equity exposure.'
      )
    );
  }

  if (selectedArchitecture === 'global_core' && homeBiasPct > 10) {
    warnings.push(
      createTiltWarning(
        'GLOBAL_CORE_HOME_BIAS_ABOVE_10',
        'warning',
        'Home-bias equity exposure is above 10% in a global-core architecture.'
      )
    );
  }

  if (selectedArchitecture === 'global_core' && equityTiltPct > equityCorePct) {
    warnings.push(
      createTiltWarning(
        'GLOBAL_CORE_TOTAL_TILTS_HIGH',
        'warning',
        'Total equity tilts and satellites exceed core equity exposure.'
      )
    );
  }

  if (
    selectedArchitecture === 'modular_core' &&
    equityHoldings.some((holding) => holding.equityArchitectureRole === 'regional_tilt' && Number(holding.weight) > 10)
  ) {
    warnings.push(
      createTiltWarning(
        'MODULAR_CORE_REGIONAL_TILT_ABOVE_10',
        'warning',
        'A regional equity tilt is above 10% in a modular-core architecture.'
      )
    );
  }

  if (selectedArchitecture === 'modular_core' && reitPct > 10) {
    warnings.push(
      createTiltWarning(
        'MODULAR_CORE_REIT_TILT_ABOVE_10',
        'warning',
        'REIT equity exposure is above 10% in a modular-core architecture.'
      )
    );
  }

  return {
    semantics: 'static_taxonomy',
    equityTotalPct,
    equityCorePct,
    equityTiltPct,
    equitySatellitePct,
    homeBiasPct,
    regionalTiltPct,
    factorTiltPct,
    reitPct,
    coreShareOfEquityPct,
    tiltShareOfEquityPct,
    constraints: {
      manualEquityTargetPct,
      selectedArchitecture,
    },
    warnings,
    notes,
  };
}

function buildEquityConstructionMetrics(equityHoldings) {
  const equityTotalPct = roundPct(sumWeight(equityHoldings));
  const globalCoreHoldings = holdingsByArchitectureRole(equityHoldings, 'global_core');
  const emergingCoreHoldings = holdingsByArchitectureRole(equityHoldings, 'emerging_core');
  const regionalHoldings = holdingsByArchitectureRoles(equityHoldings, REGIONAL_ARCHITECTURE_ROLES);
  const equityCorePct = roundPct(
    sumWeight(equityHoldings.filter((holding) => CORE_EQUITY_ROLES.has(holding.equityArchitectureRole)))
  );
  const globalCorePct = roundPct(sumWeight(globalCoreHoldings));
  const emergingCorePct = roundPct(sumWeight(emergingCoreHoldings));
  const regionalPct = roundPct(sumWeight(regionalHoldings));
  const equityTiltPct = roundPct(Math.max(0, equityTotalPct - equityCorePct));
  const globalCoreShareOfEquityPct = equityTotalPct > 0 ? roundPct((globalCorePct / equityTotalPct) * 100) : 0;

  return {
    semantics: 'static_category',
    equityTotalPct,
    equityCorePct,
    equityTiltPct,
    globalCorePct,
    emergingCorePct,
    regionalPct,
    globalCoreShareOfEquityPct,
    allWorldCoreCount: globalCoreHoldings.filter((holding) => holding.categoryId === 'EQ_ALL_WORLD_CORE').length,
    duplicateAllWorldAlternativeCount: Math.max(
      0,
      globalCoreHoldings.filter((holding) => holding.categoryId === 'EQ_ALL_WORLD_CORE').length - 1
    ),
    regionalCoverageGroupCount: new Set(
      regionalHoldings.map((holding) => holding.coverageGroup).filter((coverageGroup) => coverageGroup !== 'unknown')
    ).size,
    constructionSignals: {
      globalCoreDeficitBelow50Pct: globalCorePct > 0 ? roundPct(Math.max(0, 50 - globalCoreShareOfEquityPct)) : 0,
      regionalOverlapExcessPct: globalCorePct > 0 ? roundPct(Math.max(0, regionalPct - 10)) : 0,
      emergingOverlapExcessPct:
        globalCorePct > 0 ? roundPct(Math.max(0, emergingCorePct - GLOBAL_CORE_EMERGING_TILT_MAX_PCT)) : 0,
      tiltOverCoreExcessPct: roundPct(Math.max(0, equityTiltPct - equityCorePct)),
    },
  };
}

function buildEffectiveConstructionMetrics(equityHoldings) {
  const equityTotalPct = roundPct(sumWeight(equityHoldings));
  const policyClassifiedHoldings = equityHoldings.filter((holding) => holding.effectiveConstructionClass);
  const effectiveCoreHoldings = equityHoldings.filter((holding) =>
    holding.effectiveConstructionClass
      ? EFFECTIVE_CORE_CONSTRUCTION_CLASSES.has(holding.effectiveConstructionClass)
      : CORE_EQUITY_ROLES.has(holding.equityArchitectureRole)
  );
  const effectiveSatelliteHoldings = equityHoldings.filter((holding) =>
    holding.effectiveConstructionClass
      ? EFFECTIVE_SATELLITE_CONSTRUCTION_CLASSES.has(holding.effectiveConstructionClass)
      : SATELLITE_EQUITY_ROLES.has(holding.equityArchitectureRole)
  );
  const equityCorePct = roundPct(sumWeight(effectiveCoreHoldings));
  const equitySatellitePct = roundPct(sumWeight(effectiveSatelliteHoldings));
  const equityTiltPct = roundPct(Math.max(0, equityTotalPct - equityCorePct - equitySatellitePct));

  return {
    semantics: 'effective_construction',
    equityTotalPct,
    equityCorePct,
    equityTiltPct,
    equitySatellitePct,
    coreShareOfEquityPct: equityTotalPct > 0 ? roundPct((equityCorePct / equityTotalPct) * 100) : 0,
    tiltShareOfEquityPct: equityTotalPct > 0 ? roundPct((equityTiltPct / equityTotalPct) * 100) : 0,
    satelliteShareOfEquityPct: equityTotalPct > 0 ? roundPct((equitySatellitePct / equityTotalPct) * 100) : 0,
    policyClassifiedHoldingsCount: policyClassifiedHoldings.length,
    policyClassificationCoveragePct:
      equityHoldings.length > 0 ? roundPct((policyClassifiedHoldings.length / equityHoldings.length) * 100) : 100,
    constructionSignals: {
      tiltAndSatelliteOverCoreExcessPct: roundPct(Math.max(0, equityTiltPct + equitySatellitePct - equityCorePct)),
    },
  };
}

function getEffectivePolicy(policiesByIsin, isin) {
  if (!policiesByIsin || typeof policiesByIsin !== 'object') return null;
  return policiesByIsin[isin] || policiesByIsin[normalizeIsin(isin)] || null;
}

function getWarningCodes(review) {
  return [
    ...(Array.isArray(review?.overlapWarnings) ? review.overlapWarnings : []),
    ...(Array.isArray(review?.equityTiltBudgetReview?.warnings) ? review.equityTiltBudgetReview.warnings : []),
  ]
    .filter((warning) => warning?.severity === 'warning')
    .map((warning) => warning.code)
    .filter(Boolean);
}

function compareEquityConstructionQuality(baselineReview, finalReview) {
  if (!baselineReview || !finalReview) return null;

  const baselineCoverage = Number(baselineReview?.classificationCoverage?.architectureCoveragePct || 0);
  const finalCoverage = Number(finalReview?.classificationCoverage?.architectureCoveragePct || 0);
  const comparable = baselineCoverage >= 90 && finalCoverage >= 90;
  const baselineCodes = new Set(getWarningCodes(baselineReview));
  const finalCodes = new Set(getWarningCodes(finalReview));
  const baselineSignals = baselineReview?.staticCategoryMetrics?.constructionSignals || {};
  const finalSignals = finalReview?.staticCategoryMetrics?.constructionSignals || {};
  const signalDefinitions = [
    ['duplicateAllWorldAlternativeCount', 'duplicate_all_world_alternatives'],
    ['globalCoreDeficitBelow50Pct', 'global_core_deficit_below_50'],
    ['regionalOverlapExcessPct', 'regional_overlap_excess'],
    ['emergingOverlapExcessPct', 'emerging_overlap_excess'],
    ['tiltOverCoreExcessPct', 'tilt_over_core_excess'],
  ];
  const baselineMetricValues = {
    duplicateAllWorldAlternativeCount: Number(baselineReview?.staticCategoryMetrics?.duplicateAllWorldAlternativeCount || 0),
    ...baselineSignals,
  };
  const finalMetricValues = {
    duplicateAllWorldAlternativeCount: Number(finalReview?.staticCategoryMetrics?.duplicateAllWorldAlternativeCount || 0),
    ...finalSignals,
  };
  const favorableSignals = [];
  const adverseSignals = [];
  const unchangedSignals = [];
  const metricDeltas = {};

  signalDefinitions.forEach(([metric, code]) => {
    const before = Number(baselineMetricValues[metric] || 0);
    const after = Number(finalMetricValues[metric] || 0);
    const delta = roundPct(after - before);
    const materialityThreshold = 1;
    metricDeltas[metric] = { before, after, delta };
    if (delta <= -materialityThreshold) favorableSignals.push(code);
    else if (delta >= materialityThreshold) adverseSignals.push(code);
    else unchangedSignals.push(code);
  });

  let constructionSignalVerdict = 'unchanged';
  if (!comparable) constructionSignalVerdict = 'inconclusive';
  else if (favorableSignals.length && adverseSignals.length) constructionSignalVerdict = 'trade_off';
  else if (favorableSignals.length) constructionSignalVerdict = 'improved';
  else if (adverseSignals.length) constructionSignalVerdict = 'worsened';

  return {
    constructionSignalVerdict,
    comparable,
    classificationCoverage: {
      baselineArchitectureCoveragePct: baselineCoverage,
      finalArchitectureCoveragePct: finalCoverage,
    },
    warningCountChange: {
      baseline: baselineCodes.size,
      final: finalCodes.size,
      delta: finalCodes.size - baselineCodes.size,
      addedCodes: Array.from(finalCodes).filter((code) => !baselineCodes.has(code)),
      resolvedCodes: Array.from(baselineCodes).filter((code) => !finalCodes.has(code)),
      persistentCodes: Array.from(finalCodes).filter((code) => baselineCodes.has(code)),
    },
    metricDeltas,
    favorableSignals,
    adverseSignals,
    unchangedSignals,
    materiality: {
      percentagePointThreshold: 1,
      alternativeCountThreshold: 1,
    },
    scope: 'equity_construction_only',
  };
}

function reviewEquityConstructionQuality(proposal, candidateUniverse, context = {}) {
  const candidateByIsin = buildCandidateByIsin(candidateUniverse);
  const proposalHoldings = Array.isArray(proposal?.holdings) ? proposal.holdings : [];
  const equityHoldings = proposalHoldings
    .map((holding) => {
      const isin = normalizeIsin(holding?.isin);
      const candidate = candidateByIsin.get(isin);
      const categoryId = normalizeString(holding?.categoryId || holding?.cat || candidate?.cat || candidate?.categoryId);
      const meta = getCategoryConstructionMeta(categoryId);
      const classificationSource = candidate ? { ...holding, ...candidate } : holding;
      if (!isEquityCandidate(classificationSource, meta)) return null;
      const effectivePolicy = getEffectivePolicy(context?.policiesByIsin, isin);

      return {
        isin,
        name: normalizeString(holding?.name || candidate?.l || candidate?.label || isin),
        weight: getHoldingWeight(holding),
        categoryId,
        constructionRole: meta?.constructionRole || normalizeString(candidate?.role || candidate?.categoryRole) || null,
        equityArchitectureRole:
          meta?.equityArchitectureRole || normalizeString(candidate?.equityArchitectureRole) || 'unknown',
        coverageGroup: meta?.coverageGroup || normalizeString(candidate?.coverageGroup) || 'unknown',
        effectiveConstructionClass: normalizeString(effectivePolicy?.constructionClass) || null,
        effectiveBudgetGroup: normalizeString(effectivePolicy?.budgetGroup) || null,
      };
    })
    .filter(Boolean);

  const overlapWarnings = [];
  const globalCoreHoldings = holdingsByArchitectureRole(equityHoldings, 'global_core');
  const developedCoreHoldings = holdingsByArchitectureRole(equityHoldings, 'developed_core');
  const emergingCoreHoldings = holdingsByArchitectureRole(equityHoldings, 'emerging_core');
  const developedExUsHoldings = holdingsByArchitectureRole(equityHoldings, 'developed_ex_us_component');
  const regionalHoldings = holdingsByArchitectureRoles(equityHoldings, REGIONAL_ARCHITECTURE_ROLES);
  const satelliteHoldings = holdingsByArchitectureRoles(equityHoldings, SATELLITE_EQUITY_ROLES);

  if (globalCoreHoldings.length && developedCoreHoldings.length) {
    overlapWarnings.push(
      createWarning(
        'GLOBAL_CORE_WITH_DEVELOPED_CORE',
        'warning',
        'Global equity core is combined with developed-world core exposure.',
        [...globalCoreHoldings, ...developedCoreHoldings]
      )
    );
  }

  if (
    globalCoreHoldings.length &&
    emergingCoreHoldings.length &&
    sumWeight(emergingCoreHoldings) > GLOBAL_CORE_EMERGING_TILT_MAX_PCT
  ) {
    overlapWarnings.push(
      createWarning(
        'GLOBAL_CORE_WITH_EM_TILT_TOO_LARGE',
        'warning',
        `Global equity core is combined with emerging-markets exposure above ${GLOBAL_CORE_EMERGING_TILT_MAX_PCT}%.`,
        [...globalCoreHoldings, ...emergingCoreHoldings]
      )
    );
  }

  if (globalCoreHoldings.length && sumWeight(regionalHoldings) > 10) {
    overlapWarnings.push(
      createWarning(
        'GLOBAL_CORE_WITH_REGIONAL_TILTS_TOO_LARGE',
        'warning',
        'Global equity core is combined with regional/home-bias tilts above 10%.',
        [...globalCoreHoldings, ...regionalHoldings]
      )
    );
  }

  if (developedCoreHoldings.length && developedExUsHoldings.length) {
    overlapWarnings.push(
      createWarning(
        'DEVELOPED_WITH_WORLD_EX_US_OVERLAP',
        'warning',
        'Developed-world core is combined with developed ex-US exposure.',
        [...developedCoreHoldings, ...developedExUsHoldings]
      )
    );
  }

  const regionalCoverageGroups = new Set(
    equityHoldings
      .map((holding) => holding.coverageGroup)
      .filter((coverageGroup) => REGIONAL_COVERAGE_GROUPS.has(coverageGroup))
  );
  if (regionalCoverageGroups.size > 2) {
    overlapWarnings.push(
      createWarning(
        'TOO_MANY_REGIONAL_EQUITY_BLOCKS',
        'warning',
        'Portfolio uses more than two regional equity blocks.',
        equityHoldings.filter((holding) => REGIONAL_COVERAGE_GROUPS.has(holding.coverageGroup))
      )
    );
  }

  if (globalCoreHoldings.length) {
    const mixedRoleCount = new Set(
      equityHoldings
        .map((holding) => holding.equityArchitectureRole)
        .filter((role) =>
          ['developed_core', 'emerging_core', 'developed_ex_us_component', 'regional_tilt', 'home_bias_tilt'].includes(role)
        )
    ).size;
    if (mixedRoleCount >= 2) {
      overlapWarnings.push(
        createWarning(
          'EQUITY_ARCHITECTURE_MIXED',
          'warning',
          'Global equity core is combined with multiple modular/regional equity blocks.',
          equityHoldings
        )
      );
    }
  }

  if (satelliteHoldings.length) {
    overlapWarnings.push(
      createWarning(
        'SINGLE_STOCK_OR_SATELLITE_EQUITY_PRESENT',
        'info',
        'Single-stock, sector or thematic equity satellite exposure is present.',
        satelliteHoldings
      )
    );
  }

  const equityArchitectureDetected = detectEquityArchitecture(equityHoldings, overlapWarnings);
  const selectedArchitecture = context?.selectedArchitecture || equityArchitectureDetected;
  const equityWeightPct = roundPct(sumWeight(equityHoldings));
  const classifiedEquityWeightPct = roundPct(
    sumWeight(equityHoldings.filter((holding) => holding.equityArchitectureRole !== 'unknown'))
  );

  const staticCategoryMetrics = buildEquityConstructionMetrics(equityHoldings);

  return {
    equityArchitectureDetected,
    equityHoldings,
    overlapWarnings,
    classificationCoverage: {
      proposalHoldingsCount: proposalHoldings.length,
      equityHoldingsCount: equityHoldings.length,
      classifiedEquityHoldingsCount: equityHoldings.filter((holding) => holding.equityArchitectureRole !== 'unknown').length,
      equityWeightPct,
      classifiedEquityWeightPct,
      architectureCoveragePct: equityWeightPct > 0 ? roundPct((classifiedEquityWeightPct / equityWeightPct) * 100) : 100,
    },
    staticCategoryMetrics,
    effectiveConstructionMetrics: buildEffectiveConstructionMetrics(equityHoldings),
    equityTiltBudgetReview: buildEquityTiltBudgetReview(equityHoldings, {
      ...context,
      selectedArchitecture,
    }),
    notes: [],
  };
}

function buildConstructionQualityRetryIssues({
  baselineReview,
  proposal,
  candidateUniverse,
  selectedArchitecture = null,
  policiesByIsin = null,
} = {}) {
  if (!baselineReview || !proposal) return [];
  const finalReview = reviewEquityConstructionQuality(proposal, candidateUniverse, {
    selectedArchitecture,
    policiesByIsin,
  });
  const transition = compareEquityConstructionQuality(baselineReview, finalReview);
  const adverseSignals = Array.isArray(transition?.adverseSignals) ? transition.adverseSignals : [];
  if (transition?.comparable !== true || !adverseSignals.length) return [];

  return [
    {
      code: 'PORTFOLIO_CONSTRUCTION_QUALITY_WORSENED',
      source: 'construction_quality',
      severity: 'hard',
      retryable: true,
      retryKind: 'construction_quality',
      constructionSignalVerdict: transition.constructionSignalVerdict,
      adverseSignals,
      metricDeltas: transition.metricDeltas,
    },
  ];
}

function buildConstructionQualityRetryPrompt(prompt, issues, context = {}) {
  const constructionIssues = (Array.isArray(issues) ? issues : []).filter(
    (issue) => issue?.code === 'PORTFOLIO_CONSTRUCTION_QUALITY_WORSENED'
  );
  if (!constructionIssues.length) return null;

  const referenceAllocation =
    context?.proposal?.asset_allocation && typeof context.proposal.asset_allocation === 'object'
      ? context.proposal.asset_allocation
      : null;
  const adverseSignals = Array.from(
    new Set(constructionIssues.flatMap((issue) => (Array.isArray(issue.adverseSignals) ? issue.adverseSignals : [])))
  );

  return `${prompt}

---
ONE-TIME CONSTRUCTION QUALITY RETRY
The previous proposal was technically valid but worsened measurable equity overlap versus the current portfolio.

Adverse construction signals:
${JSON.stringify(adverseSignals, null, 2)}

Correct the proposal minimally:
- do not increase any listed overlap signal versus the current portfolio;
- prefer one coherent equity core and add regional or thematic exposure only when explicitly requested;
- preserve the exact asset-allocation percentages already decided${
    referenceAllocation ? `: ${JSON.stringify(referenceAllocation)}` : ''
  };
- preserve explicit client preferences and ISIN constraints;
- continue to respect every risk, currency, concentration, holdings-count and execution constraint;
- return the complete corrected proposal as JSON only.`;
}

module.exports = {
  buildEquityTiltBudgetReview,
  buildConstructionQualityRetryIssues,
  buildConstructionQualityRetryPrompt,
  compareEquityConstructionQuality,
  reviewEquityConstructionQuality,
};
