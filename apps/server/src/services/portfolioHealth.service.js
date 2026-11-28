const { CANDIDATE_CAPS } = require('../config/portfolioConcentrationPolicy');
const { classifyCandidate } = require('./portfolioConcentrationPolicy.service');
const { isUserDirectedAllEquityOverride } = require('./portfolioAllEquityPolicy.service');

const PORTFOLIO_HEALTH_COLLECTION = 'portfolio_health_checks';
const PORTFOLIO_HEALTH_INTERVAL_DAYS = 15;
const PORTFOLIO_HEALTH_VERSION = 'health_check_v4';
const DOWNWARD_RISK_PENALTY_EXEMPT_USAGES = new Set(['auto', 'more_defensive', 'capital_protection']);
const DIVERSIFIED_CORE_CONSTRUCTION_CLASSES = new Set([
  'all_world_equity_core',
  'developed_equity_core',
  'emerging_markets_core',
  'global_aggregate_bond_core',
  'broad_bond_core',
  'short_government_core',
  'money_market_core',
  'ultrashort_ig',
  'corporate_ig',
]);
const DIVERSIFIED_CORE_ANCHOR_PCT = 50;

let indexesReady = false;

async function ensurePortfolioHealthIndexes(db) {
  if (indexesReady) return;
  await Promise.all([
    db.collection(PORTFOLIO_HEALTH_COLLECTION).createIndex({ userEmail: 1, portfolioId: 1, version: 1 }, { unique: true }),
    db.collection(PORTFOLIO_HEALTH_COLLECTION).createIndex({ nextCheckAt: 1 }),
  ]);
  indexesReady = true;
}

function addDays(date, days) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function clampNumber(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function roundNumber(value, decimals = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const factor = 10 ** decimals;
  return Math.round(n * factor) / factor;
}

function normalizeWeight(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 1 ? n / 100 : n;
}

function normalizeWeights01(items, getWeight) {
  const rows = [];
  (items || []).forEach((item) => {
    const weight = getWeight(item);
    if (typeof weight === 'number' && Number.isFinite(weight) && weight > 0) {
      rows.push({ item, weight });
    }
  });

  const sum = rows.reduce((acc, row) => acc + row.weight, 0);
  if (!(sum > 0)) return [];
  return rows.map((row) => ({ item: row.item, weight: row.weight / sum }));
}

function allocationPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n <= 1 ? n * 100 : n;
}

function readHoldingCurrency(holding) {
  const raw =
    (typeof holding?.calc?.priceCcy === 'string' && holding.calc.priceCcy.trim()) ||
    (typeof holding?.m?.ccy === 'string' && holding.m.ccy.trim()) ||
    (typeof holding?.currency === 'string' && holding.currency.trim()) ||
    '';
  const currency = raw.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(currency) ? currency : null;
}

function normalizeRiskProfileValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value <= 20) return 'conservative';
    if (value <= 80) return 'balanced';
    return 'aggressive';
  }

  if (typeof value !== 'string') return null;

  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;

  if (['conservative', 'low', 'cautious', 'defensive'].includes(normalized)) {
    return 'conservative';
  }
  if (['balanced', 'medium', 'moderate', 'mid', 'neutral'].includes(normalized)) {
    return 'balanced';
  }
  if (['aggressive', 'high', 'dynamic', 'growth'].includes(normalized)) {
    return 'aggressive';
  }

  return null;
}

function inferPortfolioRiskFromAllocation(allocation) {
  const equities = Number(allocation?.equities || 0);
  const bonds = Number(allocation?.bonds || 0);
  const cash = Number(allocation?.cash || 0);

  if (equities >= 75 && bonds + cash <= 20) return 'aggressive';
  if (equities <= 45 && bonds + cash >= 35) return 'conservative';
  return 'balanced';
}

function riskRank(risk) {
  if (risk === 'conservative') return 0;
  if (risk === 'aggressive') return 2;
  return 1;
}

function normalizeRiskUsage(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function expectedEquityRangeForRisk(risk, riskUsage) {
  if (risk === 'conservative') return { min: 0, max: 45 };
  if (risk === 'aggressive') {
    return { min: 55, max: normalizeRiskUsage(riskUsage) === 'all_equity' ? 100 : 90 };
  }
  return { min: 30, max: 72 };
}

function healthStatusFromScore(score) {
  if (score >= 80) return 'healthy';
  if (score >= 65) return 'watch';
  if (score >= 50) return 'attention';
  return 'critical';
}

function makeHealthDriver({ type = 'negative', code, impact = 0, action = 'diagnosis', metric = null }) {
  return {
    type,
    code,
    impact: Math.round(impact),
    action,
    metric,
  };
}

function buildHealthHoldings(doc) {
  const rawHoldings = Array.isArray(doc?.result?.holdings) ? doc.result.holdings : [];
  const normalized = normalizeWeights01(rawHoldings, (holding) =>
    normalizeWeight(holding?.weight ?? holding?.allocation ?? holding?.weightPct)
  );

  return normalized.map(({ item, weight }) => {
    const rawSymbol =
      (typeof item?.symbol === 'string' && item.symbol.trim()) ||
      (typeof item?.ticker === 'string' && item.ticker.trim()) ||
      '';

    return {
      isin: typeof item?.isin === 'string' && item.isin.trim() ? item.isin.trim().toUpperCase() : null,
      symbol: rawSymbol ? rawSymbol.trim().toUpperCase() : null,
      name: typeof item?.name === 'string' ? item.name.trim() : null,
      categoryId: typeof item?.categoryId === 'string' ? item.categoryId.trim().toUpperCase() : null,
      assetClass: typeof item?.assetClass === 'string' ? item.assetClass.trim().toLowerCase() : null,
      kind:
        (typeof item?.kind === 'string' && item.kind.trim().toUpperCase()) ||
        (typeof item?.type === 'string' && item.type.trim().toUpperCase()) ||
        null,
      priceCcy: readHoldingCurrency(item),
      weight,
      weightPct: weight * 100,
    };
  });
}

function buildConcentrationReview(holdings) {
  const rows = holdings.map((holding) => {
    const classification = classifyCandidate({
      categoryId: holding.categoryId,
      assetClass: holding.assetClass,
      kind: holding.kind,
    });
    const constructionClass = classification.constructionClass || null;
    const policyCapPct = Number(CANDIDATE_CAPS[constructionClass]);
    const effectiveCapPct = Number.isFinite(policyCapPct) ? policyCapPct : 35;

    return {
      ...holding,
      constructionClass,
      diversifiedCore: DIVERSIFIED_CORE_CONSTRUCTION_CLASSES.has(constructionClass),
      policyCapPct: effectiveCapPct,
      policyCapExcessPct: roundNumber(Math.max(0, holding.weightPct - effectiveCapPct), 6),
    };
  });
  const diversifiedCorePct = rows.reduce((sum, holding) => (holding.diversifiedCore ? sum + holding.weightPct : sum), 0);
  const concentratedWeights = rows
    .filter((holding) => !holding.diversifiedCore)
    .map((holding) => holding.weightPct)
    .sort((a, b) => b - a);

  return {
    diversifiedCorePct,
    diversifiedCoreAnchored: diversifiedCorePct >= DIVERSIFIED_CORE_ANCHOR_PCT,
    top1Pct: concentratedWeights[0] || 0,
    top3Pct: concentratedWeights.slice(0, 3).reduce((sum, value) => sum + value, 0),
    policyCapExcessPct: rows.reduce((maximum, holding) => Math.max(maximum, holding.policyCapExcessPct), 0),
  };
}

function normalizeHealthAllocation(doc) {
  const allocation =
    doc?.result?.asset_allocation && typeof doc.result.asset_allocation === 'object' ? doc.result.asset_allocation : {};
  return {
    equities: allocationPct(allocation.equities),
    bonds: allocationPct(allocation.bonds),
    commodities: allocationPct(allocation.commodities),
    cash: allocationPct(allocation.cash),
  };
}

function normalizeTargetAllocation(portfolioInput) {
  const allocation =
    portfolioInput?.allocation && typeof portfolioInput.allocation === 'object' ? portfolioInput.allocation : null;
  if (!allocation) return null;

  const target = {
    equities: allocationPct(allocation.equities),
    bonds: allocationPct(allocation.bonds),
    commodities: allocationPct(allocation.commodities),
    cash: allocationPct(allocation.cash),
  };
  const total = target.equities + target.bonds + target.commodities + target.cash;
  return total > 0 ? target : null;
}

function allocationDriftPct(current, target) {
  if (!target) return null;
  const diff =
    Math.abs(current.equities - target.equities) +
    Math.abs(current.bonds - target.bonds) +
    Math.abs(current.commodities - target.commodities) +
    Math.abs(current.cash - target.cash);
  return diff / 2;
}

function normalizeDate(value) {
  if (value instanceof Date) return value;
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function computePortfolioHealthCheck({ doc, riskDoc, now, cachedCreatedAt, portfolioFingerprint }) {
  const portfolioId = doc?._id ? String(doc._id) : null;
  const holdings = buildHealthHoldings(doc);
  const allocation = normalizeHealthAllocation(doc);
  const targetAllocation = normalizeTargetAllocation(doc?.portfolioInput);
  const investorRisk =
    normalizeRiskProfileValue(riskDoc?.result?.profile?.code) ||
    normalizeRiskProfileValue(doc?.portfolioInput?.risk) ||
    'balanced';
  const portfolioRisk = inferPortfolioRiskFromAllocation(allocation);
  const baseCurrency =
    typeof doc?.portfolioInput?.baseCurrency === 'string' ? doc.portfolioInput.baseCurrency.trim().toUpperCase() : null;
  const portfolioUpdatedAt = normalizeDate(doc?.updatedAt);
  const profileUpdatedAt = normalizeDate(riskDoc?.updatedAt);
  const profileChanged =
    profileUpdatedAt &&
    portfolioUpdatedAt &&
    !Number.isNaN(profileUpdatedAt.getTime()) &&
    !Number.isNaN(portfolioUpdatedAt.getTime()) &&
    profileUpdatedAt.getTime() > portfolioUpdatedAt.getTime();

  const holdingCount = holdings.length;
  const sortedWeights = holdings.map((holding) => holding.weightPct).sort((a, b) => b - a);
  const top1Pct = sortedWeights[0] || 0;
  const top3Pct = sortedWeights.slice(0, 3).reduce((sum, value) => sum + value, 0);
  const concentrationReview = buildConcentrationReview(holdings);
  const withIsin = holdings.filter((holding) => holding.isin).length;
  const withSymbol = holdings.filter((holding) => holding.symbol).length;
  const withCurrency = holdings.filter((holding) => holding.priceCcy).length;
  const cryptoPct = holdings.reduce(
    (sum, holding) => (holding.categoryId === 'ALT_CRYPTO_ETP_SAT' ? sum + holding.weightPct : sum),
    0
  );
  const driftPct = allocationDriftPct(allocation, targetAllocation);

  const investorRiskRank = riskRank(investorRisk);
  const portfolioRiskRank = riskRank(portfolioRisk);
  const riskDistance = Math.abs(investorRiskRank - portfolioRiskRank);
  const userDirectedAllEquity = isUserDirectedAllEquityOverride(doc?.portfolioInput);
  const downwardRiskMismatch = portfolioRiskRank < investorRiskRank;
  const ignoresDownwardRiskMismatch = DOWNWARD_RISK_PENALTY_EXEMPT_USAGES.has(
    normalizeRiskUsage(doc?.portfolioInput?.riskUsage)
  );
  const suitabilityRiskDistance = ignoresDownwardRiskMismatch && downwardRiskMismatch ? 0 : riskDistance;
  const suitabilityScore = clampNumber(100 - suitabilityRiskDistance * 24 - (profileChanged ? 12 : 0), 0, 100);

  let diversificationScore = 100;
  if (!concentrationReview.diversifiedCoreAnchored) {
    if (holdingCount < 3) diversificationScore -= 38;
    else if (holdingCount < 5) diversificationScore -= 16;
  }
  if (concentrationReview.policyCapExcessPct > 0) {
    diversificationScore -= concentrationReview.policyCapExcessPct * 1.25;
  }
  if (concentrationReview.top3Pct > 70) {
    diversificationScore -= (concentrationReview.top3Pct - 70) * 0.9;
  }
  diversificationScore = clampNumber(diversificationScore, 0, 100);

  const expectedRange = expectedEquityRangeForRisk(investorRisk, doc?.portfolioInput?.riskUsage);
  let marketRiskScore = 100;
  if (allocation.equities > expectedRange.max) marketRiskScore -= (allocation.equities - expectedRange.max) * 1.1;
  if (allocation.equities < expectedRange.min && !ignoresDownwardRiskMismatch) {
    marketRiskScore -= (expectedRange.min - allocation.equities) * 0.7;
  }
  if (allocation.commodities > 18) marketRiskScore -= (allocation.commodities - 18) * 0.7;
  marketRiskScore = clampNumber(marketRiskScore, 0, 100);

  const dataQualityScore = holdingCount
    ? clampNumber(((withIsin / holdingCount + withSymbol / holdingCount + withCurrency / holdingCount) / 3) * 100, 0, 100)
    : 0;
  const driftScore =
    typeof driftPct === 'number'
      ? clampNumber(100 - Math.max(0, driftPct - 8) * 2.1, 0, 100)
      : clampNumber(profileChanged ? 72 : 88, 0, 100);

  const subScores = {
    suitability: Math.round(suitabilityScore),
    diversification: Math.round(diversificationScore),
    marketRisk: Math.round(marketRiskScore),
    dataQuality: Math.round(dataQualityScore),
    drift: Math.round(driftScore),
  };

  const score = Math.round(
    (subScores.suitability * 0.25 +
      subScores.diversification * 0.22 +
      subScores.marketRisk * 0.18 +
      subScores.dataQuality * 0.1 +
      subScores.drift * 0.1) /
      0.85
  );

  const drivers = [];
  if (profileChanged) {
    drivers.push(makeHealthDriver({ code: 'profile_changed', impact: -12, action: 'rebalance' }));
  }
  if (riskDistance > 0 && !(ignoresDownwardRiskMismatch && downwardRiskMismatch)) {
    drivers.push(
      makeHealthDriver({
        code: userDirectedAllEquity ? 'user_directed_risk_override' : 'risk_profile_mismatch',
        impact: -riskDistance * 10,
        action: 'diagnosis',
        metric: { investorRisk, portfolioRisk },
      })
    );
  }
  if (typeof driftPct === 'number' && driftPct > 12) {
    drivers.push(
      makeHealthDriver({
        code: 'allocation_drift',
        impact: -Math.min(22, Math.round(driftPct - 8)),
        action: 'rebalance',
        metric: { driftPct: roundNumber(driftPct, 1) },
      })
    );
  }
  const highConcentration = concentrationReview.policyCapExcessPct > 0 || concentrationReview.top3Pct > 70;
  if (highConcentration) {
    drivers.push(
      makeHealthDriver({
        code: 'high_concentration',
        impact: -Math.round((100 - subScores.diversification) / 2),
        action: 'diagnosis',
        metric: {
          top1Pct: roundNumber(top1Pct, 1),
          top3Pct: roundNumber(top3Pct, 1),
          concentratedTop1Pct: roundNumber(concentrationReview.top1Pct, 1),
          concentratedTop3Pct: roundNumber(concentrationReview.top3Pct, 1),
          diversifiedCorePct: roundNumber(concentrationReview.diversifiedCorePct, 1),
          policyCapExcessPct: roundNumber(concentrationReview.policyCapExcessPct, 1),
        },
      })
    );
  } else if (holdingCount >= 5 || concentrationReview.diversifiedCoreAnchored) {
    drivers.push(makeHealthDriver({ type: 'positive', code: 'good_diversification', impact: 5, action: 'diagnosis' }));
  }
  if (allocation.equities > expectedRange.max + 5) {
    drivers.push(
      makeHealthDriver({
        code: 'high_market_risk',
        impact: -Math.min(16, Math.round((allocation.equities - expectedRange.max) / 2)),
        action: 'diagnosis',
        metric: { equitiesPct: roundNumber(allocation.equities, 1), expectedMaxPct: expectedRange.max },
      })
    );
  }
  if (subScores.dataQuality < 75) {
    drivers.push(
      makeHealthDriver({
        code: 'data_coverage',
        impact: -Math.round((75 - subScores.dataQuality) / 2),
        action: 'diagnosis',
        metric: { coveragePct: subScores.dataQuality },
      })
    );
  } else {
    drivers.push(makeHealthDriver({ type: 'positive', code: 'good_data_coverage', impact: 4, action: 'diagnosis' }));
  }

  const negativeDrivers = drivers
    .filter((driver) => driver.type === 'negative')
    .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
  const positiveDrivers = drivers
    .filter((driver) => driver.type === 'positive')
    .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
  const orderedDrivers = [...negativeDrivers, ...positiveDrivers].slice(0, 4);
  if (!orderedDrivers.length) {
    orderedDrivers.push(makeHealthDriver({ type: 'positive', code: 'portfolio_ok', impact: 6, action: 'diagnosis' }));
  }

  const rebalanceCodes = new Set(['profile_changed', 'allocation_drift']);
  const primaryAction = orderedDrivers.some((driver) => rebalanceCodes.has(driver.code)) ? 'rebalance' : 'diagnosis';
  const nextCheckAt = addDays(now, PORTFOLIO_HEALTH_INTERVAL_DAYS);

  return {
    userEmail: doc?.userEmail || null,
    portfolioId,
    portfolioFingerprint,
    version: PORTFOLIO_HEALTH_VERSION,
    source: 'automatic',
    engine: 'deterministic_rules_v1',
    checkIntervalDays: PORTFOLIO_HEALTH_INTERVAL_DAYS,
    score,
    status: healthStatusFromScore(score),
    primaryAction,
    primaryDriver: orderedDrivers[0] || null,
    drivers: orderedDrivers,
    subScores,
    sourceMetrics: {
      investorRisk,
      portfolioRisk,
      holdingsCount: holdingCount,
      top1Pct: roundNumber(top1Pct, 1),
      top3Pct: roundNumber(top3Pct, 1),
      concentratedTop1Pct: roundNumber(concentrationReview.top1Pct, 1),
      concentratedTop3Pct: roundNumber(concentrationReview.top3Pct, 1),
      diversifiedCorePct: roundNumber(concentrationReview.diversifiedCorePct, 1),
      concentrationPolicyCapExcessPct: roundNumber(concentrationReview.policyCapExcessPct, 1),
      equitiesPct: roundNumber(allocation.equities, 1),
      bondsPct: roundNumber(allocation.bonds, 1),
      commoditiesPct: roundNumber(allocation.commodities, 1),
      cryptoPct: roundNumber(cryptoPct, 1),
      cashPct: roundNumber(allocation.cash, 1),
      dataCoveragePct: subScores.dataQuality,
      driftPct: typeof driftPct === 'number' ? roundNumber(driftPct, 1) : null,
      baseCurrency,
      profileChanged: !!profileChanged,
      userDirectedAllEquity,
    },
    aiInsight: null,
    createdAt: cachedCreatedAt || now,
    lastCheckedAt: now,
    nextCheckAt,
    updatedAt: now,
  };
}

function serializePortfolioHealthCheck(snapshot, { fromCache }) {
  if (!snapshot) return null;
  return {
    portfolioId: snapshot.portfolioId || null,
    portfolioFingerprint: snapshot.portfolioFingerprint || null,
    version: snapshot.version || PORTFOLIO_HEALTH_VERSION,
    source: snapshot.source || 'automatic',
    engine: snapshot.engine || 'deterministic_rules_v1',
    checkIntervalDays: snapshot.checkIntervalDays || PORTFOLIO_HEALTH_INTERVAL_DAYS,
    score: snapshot.score,
    status: snapshot.status,
    primaryAction: snapshot.primaryAction,
    primaryDriver: snapshot.primaryDriver || null,
    drivers: Array.isArray(snapshot.drivers) ? snapshot.drivers : [],
    subScores: snapshot.subScores || null,
    sourceMetrics: snapshot.sourceMetrics || null,
    aiInsight: typeof snapshot.aiInsight === 'string' ? snapshot.aiInsight : null,
    createdAt: snapshot.createdAt || null,
    lastCheckedAt: snapshot.lastCheckedAt || snapshot.updatedAt || null,
    nextCheckAt: snapshot.nextCheckAt || null,
    updatedAt: snapshot.updatedAt || null,
    fromCache: !!fromCache,
  };
}

async function getPortfolioHealthCheck({ db, emailNorm, doc, portfolioFingerprint }) {
  await ensurePortfolioHealthIndexes(db);

  const now = new Date();
  const portfolioId = doc?._id ? String(doc._id) : null;
  const collection = db.collection(PORTFOLIO_HEALTH_COLLECTION);
  const cached = await collection.findOne({
    userEmail: emailNorm,
    portfolioId,
    version: PORTFOLIO_HEALTH_VERSION,
  });
  const cachedNextCheckAt = normalizeDate(cached?.nextCheckAt);
  const cacheFresh =
    cached &&
    cached.portfolioFingerprint === portfolioFingerprint &&
    cachedNextCheckAt &&
    !Number.isNaN(cachedNextCheckAt.getTime()) &&
    cachedNextCheckAt.getTime() > now.getTime();

  if (cacheFresh) {
    return serializePortfolioHealthCheck(cached, { fromCache: true });
  }

  const riskDoc = await db.collection('risk_profiles').findOne({ email: emailNorm });
  const snapshot = computePortfolioHealthCheck({
    doc,
    riskDoc,
    now,
    cachedCreatedAt: cached?.createdAt || null,
    portfolioFingerprint,
  });

  await collection.replaceOne(
    {
      userEmail: emailNorm,
      portfolioId,
      version: PORTFOLIO_HEALTH_VERSION,
    },
    snapshot,
    { upsert: true }
  );

  return serializePortfolioHealthCheck(snapshot, { fromCache: false });
}

async function invalidatePortfolioHealthChecksForUser({ db, emailNorm }) {
  return db.collection(PORTFOLIO_HEALTH_COLLECTION).deleteMany({ userEmail: emailNorm });
}

module.exports = {
  inferPortfolioRiskFromAllocation,
  getPortfolioHealthCheck,
  invalidatePortfolioHealthChecksForUser,
  normalizeRiskProfileValue,
  riskRank,
};
