const { getPortfolioHoldingRangeForInput } = require('../utils/portfolioHoldingRange');
const { inferPortfolioRiskFromAllocation, riskRank } = require('./portfolioHealth.service');
const { resolveConcentrationProfile } = require('./portfolioConcentrationPolicy.service');
const {
  getEffectiveMaxEquityPct,
  getAllEquityEligibilityIssue,
  isAllEquityRiskUsage,
} = require('./portfolioAllEquityPolicy.service');
const { resolvePortfolioLiquidityPolicy } = require('./portfolioLiquidityPolicy.service');
const { getConstructionLimits } = require('./portfolioConstructionPolicy.service');

const ARCHITECTURE_CATEGORY_REQUIREMENTS = Object.freeze({
  global_core: Object.freeze([Object.freeze(['EQ_ALL_WORLD_CORE'])]),
  modular_core: Object.freeze([Object.freeze(['EQ_DEV_WORLD_CORE']), Object.freeze(['EQ_EM_CORE'])]),
});

function normalizeKind(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function candidateAllocationBucket(candidate) {
  const kind = normalizeKind(candidate?.k || candidate?.kind || candidate?.type);
  const assetClass = typeof candidate?.ac === 'string' ? candidate.ac.trim().toLowerCase() : '';
  if (kind.startsWith('ETF_EQ') || kind === 'STOCK' || assetClass === 'equity' || assetClass === 'equities') {
    return 'equities';
  }
  if (
    kind.startsWith('ETF_BD') ||
    kind === 'ETF_BOND' ||
    kind === 'BOND' ||
    assetClass === 'bond' ||
    assetClass === 'bonds'
  ) {
    return 'bonds';
  }
  if (kind.startsWith('ETF_CM') || kind === 'ETC' || assetClass === 'commodity' || assetClass === 'commodities') {
    return 'commodities';
  }
  if (kind.startsWith('ETF_MM') || kind === 'ETF_MONEY_MARKET' || assetClass === 'cash') return 'cash';
  return null;
}

function getCandidateCategory(candidate) {
  return String(candidate?.cat || candidate?.categoryId || candidate?.category || '')
    .trim()
    .toUpperCase();
}

function getArchitectureCategoryRequirements(architecture) {
  return ARCHITECTURE_CATEGORY_REQUIREMENTS[architecture] || [];
}

function architectureIsExecutable(candidates, architecture) {
  const categories = new Set((Array.isArray(candidates) ? candidates : []).map(getCandidateCategory));
  return getArchitectureCategoryRequirements(architecture).every((requirement) =>
    requirement.some((categoryId) => categories.has(categoryId))
  );
}

function getCandidateUniverseArchitecture(candidateUniverse) {
  if (!candidateUniverse || typeof candidateUniverse !== 'object') return 'unrestricted';
  return typeof candidateUniverse.architecture === 'string' ? candidateUniverse.architecture : 'unrestricted';
}

function getUniverseCandidates(candidateUniverse) {
  if (Array.isArray(candidateUniverse)) return candidateUniverse;
  if (Array.isArray(candidateUniverse?.candidates)) return candidateUniverse.candidates;
  return [];
}

function evaluatePortfolioArchitecture({ holdings, candidateUniverse } = {}) {
  const architecture = getCandidateUniverseArchitecture(candidateUniverse);
  const requirements = getArchitectureCategoryRequirements(architecture);
  if (!requirements.length) return { respected: true, architecture, missingRequirements: [] };
  const candidates = getUniverseCandidates(candidateUniverse);
  const candidateByIsin = new Map(
    candidates.map((candidate) => [
      String(candidate?.i || candidate?.isin || '')
        .trim()
        .toUpperCase(),
      candidate,
    ])
  );
  const selectedCandidates = (Array.isArray(holdings) ? holdings : [])
    .map((holding) =>
      candidateByIsin.get(
        String(holding?.isin || holding?.i || '')
          .trim()
          .toUpperCase()
      )
    )
    .filter(Boolean);
  const selectedCategories = new Set(selectedCandidates.map(getCandidateCategory));
  const missingRequirements = requirements
    .filter((requirement) => !requirement.some((categoryId) => selectedCategories.has(categoryId)))
    .map((requirement) => [...requirement]);
  return {
    respected: missingRequirements.length === 0,
    architecture,
    missingRequirements,
  };
}

function investorRiskForProfile(riskProfileResult) {
  const { code } = resolveConcentrationProfile(riskProfileResult);
  if (code === 'very_conservative' || code === 'conservative') return 'conservative';
  if (code === 'balanced') return 'balanced';
  return 'aggressive';
}

function evaluateProfileConsistency(allocation, portfolioInput, riskProfileResult) {
  if (portfolioInput?.riskUsage !== 'profile_consistent') return { respected: true, applicable: false };
  const investorRisk = investorRiskForProfile(riskProfileResult);
  const portfolioRisk = inferPortfolioRiskFromAllocation(allocation);
  const investorRank = riskRank(investorRisk);
  const portfolioRank = riskRank(portfolioRisk);
  const downwardRiskAdjustment = portfolioRank < investorRank;
  const riskDistance = Math.abs(investorRank - portfolioRank);
  return {
    respected: downwardRiskAdjustment || riskDistance < 2,
    applicable: true,
    investorRisk,
    portfolioRisk,
    investorRiskRank: investorRank,
    portfolioRiskRank: portfolioRank,
    riskDistance,
    downwardRiskAdjustment,
  };
}

function respectsProfileConsistency(allocation, portfolioInput, riskProfileResult) {
  return evaluateProfileConsistency(allocation, portfolioInput, riskProfileResult).respected;
}

function getAggregateBudgets(candidateUniverse) {
  return candidateUniverse && typeof candidateUniverse === 'object' && candidateUniverse.aggregateBudgets
    ? candidateUniverse.aggregateBudgets
    : {};
}

function buildFeasibleRows(candidateUniverse) {
  return getUniverseCandidates(candidateUniverse)
    .map((candidate) => ({
      candidate,
      bucket: candidateAllocationBucket(candidate),
      budgetGroup: candidate?.budgetGroup || null,
      min: Math.max(1, Math.ceil(Number(candidate?.mw) || 1)),
      cap: Math.floor(Number(candidate?.cap) || 0),
    }))
    .filter((row) => row.bucket && row.cap >= row.min)
    .sort((left, right) => right.cap - left.cap || left.min - right.min);
}

function orderRowsForFeasibility(rows, architecture, minLiquidityPct) {
  const requirements = getArchitectureCategoryRequirements(architecture);

  function priority(row) {
    const category = getCandidateCategory(row.candidate);
    const requirementIndex = requirements.findIndex((requirement) => requirement.includes(category));
    if (requirementIndex >= 0) return requirementIndex;
    if (minLiquidityPct > 0 && row.bucket === 'cash') return requirements.length;
    return requirements.length + 1;
  }

  return rows
    .map((row, index) => ({ row, index, priority: priority(row) }))
    .sort(
      (left, right) =>
        left.priority - right.priority ||
        right.row.cap - left.row.cap ||
        left.row.min - right.row.min ||
        left.index - right.index
    )
    .map(({ row }) => row);
}

function getArchitectureAwareMaximumCapacity(rows, remainingSlots, missingRequirements) {
  const reservedIndexes = new Set();
  let maximumCapacity = 0;

  for (const requirement of missingRequirements) {
    let bestIndex = -1;
    let bestCap = -1;
    rows.forEach((row, index) => {
      if (reservedIndexes.has(index) || !requirement.includes(getCandidateCategory(row.candidate))) return;
      if (row.cap > bestCap) {
        bestCap = row.cap;
        bestIndex = index;
      }
    });
    if (bestIndex < 0) return 0;
    reservedIndexes.add(bestIndex);
    maximumCapacity += bestCap;
  }

  const optionalSlots = remainingSlots - reservedIndexes.size;
  if (optionalSlots <= 0) return maximumCapacity;
  return (
    maximumCapacity +
    rows
      .filter((row, index) => !reservedIndexes.has(index))
      .map((row) => row.cap)
      .sort((left, right) => right - left)
      .slice(0, optionalSlots)
      .reduce((sum, value) => sum + value, 0)
  );
}

function findAllocationForCount({
  rows,
  count,
  aggregateBudgets,
  riskProfileResult,
  portfolioInput,
  architecture,
  maxIterations,
}) {
  const maxEquityPct = getEffectiveMaxEquityPct(portfolioInput, riskProfileResult);
  const maxCommoditiesPct = Number(getConstructionLimits(riskProfileResult).maxCommoditiesPct);
  const liquidityPolicy = resolvePortfolioLiquidityPolicy(portfolioInput);
  const minLiquidityPct = Number(liquidityPolicy.minLiquidityPct);
  const assetCaps = {
    equities: Number.isFinite(maxEquityPct) ? maxEquityPct : 100,
    commodities: Number.isFinite(maxCommoditiesPct) ? maxCommoditiesPct : 100,
    bonds: 100,
    cash: 100,
  };
  let iterations = 0;
  let exhausted = false;
  const memo = new Set();
  const architectureRequirements = getArchitectureCategoryRequirements(architecture);

  function visit(start, chosen, total, allocation, groups, holdings) {
    iterations += 1;
    if (iterations > maxIterations) {
      exhausted = true;
      return null;
    }
    const remainingSlots = count - chosen;
    const remainingWeight = 100 - total;
    const selectedCategories = new Set(holdings.map(getCandidateCategory));
    const missingArchitectureRequirements = architectureRequirements.filter(
      (requirement) => !requirement.some((categoryId) => selectedCategories.has(categoryId))
    );
    const needsCashHolding = Number.isFinite(minLiquidityPct) && allocation.cash < minLiquidityPct;

    // Each currently missing architecture block needs its own holding. The current
    // architectures are equity-only, so a still-missing cash allocation needs one
    // additional slot. This prevents exhaustive exploration of combinations that
    // can never satisfy the terminal constraints.
    if (missingArchitectureRequirements.length + (needsCashHolding ? 1 : 0) > remainingSlots) return null;

    const remainingRows = rows.slice(start);
    if (
      missingArchitectureRequirements.some(
        (requirement) => !remainingRows.some((row) => requirement.includes(getCandidateCategory(row.candidate)))
      )
    ) {
      return null;
    }
    if (needsCashHolding && !remainingRows.some((row) => row.bucket === 'cash')) return null;

    if (remainingSlots === 0) {
      if (remainingWeight !== 0) return null;
      if (Number.isFinite(minLiquidityPct) && allocation.cash < minLiquidityPct) return null;
      if (isAllEquityRiskUsage(portfolioInput) && allocation.equities !== 100) return null;
      if (!respectsProfileConsistency(allocation, portfolioInput, riskProfileResult)) return null;
      if (!architectureIsExecutable(holdings, architecture)) return null;
      return { allocation, holdings };
    }
    if (rows.length - start < remainingSlots || remainingWeight < remainingSlots) return null;

    const architectureCategories = architectureRequirements
      .map((requirement) => (requirement.some((categoryId) => selectedCategories.has(categoryId)) ? '1' : '0'))
      .join('');
    const groupState = Object.keys(aggregateBudgets)
      .sort()
      .map((key) => `${key}:${Number(groups[key] || 0)}`)
      .join(',');
    const stateKey = `${start}|${chosen}|${total}|${allocation.equities}|${allocation.commodities}|${allocation.cash}|${groupState}|${architectureCategories}`;
    if (memo.has(stateKey)) return null;
    memo.add(stateKey);

    const available = rows.slice(start);
    const maximumCapacity = getArchitectureAwareMaximumCapacity(available, remainingSlots, missingArchitectureRequirements);
    if (maximumCapacity < remainingWeight) return null;

    for (let index = start; index <= rows.length - remainingSlots; index += 1) {
      const row = rows[index];
      const groupBudget = row.budgetGroup ? Number(aggregateBudgets[row.budgetGroup]) : null;
      const groupUsed = row.budgetGroup ? Number(groups[row.budgetGroup] || 0) : 0;
      const availableGroup = Number.isFinite(groupBudget) ? groupBudget - groupUsed : 100;
      const availableAsset = assetCaps[row.bucket] - allocation[row.bucket];
      const maximumWeight = Math.min(row.cap, remainingWeight - (remainingSlots - 1), availableGroup, availableAsset);
      if (maximumWeight < row.min) continue;

      for (let weight = maximumWeight; weight >= row.min; weight -= 1) {
        const nextAllocation = { ...allocation, [row.bucket]: allocation[row.bucket] + weight };
        const nextGroups = row.budgetGroup ? { ...groups, [row.budgetGroup]: groupUsed + weight } : groups;
        const result = visit(index + 1, chosen + 1, total + weight, nextAllocation, nextGroups, [
          ...holdings,
          {
            isin: row.candidate?.i || row.candidate?.isin,
            category: getCandidateCategory(row.candidate),
            weight,
          },
        ]);
        if (result) return result;
        if (exhausted) return null;
      }
    }
    return null;
  }

  const allocation = { equities: 0, bonds: 0, commodities: 0, cash: 0 };
  return {
    result: visit(0, 0, 0, allocation, {}, []),
    iterations,
    exhausted,
  };
}

function findPortfolioFeasibility({ candidateUniverse, portfolioInput, riskProfileResult, maxIterations = 2000000 } = {}) {
  const allEquityEligibilityIssue = getAllEquityEligibilityIssue(portfolioInput, riskProfileResult);
  if (allEquityEligibilityIssue) {
    return {
      feasible: false,
      indeterminate: false,
      desiredRange: getPortfolioHoldingRangeForInput(portfolioInput || {}),
      iterations: 0,
      reason: allEquityEligibilityIssue.code,
    };
  }
  if (candidateUniverse?.architectureFeasible === false) {
    return {
      feasible: false,
      indeterminate: false,
      desiredRange: getPortfolioHoldingRangeForInput(portfolioInput || {}),
      iterations: 0,
      reason: 'selected_equity_architecture_not_executable',
    };
  }
  const rawRows = buildFeasibleRows(candidateUniverse);
  const desiredRange = getPortfolioHoldingRangeForInput(portfolioInput || {});
  const aggregateBudgets = getAggregateBudgets(candidateUniverse);
  const architecture = getCandidateUniverseArchitecture(candidateUniverse);
  const minLiquidityPct = Number(resolvePortfolioLiquidityPolicy(portfolioInput).minLiquidityPct);
  const rows = orderRowsForFeasibility(rawRows, architecture, Number.isFinite(minLiquidityPct) ? minLiquidityPct : 0);
  const maxHoldingCount = Math.min(desiredRange.max, rows.length);

  for (let count = 1; count <= maxHoldingCount; count += 1) {
    const attempt = findAllocationForCount({
      rows,
      count,
      aggregateBudgets,
      riskProfileResult: riskProfileResult || {},
      portfolioInput: portfolioInput || {},
      architecture,
      maxIterations,
    });
    if (attempt.result) {
      return {
        feasible: true,
        minHoldings: count,
        maxHoldings: desiredRange.max,
        desiredRange,
        witness: attempt.result,
        iterations: attempt.iterations,
      };
    }
    if (attempt.exhausted) {
      return {
        feasible: false,
        indeterminate: true,
        desiredRange,
        iterations: attempt.iterations,
        reason: 'feasibility_search_limit_reached',
      };
    }
  }

  return {
    feasible: false,
    indeterminate: false,
    desiredRange,
    iterations: 0,
    reason: 'no_integer_allocation_within_desired_holding_range',
  };
}

module.exports = {
  architectureIsExecutable,
  candidateAllocationBucket,
  evaluateProfileConsistency,
  evaluatePortfolioArchitecture,
  findPortfolioFeasibility,
  getArchitectureCategoryRequirements,
  investorRiskForProfile,
  respectsProfileConsistency,
};
