const {
  hasValidPortfolioIsinCheckDigit: hasValidIsinCheckDigit,
  normalizePortfolioIsin: normalizeImportedIsin,
} = require('../utils/portfolioIsin');
const { findUniverseTaxonomy } = require('./universeTaxonomy.service');
const {
  applyContextualPreferencePriorities,
  buildMembershipMetadataIndex,
  reorderCandidatesWithinCategorySlots,
} = require('./portfolioCandidatePriority.service');
const {
  getEffectivePortfolioHoldingRangeForInput,
  getPortfolioHoldingRangeForInput,
  isVeryShortCapitalProtectionInput,
} = require('../utils/portfolioHoldingRange');
const { calculateMinimumWholeShareWeight } = require('../utils/portfolioWholeShareWeight');
const { architectureIsExecutable, getArchitectureCategoryRequirements } = require('./portfolioFeasibility.service');
const { getConstructionLimits } = require('./portfolioConstructionPolicy.service');
const { isUserDirectedAllEquityOverride } = require('./portfolioAllEquityPolicy.service');
const { CURRENCY_HEDGE_MODES, normalizeCurrencyHedgeMode } = require('./portfolioCurrencyHedgePolicy.service');

const DEFAULT_CANDIDATE_LIMITS = {
  maxCandidates: 35,
  dynamicMaxCandidates: 40,
};

const ALWAYS_EXCLUDED_CATEGORY_IDS = new Set(['HIGH_VOL_BETS']);
const CASH_CATEGORY_IDS = new Set(['CASH_MMF_CORE']);
const SHORT_BOND_CATEGORY_IDS = new Set(['CASH_ULTRASHORT_OPT', 'BD_GOV_SHORT_CORE']);
const DEFENSIVE_CURRENCY_COVERAGE_CATEGORY_IDS = new Set([
  'CASH_MMF_CORE',
  'CASH_ULTRASHORT_OPT',
  'BD_GOV_SHORT_CORE',
  'BD_GLOBAL_AGG_CORE',
  'BD_GOV_GLOBAL_CORE',
  'BD_CORP_IG_OPT',
  'BD_INFLATION_LINKED_TILT',
]);
const DEFAULT_CATEGORY_CAP = 3;
const CATEGORY_CAPS = {
  EQ_ALL_WORLD_CORE: 1,
  EQ_DEV_WORLD_CORE: 1,
};
const CANDIDATE_EXCLUSION_REASONS = [
  'instrument_not_allowed',
  'candidate_not_executable',
  'third_currency_hedge_incompatible',
  'minimum_whole_share_weight_exceeds_total_capital',
  'risk_profile_excludes_equity',
  'risk_profile_excludes_commodities',
  'short_horizon_excludes_equity',
  'short_horizon_excludes_commodities',
  'short_horizon_excludes_tilt',
  'short_horizon_excludes_non_defensive_asset',
  'capital_protection_excludes_equity',
  'capital_protection_excludes_broad_commodities',
  'risk_usage_capital_protection_excludes_equity',
  'risk_usage_capital_protection_excludes_broad_commodities',
  'risk_usage_capital_protection_excludes_satellite',
  'risk_usage_capital_protection_excludes_high_risk',
  'risk_usage_more_defensive_excludes_satellite',
  'risk_usage_more_defensive_excludes_high_risk',
  'taxonomy_excludes_speculative_asset',
];

const FILTER_AUDIT_VERSION = 'candidate_filter_v5';

function normalizeText(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function normalizeLookupText(value) {
  return normalizeText(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function roundNumber(value) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? Number(numberValue.toFixed(2)) : undefined;
}

function normalizeKind(value) {
  return normalizeText(value).toUpperCase();
}

function getCandidateLimit(candidateLimits) {
  const configured =
    Number(candidateLimits?.maxCandidates) ||
    Number(candidateLimits?.dynamicMaxCandidates) ||
    DEFAULT_CANDIDATE_LIMITS.maxCandidates;
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_CANDIDATE_LIMITS.maxCandidates;
}

function getHorizonBucket(portfolioInput) {
  return normalizeText(portfolioInput?.horizonBucket);
}

function getInstrumentPreference(portfolioInput) {
  const value = normalizeLookupText(portfolioInput?.instruments).replace(/[^a-z0-9]+/g, '_');
  if (value === 'etf_only' || value === 'etf_plus_bonds') return value;
  const raw = normalizeLookupText(portfolioInput?.instruments);
  if (!raw || raw === 'dont_know' || raw.includes('lascia') || raw.includes('motore')) return 'dont_know';
  if (raw.includes('obblig') || raw.includes('bond')) return 'etf_plus_bonds';
  if (raw.includes('solo') && raw.includes('etf')) return 'etf_only';
  return 'dont_know';
}

function isInstrumentAllowedByPreference(kind, instruments) {
  if (instruments === 'etf_only') return kind.startsWith('ETF_') || kind === 'ETC';
  if (instruments === 'etf_plus_bonds') return kind.startsWith('ETF_') || kind === 'ETC' || kind === 'BOND';
  return true;
}

function getCandidateType(candidate) {
  return normalizeKind(candidate?.k || candidate?.type || candidate?.kind);
}

function getCandidateCategory(candidate) {
  return normalizeText(candidate?.categoryId || candidate?.cat);
}

function getCandidateLabel(candidate) {
  return normalizeText(candidate?.label || candidate?.l || candidate?.name);
}

function getCandidateAssetClass(candidate) {
  return normalizeLookupText(candidate?.assetClass || candidate?.ac);
}

function getCandidateRole(candidate) {
  return normalizeLookupText(candidate?.role || candidate?.categoryRole);
}

function getCandidateRiskLabel(candidate) {
  return normalizeLookupText(candidate?.membershipRiskLabel || candidate?.risk || candidate?.riskLabel);
}

function getCandidateRiskBucket(candidate) {
  const bucket = Number(candidate?.x ?? candidate?.riskBucket);
  return Number.isFinite(bucket) ? bucket : null;
}

function getCandidateMinimumWeight(candidate) {
  const minimumWeight = Number(candidate?.minimumWeight ?? candidate?.mw);
  return Number.isFinite(minimumWeight) ? minimumWeight : null;
}

function hasExecutablePriceAndWeight(candidate) {
  const price = Number(candidate?.price ?? candidate?.p);
  const minimumWeight = getCandidateMinimumWeight(candidate);
  return Number.isFinite(price) && price > 0 && minimumWeight !== null && minimumWeight > 0;
}

function isHedgedToThirdCurrency(candidate, portfolioInput) {
  const baseCurrency = normalizeText(portfolioInput?.baseCurrency).toUpperCase();
  if (!/^[A-Z]{3}$/.test(baseCurrency)) return false;

  const hedged = candidate?.h === true || candidate?.hedged === true;
  const hedgeTo = normalizeText(candidate?.ht || candidate?.hedgeTo).toUpperCase();
  return hedged && /^[A-Z]{3}$/.test(hedgeTo) && hedgeTo !== baseCurrency;
}

function getCandidateText(candidate) {
  return [
    getCandidateCategory(candidate),
    getCandidateLabel(candidate),
    candidate?.categoryName,
    candidate?.categoryDescription,
    candidate?.description,
    candidate?.durationBucket,
    candidate?.liquidityBucket,
  ]
    .map(normalizeLookupText)
    .filter(Boolean)
    .join(' ');
}

function getBooleanMetadata(candidate, key) {
  if (typeof candidate?.[key] === 'boolean') return candidate[key];
  if (candidate?.taxonomyMetadata && typeof candidate.taxonomyMetadata[key] === 'boolean')
    return candidate.taxonomyMetadata[key];
  return null;
}

function isEquity(candidate) {
  const type = getCandidateType(candidate);
  const assetClass = getCandidateAssetClass(candidate);
  return type === 'STOCK' || type.startsWith('ETF_EQ') || assetClass === 'equity' || assetClass === 'equities';
}

function isCommodity(candidate) {
  const type = getCandidateType(candidate);
  const assetClass = getCandidateAssetClass(candidate);
  return type === 'ETC' || type.startsWith('ETF_CM') || assetClass === 'commodity' || assetClass === 'commodities';
}

function isBroadCommodity(candidate) {
  const type = getCandidateType(candidate);
  const text = getCandidateText(candidate);
  return (
    type.startsWith('ETF_CM') ||
    getCandidateCategory(candidate) === 'CM_BROAD_OPT' ||
    (isCommodity(candidate) && /\bbroad\b|\bdiversified\b|\bcommodity\b|\bcommodities\b/.test(text))
  );
}

function isCashLike(candidate) {
  const type = getCandidateType(candidate);
  const assetClass = getCandidateAssetClass(candidate);
  const text = getCandidateText(candidate);
  return (
    type.startsWith('ETF_MM') ||
    assetClass === 'cash' ||
    CASH_CATEGORY_IDS.has(getCandidateCategory(candidate)) ||
    /\bmoney market\b|\bcash\b|\bliquidit|\bliquidity\b|\bovernight\b/.test(text)
  );
}

function isBond(candidate) {
  const type = getCandidateType(candidate);
  const assetClass = getCandidateAssetClass(candidate);
  return type === 'BOND' || type.startsWith('ETF_BD') || assetClass === 'bond' || assetClass === 'bonds';
}

function isShortDefensiveBond(candidate) {
  if (!isBond(candidate)) return false;

  const text = getCandidateText(candidate);
  const riskLabel = getCandidateRiskLabel(candidate);
  const riskBucket = getCandidateRiskBucket(candidate);
  const lowRisk =
    riskLabel === 'low' || riskLabel === 'very low' || riskLabel === 'very_low' || riskBucket === null || riskBucket <= 2;
  const durationLooksShort =
    /\bultra\s?short\b|\bshort\b|\bsupershort\b|\b0-1\b|\b0-3\b|\b1-3\b|\btreasury bill\b|\bt-bill\b/.test(text);
  const governmentOrCashLike = /\bgov\b|\bgovernment\b|\btreasury\b|\bsovereign\b|\bultrashort\b|\bultra short\b/.test(text);

  return (
    SHORT_BOND_CATEGORY_IDS.has(getCandidateCategory(candidate)) || (lowRisk && durationLooksShort && governmentOrCashLike)
  );
}

function isTilt(candidate) {
  return getCandidateRole(candidate) === 'tilt';
}

function isSatellite(candidate) {
  return getCandidateRole(candidate) === 'satellite';
}

function isHighRisk(candidate) {
  const riskLabel = getCandidateRiskLabel(candidate);
  const riskBucket = getCandidateRiskBucket(candidate);
  return (
    riskLabel === 'high' ||
    riskLabel === 'very_high' ||
    riskLabel === 'very high' ||
    (riskBucket !== null && riskBucket >= 4)
  );
}

function isAllowedInstrument(candidate, portfolioInput) {
  return isInstrumentAllowedByPreference(getCandidateType(candidate), getInstrumentPreference(portfolioInput));
}

function isVeryShortHorizon(portfolioInput) {
  const bucket = normalizeLookupText(portfolioInput?.horizonBucket).replace(/[^a-z0-9]+/g, '_');
  return bucket === 'lt_12m' || bucket === 'less_than_12m' || bucket === 'meno_di_12_mesi';
}

function isCapitalProtectionObjective(portfolioInput) {
  const objective = normalizeLookupText(portfolioInput?.objective);
  return (
    objective === 'capital_protection' ||
    objective === 'capital_preservation' ||
    objective.includes('preserve capital') ||
    objective.includes('capital preservation') ||
    objective.includes('protezione capitale') ||
    objective.includes('conservazione capitale') ||
    objective.includes('difesa capitale') ||
    objective.includes('stabilita capitale')
  );
}

function isCapitalProtectionRiskUsage(portfolioInput) {
  const riskUsage = normalizeLookupText(portfolioInput?.riskUsage).replace(/[^a-z0-9]+/g, '_');
  return riskUsage === 'capital_protection';
}

function isMoreDefensiveRiskUsage(portfolioInput) {
  const riskUsage = normalizeLookupText(portfolioInput?.riskUsage).replace(/[^a-z0-9]+/g, '_');
  return riskUsage === 'more_defensive';
}

function isMinWeightFeasible(candidate) {
  const minimumWeight = getCandidateMinimumWeight(candidate);
  if (minimumWeight === null) return true;
  return Math.ceil(minimumWeight) <= 100;
}

function isVeryShortHorizonSuitable(candidate) {
  const allowedForShortHorizon = getBooleanMetadata(candidate, 'allowedForShortHorizon');
  if (allowedForShortHorizon !== null) return allowedForShortHorizon;
  if (isCashLike(candidate)) return true;
  if (isShortDefensiveBond(candidate)) return true;
  return false;
}

// Design note:
// questa funzione non deve essere aggiornata ogni volta che viene aggiunta
// una nuova categoryId alla tassonomia.
// Le nuove categorie dovrebbero essere classificate correttamente tramite
// assetClass/ac, k, role, risk, x e metadata tassonomici.
// categoryId va usato solo come fallback o per eccezioni temporanee.
//
// Questi campi sono importanti, ma non devono diventare hard exclusion qui:
// - incomeNeed
// - yieldPreference
// - baseCurrency/currencyHedge, salvo l'invariante tecnica che vieta hedge
//   espliciti verso una valuta diversa dalla valuta base
// - geos
// - allocation
// - periodicFrequency
// - periodicAmount
// - note
//
// Motivo:
// income/yield influenzano scoring, preferenza distributing/accumulating,
// warning e narrativa.
// valuta/cambio influenzano scoring e warning FX.
// geos sono tilt soft.
// allocation manuale e' preferenza forte ma non hard constraint assoluto.
// periodicAmount/frequency influenzano fattibilita/scoring.
// note richiede logica semantica separata.
function getCandidateExclusionReason(candidate, context = {}) {
  const portfolioInput = context?.portfolioInput || {};
  const riskProfileResult = context?.riskProfileResult || {};
  const constructionLimits = getConstructionLimits(riskProfileResult);
  const maxEquityPct = Number(constructionLimits.maxEquityPct);
  const maxCommoditiesPct = Number(constructionLimits.maxCommoditiesPct);

  // portfolioInput.instruments:
  // questa e' una regola tecnica sul veicolo scelto dal cliente.
  // Se il cliente ha scelto ETF/ETC + obbligazioni singole,
  // strumenti come STOCK o FUND_* non devono arrivare al prompt.
  // Non e' una scelta di asset allocation: e' un vincolo sul tipo di strumento.
  if (!isAllowedInstrument(candidate, portfolioInput)) {
    return 'instrument_not_allowed';
  }

  // Il prompt deve contenere soltanto strumenti realmente prezzati e
  // acquistabili. L'assenza di p/mw indica che symbol, prezzo o conversione FX
  // non sono stati risolti dal loader eseguibile.
  if (!hasExecutablePriceAndWeight(candidate)) {
    return 'candidate_not_executable';
  }

  // La proposal validation rifiuta sempre un prodotto coperto verso una
  // valuta diversa dalla valuta base, indipendentemente dalla preferenza FX.
  // Lasciarlo nella shortlist consentirebbe quindi soltanto output destinati
  // a fallire. Le esposizioni estere non coperte restano invece preferenze
  // soft e continuano a essere gestite da ranking e warning.
  if (isHedgedToThirdCurrency(candidate, portfolioInput)) {
    return 'third_currency_hedge_incompatible';
  }

  // Una quota che assorbe oltre il 100% del capitale non e acquistabile.
  // Il confronto con il cap specifico avviene dopo la classificazione, nel
  // resolver canonico della concentration policy.
  if (!isMinWeightFeasible(candidate)) {
    return 'minimum_whole_share_weight_exceeds_total_capital';
  }

  // riskProfileResult.constructionPolicy.limits.maxEquityPct:
  // il profilo rischio e' gia stato calcolato altrove e qui e' solo un ceiling.
  // Se il limite azionario e' zero, qualunque equity e' incompatibile.
  // Non e' scoring: nessun peso equity sarebbe legalmente selezionabile.
  if (Number.isFinite(maxEquityPct) && maxEquityPct <= 0 && isEquity(candidate)) {
    return 'risk_profile_excludes_equity';
  }

  // riskProfileResult.constructionPolicy.limits.maxCommoditiesPct:
  // se il profilo vieta commodities, ETF_CM/ETC/asset class commodities non
  // devono arrivare al prompt. Non e' ottimizzazione: e' rispetto di hard cap.
  if (Number.isFinite(maxCommoditiesPct) && maxCommoditiesPct <= 0 && isCommodity(candidate)) {
    return 'risk_profile_excludes_commodities';
  }

  // portfolioInput.horizonBucket / horizonYears:
  // sotto 12 mesi il portafoglio deve essere tecnicamente difensivo.
  // Qui non facciamo duration optimization: evitiamo solo strumenti chiaramente
  // non coerenti con un orizzonte brevissimo.
  // CASH_MMF_CORE, CASH_ULTRASHORT_OPT e BD_GOV_SHORT_CORE sono fallback
  // temporanei finche' la tassonomia non espone metadata piu espliciti come
  // durationBucket/liquidityBucket/allowedForShortHorizon.
  if (isVeryShortHorizon(portfolioInput) && !isUserDirectedAllEquityOverride(portfolioInput)) {
    if (isEquity(candidate)) return 'short_horizon_excludes_equity';
    if (isCommodity(candidate)) return 'short_horizon_excludes_commodities';
    if (isTilt(candidate)) return 'short_horizon_excludes_tilt';
    if (!isVeryShortHorizonSuitable(candidate)) return 'short_horizon_excludes_non_defensive_asset';
  }

  // portfolioInput.objective:
  // protezione capitale significa che l'obiettivo specifico di questo portafoglio
  // e' stabilita/conservazione, non massimizzazione rendimento.
  // Anche se il risk profile consente una quota azionaria massima,
  // il profilo e' un ceiling, non un target.
  // Per questo equity puo' essere esclusa dal candidate set.
  if (isCapitalProtectionObjective(portfolioInput) && !isUserDirectedAllEquityOverride(portfolioInput)) {
    if (isEquity(candidate)) return 'capital_protection_excludes_equity';
    if (isBroadCommodity(candidate)) return 'capital_protection_excludes_broad_commodities';
  }

  // portfolioInput.riskUsage = capital_protection:
  // questa scelta indica che il cliente vuole usare il rischio in modalita'
  // protezione capitale. Escludiamo quindi strumenti accessori, satellite
  // e high risk. Non assegniamo pesi: togliamo solo candidati incompatibili.
  if (isCapitalProtectionRiskUsage(portfolioInput)) {
    if (isEquity(candidate)) return 'risk_usage_capital_protection_excludes_equity';
    if (isBroadCommodity(candidate)) return 'risk_usage_capital_protection_excludes_broad_commodities';
    if (isSatellite(candidate)) return 'risk_usage_capital_protection_excludes_satellite';
    if (isHighRisk(candidate)) return 'risk_usage_capital_protection_excludes_high_risk';
  }

  // portfolioInput.riskUsage = more_defensive:
  // more_defensive non significa zero equity.
  // Equity core a rischio medio puo' restare nel set; vengono esclusi solo
  // strumenti satellite o high risk per evitare accessori chiaramente incoerenti.
  if (isMoreDefensiveRiskUsage(portfolioInput)) {
    if (isSatellite(candidate)) return 'risk_usage_more_defensive_excludes_satellite';
    if (isHighRisk(candidate)) return 'risk_usage_more_defensive_excludes_high_risk';
  }

  // taxonomy/category/role:
  // role=bet o categoryId temporaneamente marcate come speculative sono
  // incompatibili con il candidate set di creazione standard.
  // categoryId e' usato qui solo come eccezione/fallback temporaneo.
  if (getCandidateRole(candidate) === 'bet' || ALWAYS_EXCLUDED_CATEGORY_IDS.has(getCandidateCategory(candidate))) {
    return 'taxonomy_excludes_speculative_asset';
  }

  return null;
}

function applyCandidateExclusions(candidates, context = {}) {
  const kept = [];
  const excluded = [];

  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const reason = getCandidateExclusionReason(candidate, context);

    if (reason) {
      excluded.push({
        isin: candidate?.isin || candidate?.i,
        label: candidate?.label || candidate?.l,
        categoryId: candidate?.categoryId || candidate?.cat,
        type: candidate?.k,
        reason,
      });
      continue;
    }

    kept.push(candidate);
  }

  return {
    candidates: kept,
    excluded,
  };
}

function countCandidateExclusions(excluded) {
  const counts = Object.fromEntries(CANDIDATE_EXCLUSION_REASONS.map((reason) => [reason, 0]));
  (Array.isArray(excluded) ? excluded : []).forEach((item) => {
    const reason = item?.reason;
    counts[reason] = Number(counts[reason] || 0) + 1;
  });
  return counts;
}

function isDisabledAsset(asset) {
  return (
    asset?.enabled === false ||
    asset?.disabled === true ||
    asset?.deprecated === true ||
    asset?.isDeprecated === true ||
    asset?.status === 'disabled' ||
    asset?.status === 'deprecated'
  );
}

function getAssetIsin(asset) {
  return normalizeImportedIsin(asset?.isin || asset?._id || asset?.i);
}

function getMembershipIsin(membership) {
  return normalizeImportedIsin(membership?.isin || membership?.assetId || membership?.assetIsin);
}

function getCategoryId(category) {
  return normalizeText(category?.id || category?._id || category?.categoryId);
}

function getCategoryName(category) {
  return normalizeText(category?.name || category?.label || category?.categoryName);
}

function getCategoryDescription(category) {
  return normalizeText(category?.description_en || category?.description || category?.description_it);
}

function normalizeTextArray(value) {
  if (!Array.isArray(value)) return [];
  return value.map(normalizeText).filter(Boolean);
}

function addCategoryGroupInfo(map, categoryId, { groupId, blockId }) {
  const id = normalizeText(categoryId);
  if (!id) return;
  const current = map.get(id) || { groupIds: new Set(), blockIds: new Set() };
  const normalizedGroupId = normalizeText(groupId);
  const normalizedBlockId = normalizeText(blockId);
  if (normalizedGroupId) current.groupIds.add(normalizedGroupId);
  if (normalizedBlockId) current.blockIds.add(normalizedBlockId);
  map.set(id, current);
}

function addCategoryIdsToGroupInfo(map, categoryIds, info) {
  normalizeTextArray(categoryIds).forEach((categoryId) => addCategoryGroupInfo(map, categoryId, info));
}

function getTaxonomyGroups(taxonomy) {
  if (Array.isArray(taxonomy?.groups)) return taxonomy.groups;
  if (taxonomy?.groups && typeof taxonomy.groups === 'object') {
    return Object.entries(taxonomy.groups).map(([id, value]) => ({
      id,
      ...(value && typeof value === 'object' ? value : {}),
    }));
  }
  return [];
}

function buildTaxonomyGroupIndex(taxonomy) {
  const index = new Map();
  let categories = [];
  if (Array.isArray(taxonomy?.categories)) categories = taxonomy.categories;
  else if (Array.isArray(taxonomy)) categories = taxonomy;

  categories.forEach((category) => {
    const categoryId = getCategoryId(category);
    normalizeTextArray(category?.groups || category?.groupIds).forEach((groupId) =>
      addCategoryGroupInfo(index, categoryId, { groupId })
    );
    addCategoryGroupInfo(index, categoryId, {
      groupId: category?.groupId,
      blockId: category?.blockId,
    });
    normalizeTextArray(category?.blockIds).forEach((blockId) => addCategoryGroupInfo(index, categoryId, { blockId }));
  });

  getTaxonomyGroups(taxonomy).forEach((group) => {
    const groupId = normalizeText(group?.id || group?._id || group?.name);
    addCategoryIdsToGroupInfo(index, group?.categories || group?.categoryIds, { groupId });
    const blocks = [
      ...(Array.isArray(group?.blocks) ? group.blocks : []),
      ...(Array.isArray(group?.alternatives) ? group.alternatives : []),
    ];
    blocks.forEach((block) => {
      const blockId = normalizeText(block?.id || block?._id || block?.name);
      addCategoryIdsToGroupInfo(index, block?.categories || block?.categoryIds, { groupId, blockId });
    });
  });

  return index;
}

function getAssetPrice(asset, pricesByIsin, isin) {
  const priceInfo = pricesByIsin instanceof Map ? pricesByIsin.get(isin) : pricesByIsin?.[isin];
  return Number(priceInfo?.p ?? priceInfo?.price ?? asset?.p ?? asset?.price);
}

function getAssetMinimumWeight(asset, pricesByIsin, isin, price, amount) {
  const priceInfo = pricesByIsin instanceof Map ? pricesByIsin.get(isin) : pricesByIsin?.[isin];
  const explicitMw = Number(
    priceInfo?.mwRaw ??
      priceInfo?.minimumWeightRawPct ??
      priceInfo?.mw ??
      priceInfo?.minimumWeight ??
      asset?.mwRaw ??
      asset?.minimumWeightRawPct ??
      asset?.mw ??
      asset?.minimumWeight
  );
  if (Number.isFinite(explicitMw) && explicitMw > 0) return explicitMw;

  return calculateMinimumWholeShareWeight({ oneShareBase: price, budget: amount }).rawPct ?? undefined;
}

function initialExcludedStats() {
  return {
    disabledMembership: 0,
    disabledAsset: 0,
    missingAsset: 0,
    missingCategory: 0,
    missingIsin: 0,
    missingKind: 0,
    missingLabel: 0,
    missingRiskBucket: 0,
    missingRank: 0,
    invalidIsin: 0,
    instrumentNotAllowed: 0,
    impossibleWholeShare: 0,
    excludedRoleBet: 0,
    duplicate: 0,
    other: 0,
    ...Object.fromEntries(CANDIDATE_EXCLUSION_REASONS.map((reason) => [reason, 0])),
  };
}

function increment(stats, reason) {
  const current = Number(stats[reason] || 0);
  Object.assign(stats, { [reason]: current + 1 });
}

function joinUniverseRows({ universeAssets, universeMemberships, taxonomy, pricesByIsin, amount }) {
  const assets = Array.isArray(universeAssets) ? universeAssets : [];
  const memberships = Array.isArray(universeMemberships) ? universeMemberships : [];
  let categories = [];
  if (Array.isArray(taxonomy?.categories)) categories = taxonomy.categories;
  else if (Array.isArray(taxonomy)) categories = taxonomy;
  const assetByIsin = new Map(assets.map((asset) => [getAssetIsin(asset), asset]).filter(([isin]) => isin));
  const categoryById = new Map(categories.map((category) => [getCategoryId(category), category]).filter(([id]) => id));
  const categoryGroupIndex = buildTaxonomyGroupIndex(taxonomy);
  const excludedByReason = initialExcludedStats();
  const excluded = [];
  const enrichedAssets = [];
  const seenIsins = new Set();
  const membershipIndex = buildMembershipMetadataIndex(memberships.filter((membership) => membership?.enabled === true));

  function excludeSourceRow(reason, { membership, asset, isin, categoryId } = {}) {
    increment(excludedByReason, reason);
    excluded.push({
      stage: 'source_integrity',
      reason,
      isin: isin || getMembershipIsin(membership) || getAssetIsin(asset) || null,
      label: normalizeText(asset?.l || asset?.label || asset?.name) || null,
      categoryId: categoryId || normalizeText(membership?.categoryId) || null,
    });
  }

  memberships.forEach((membership) => {
    if (membership?.enabled !== true) {
      excludeSourceRow('disabledMembership', { membership });
      return;
    }

    const isin = getMembershipIsin(membership);
    const ambiguousMembership = membershipIndex.ambiguousIsins.has(isin);
    const uniqueMembership = membershipIndex.uniqueByIsin.get(isin);
    const categoryId = ambiguousMembership ? '' : normalizeText(uniqueMembership?.categoryId || membership?.categoryId);
    const asset = assetByIsin.get(isin);
    const category = categoryById.get(categoryId);

    if (!asset) {
      excludeSourceRow('missingAsset', { membership, isin, categoryId });
      return;
    }
    if (!category && !ambiguousMembership) {
      excludeSourceRow('missingCategory', { membership, asset, isin, categoryId });
      return;
    }
    if (seenIsins.has(isin)) {
      excludeSourceRow('duplicate', { membership, asset, isin, categoryId });
      return;
    }

    const kind = normalizeKind(asset?.k);
    const label = normalizeText(asset?.l || asset?.label || asset?.name);
    const riskBucket = Number(asset?.x);
    const rank = ambiguousMembership ? null : Number(uniqueMembership?.rank ?? membership?.rank);

    if (!isin) {
      excludeSourceRow('missingIsin', { membership, asset, categoryId });
      return;
    }
    if (!hasValidIsinCheckDigit(isin)) {
      excludeSourceRow('invalidIsin', { membership, asset, isin, categoryId });
      return;
    }
    if (!kind) {
      excludeSourceRow('missingKind', { membership, asset, isin, categoryId });
      return;
    }
    if (!label) {
      excludeSourceRow('missingLabel', { membership, asset, isin, categoryId });
      return;
    }
    if (!Number.isFinite(riskBucket)) {
      excludeSourceRow('missingRiskBucket', { membership, asset, isin, categoryId });
      return;
    }
    if (!categoryId && !ambiguousMembership) {
      excludeSourceRow('missingCategory', { membership, asset, isin, categoryId });
      return;
    }
    if (!Number.isFinite(rank) && !ambiguousMembership) {
      excludeSourceRow('missingRank', { membership, asset, isin, categoryId });
      return;
    }
    if (isDisabledAsset(asset)) {
      excludeSourceRow('disabledAsset', { membership, asset, isin, categoryId });
      return;
    }

    const price = getAssetPrice(asset, pricesByIsin, isin);
    const minimumWeight = getAssetMinimumWeight(asset, pricesByIsin, isin, price, amount);
    const categoryGroupInfo = categoryGroupIndex.get(categoryId);

    seenIsins.add(isin);
    enrichedAssets.push({
      isin,
      k: kind,
      label,
      description: normalizeText(asset?.d || asset?.description),
      searchableTerms: Array.isArray(asset?.searchableTerms) ? asset.searchableTerms.map(normalizeText).filter(Boolean) : [],
      preferenceThemeIds: Array.isArray(asset?.preferenceThemeIds)
        ? asset.preferenceThemeIds.map(normalizeText).filter(Boolean)
        : [],
      x: riskBucket,
      yield: asset?.yield || asset?.y || null,
      quoteCurrency: normalizeText(asset?.quoteCurrency || asset?.qc).toUpperCase() || null,
      hedged: asset?.hedged === true || asset?.h === true,
      hedgeTo: normalizeText(asset?.hedgeTo || asset?.ht).toUpperCase() || null,
      provider: normalizeText(asset?.provider),
      categoryId,
      categoryName: category ? getCategoryName(category) : '',
      assetClass: normalizeText(category?.assetClass),
      role: ambiguousMembership ? '' : normalizeText(category?.role || 'optional').toLowerCase(),
      groupIds: categoryGroupInfo ? Array.from(categoryGroupInfo.groupIds) : [],
      blockIds: categoryGroupInfo ? Array.from(categoryGroupInfo.blockIds) : [],
      categoryDescription: getCategoryDescription(category),
      durationBucket: normalizeText(category?.durationBucket),
      liquidityBucket: normalizeText(category?.liquidityBucket),
      riskBucket: normalizeText(category?.riskBucket),
      allowedForCapitalProtection:
        typeof category?.allowedForCapitalProtection === 'boolean' ? category.allowedForCapitalProtection : undefined,
      allowedForShortHorizon:
        typeof category?.allowedForShortHorizon === 'boolean' ? category.allowedForShortHorizon : undefined,
      membershipRank: rank,
      membershipRiskLabel: ambiguousMembership ? '' : normalizeText(membership?.riskLabel || membership?.risk),
      membershipAmbiguous: ambiguousMembership,
      annualFundCostPct:
        asset?.fundMetrics?.annualCostPct != null && Number.isFinite(Number(asset.fundMetrics.annualCostPct))
          ? Number(asset.fundMetrics.annualCostPct)
          : null,
      price: roundNumber(price),
      minimumWeight,
    });
  });

  return {
    enrichedAssets,
    excluded,
    excludedByReason,
    originalAssetsCount: assets.length,
    membershipsCount: memberships.length,
    ambiguousMembershipIsins: Array.from(membershipIndex.ambiguousIsins).sort(),
  };
}

function isEquityCandidate(candidate) {
  return isEquity(candidate);
}

function isBondCandidate(candidate) {
  return isBond(candidate);
}

function isCashCandidate(candidate) {
  return isCashLike(candidate);
}

function scoreCandidate(candidate, portfolioInput = {}) {
  let score = 0;
  const preferencePriority = candidate?.preferencePriority;
  if (preferencePriority) score -= 10000 + Number(preferencePriority.score || 0);

  if (candidate.role === 'optional') score += 8;
  else if (candidate.role === 'tilt') score += 16;
  else if (candidate.role === 'satellite') score += 35;
  else if (candidate.role !== 'core') score += 12;

  const rankSource = candidate.contextualRank ?? candidate.membershipRank;
  const rank = rankSource === null || rankSource === undefined ? Number.NaN : Number(rankSource);
  score += Number.isFinite(rank) ? Math.max(0, rank - 1) * 2 : 50;

  const riskBucket = Number(candidate.x);
  score += Number.isFinite(riskBucket) ? Math.max(0, riskBucket - 1) * 4 : 20;

  const mw = Number(candidate.minimumWeight);
  if (Number.isFinite(mw)) score += Math.min(8, mw / 2);

  const objective = normalizeText(portfolioInput?.objective);
  const horizonBucket = getHorizonBucket(portfolioInput);
  const defensiveRequest =
    objective === 'capital_preservation' || objective === 'cash_parking' || horizonBucket === 'lt_12m';
  if (defensiveRequest) {
    if (isCashCandidate(candidate)) score -= 14;
    else if (isBondCandidate(candidate) && SHORT_BOND_CATEGORY_IDS.has(candidate.categoryId)) score -= 10;
    else if (isBondCandidate(candidate)) score -= 3;
    else if (isEquityCandidate(candidate)) score += 16;
  } else if (objective === 'long_term_growth' && isEquityCandidate(candidate)) {
    score -= 4;
  }

  return score;
}

function compareCandidates(a, b, portfolioInput) {
  const scoreDelta = scoreCandidate(a, portfolioInput) - scoreCandidate(b, portfolioInput);
  if (scoreDelta !== 0) return scoreDelta;
  const leftRankSource = a.contextualRank ?? a.membershipRank;
  const rightRankSource = b.contextualRank ?? b.membershipRank;
  const leftRank = leftRankSource === null || leftRankSource === undefined ? Number.NaN : Number(leftRankSource);
  const rightRank = rightRankSource === null || rightRankSource === undefined ? Number.NaN : Number(rightRankSource);
  if (Number.isFinite(leftRank) !== Number.isFinite(rightRank)) return Number.isFinite(leftRank) ? -1 : 1;
  const rankDelta = leftRank - rightRank;
  if (Number.isFinite(rankDelta) && rankDelta !== 0) return rankDelta;
  return a.isin.localeCompare(b.isin);
}

function enrichUniverseAssets({ universeAssets, universeMemberships, taxonomy, pricesByIsin, amount }) {
  return joinUniverseRows({ universeAssets, universeMemberships, taxonomy, pricesByIsin, amount });
}

function getCategoryCandidateCap(categoryId, portfolioInput) {
  const configuredCategoryCap = CATEGORY_CAPS[categoryId] || DEFAULT_CATEGORY_CAP;
  return isVeryShortCapitalProtectionInput(portfolioInput) ? Math.min(configuredCategoryCap, 2) : configuredCategoryCap;
}

function applyCategoryCaps(candidates, portfolioInput, { preserveOrder = false } = {}) {
  const rows = [...(Array.isArray(candidates) ? candidates : [])];
  const sorted = preserveOrder ? rows : rows.sort((a, b) => compareCandidates(a, b, portfolioInput));
  const categoryCounts = {};
  const selected = [];

  sorted.forEach((candidate) => {
    const { categoryId } = candidate;
    if (!categoryId) {
      selected.push(candidate);
      return;
    }
    const categoryCap = getCategoryCandidateCap(categoryId, portfolioInput);
    if ((categoryCounts[categoryId] || 0) >= categoryCap) return;
    categoryCounts[categoryId] = (categoryCounts[categoryId] || 0) + 1;
    selected.push(candidate);
  });

  return selected;
}

function applyOverlapPolicy(candidates, portfolioInput, { preserveOrder = false } = {}) {
  const rows = [...(Array.isArray(candidates) ? candidates : [])];
  const sorted = preserveOrder ? rows : rows.sort((a, b) => compareCandidates(a, b, portfolioInput));
  const groupCounts = {};
  const blockCounts = {};
  const selected = [];

  sorted.forEach((candidate) => {
    const groupIds = Array.isArray(candidate.groupIds) ? candidate.groupIds : [];
    const blockIds = Array.isArray(candidate.blockIds) ? candidate.blockIds : [];
    const exceedsGroupLimit = groupIds.some((groupId) => (groupCounts[groupId] || 0) >= 6);
    const exceedsBlockLimit = blockIds.some((blockId) => (blockCounts[blockId] || 0) >= 2);
    if (exceedsGroupLimit || exceedsBlockLimit) return;

    groupIds.forEach((groupId) => {
      groupCounts[groupId] = (groupCounts[groupId] || 0) + 1;
    });
    blockIds.forEach((blockId) => {
      blockCounts[blockId] = (blockCounts[blockId] || 0) + 1;
    });
    selected.push(candidate);
  });

  return selected;
}

function summarizeCandidateForAudit(candidate, extra = {}) {
  return {
    isin: candidate?.isin || candidate?.i || null,
    label: candidate?.label || candidate?.l || candidate?.name || null,
    categoryId: candidate?.categoryId || candidate?.cat || null,
    assetClass: candidate?.assetClass || candidate?.ac || null,
    role: candidate?.role || null,
    rank: Number.isFinite(Number(candidate?.membershipRank ?? candidate?.rank))
      ? Number(candidate?.membershipRank ?? candidate?.rank)
      : null,
    contextualRank: Number.isFinite(Number(candidate?.contextualRank)) ? Number(candidate.contextualRank) : null,
    ...extra,
  };
}

function buildPreferencePriorityAudit({
  sourceCandidates,
  eligibleCandidates,
  portfolioInput,
  excluded,
  priorityIndex,
} = {}) {
  const preferenceTags = Array.isArray(portfolioInput?.preferenceTags) ? portfolioInput.preferenceTags : [];
  const eligibleIsins = new Set((Array.isArray(eligibleCandidates) ? eligibleCandidates : []).map((row) => row?.isin));
  const excludedByIsin = new Map((Array.isArray(excluded) ? excluded : []).map((row) => [row?.isin, row]));
  const detected = (Array.isArray(sourceCandidates) ? sourceCandidates : []).flatMap((candidate) => {
    const isin = candidate?.isin || candidate?.i;
    const match = priorityIndex?.matchesByIsin?.get(isin);
    if (!match) return [];
    const eligible = eligibleIsins.has(isin);
    return [
      summarizeCandidateForAudit(candidate, {
        matchType: match.matchType,
        matchedTags: match.matchedTags,
        requestedContextualRank: 1,
        contextualRank: eligible ? 1 : null,
        eligible,
        exclusionReason: excludedByIsin.get(isin)?.reason || null,
      }),
    ];
  });

  return {
    applied: detected.some((row) => row.eligible),
    preferenceTags,
    resolutionMode: priorityIndex?.matchType || null,
    rule: 'Match each explicit preference only against canonical preferenceThemeIds. Eligible matches receive contextual rank 1; localized labels and free notes never affect candidate selection.',
    detectedCount: detected.length,
    eligibleCount: detected.filter((row) => row.eligible).length,
    detected,
  };
}

function getRemovedCandidatesForAudit(before, after, stage, reason) {
  const keptIsins = new Set((Array.isArray(after) ? after : []).map((candidate) => candidate?.isin || candidate?.i));
  return (Array.isArray(before) ? before : [])
    .filter((candidate) => !keptIsins.has(candidate?.isin || candidate?.i))
    .map((candidate) => summarizeCandidateForAudit(candidate, { stage, reason }));
}

function preserveArchitectureAfterCompression(selectedCandidates, candidatePool, { architecture, candidateLimit } = {}) {
  const selected = [...(Array.isArray(selectedCandidates) ? selectedCandidates : [])];
  const pool = Array.isArray(candidatePool) ? candidatePool : [];
  const requirements = getArchitectureCategoryRequirements(architecture);
  const backfilled = [];
  const displaced = [];

  for (const requirement of requirements) {
    if (selected.some((candidate) => requirement.includes(getCandidateCategory(candidate)))) continue;
    const candidate = pool.find(
      (row) =>
        requirement.includes(getCandidateCategory(row)) &&
        !selected.some((selectedRow) => (selectedRow?.isin || selectedRow?.i) === (row?.isin || row?.i))
    );
    if (!candidate) continue;

    if (selected.length >= candidateLimit) {
      const requirementsAlreadySatisfied = requirements.filter(
        (architectureRequirement) =>
          architectureRequirement === requirement ||
          selected.some((row) => architectureRequirement.includes(getCandidateCategory(row)))
      );
      const removableIndex = [...selected]
        .map((row, index) => ({ row, index }))
        .reverse()
        .find(({ row, index }) => {
          if (isCashLike(row) && selected.filter(isCashLike).length <= 1) return false;
          const without = selected.filter((_, selectedIndex) => selectedIndex !== index);
          const withRequiredCandidate = [...without, candidate];
          return requirementsAlreadySatisfied.every((architectureRequirement) =>
            withRequiredCandidate.some((item) => architectureRequirement.includes(getCandidateCategory(item)))
          );
        })?.index;
      if (!Number.isInteger(removableIndex)) continue;
      const [removed] = selected.splice(removableIndex, 1);
      displaced.push(
        summarizeCandidateForAudit(removed, {
          stage: 'architecture_backfill',
          reason: 'displaced_to_preserve_selected_architecture',
        })
      );
    }

    selected.push(candidate);
    backfilled.push(
      summarizeCandidateForAudit(candidate, {
        stage: 'architecture_backfill',
        reason: 'restored_after_compression_to_preserve_selected_architecture',
      })
    );
  }

  const finalIsins = new Set(selected.map((candidate) => candidate?.isin || candidate?.i));
  const candidates = pool.filter((candidate) => finalIsins.has(candidate?.isin || candidate?.i));
  return {
    candidates,
    feasible: architectureIsExecutable(candidates, architecture),
    backfilled,
    displaced,
  };
}

function limitCandidates(candidates, portfolioInput, candidateLimits, { preserveOrder = false } = {}) {
  const limit = getCandidateLimit(candidateLimits);
  const rows = [...(Array.isArray(candidates) ? candidates : [])];
  return (preserveOrder ? rows : rows.sort((a, b) => compareCandidates(a, b, portfolioInput))).slice(0, limit);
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

function collectProtectedCandidateIsins(existingHoldings, requestedChanges) {
  const protectedIsins = new Set();
  const add = (value) => {
    const isin = normalizeImportedIsin(value && typeof value === 'object' ? value.isin || value.i : value);
    if (isin) protectedIsins.add(isin);
  };
  const addAll = (values) => {
    (Array.isArray(values) ? values : []).forEach(add);
  };
  const changes = requestedChanges && typeof requestedChanges === 'object' ? requestedChanges : {};

  addAll(existingHoldings);
  addAll(changes.keepIsins);
  addAll(changes.addIsins);
  addAll(changes.addHoldings);
  (Array.isArray(changes.isinConstraints) ? changes.isinConstraints : []).forEach((constraint) => {
    const action = normalizeText(constraint?.action).toLowerCase();
    if (action === 'keep' || action === 'add') add(constraint);
  });
  return protectedIsins;
}

function getDefensiveCurrencyPreference(portfolioInput) {
  const baseCurrency = normalizeText(portfolioInput?.baseCurrency).toUpperCase();
  const mode = normalizeCurrencyHedgeMode(portfolioInput?.currencyHedge);
  if (
    !/^[A-Z]{3}$/.test(baseCurrency) ||
    (mode !== CURRENCY_HEDGE_MODES.REDUCE_FX_RISK && mode !== CURRENCY_HEDGE_MODES.BONDS_ONLY)
  )
    return null;
  return { baseCurrency, mode };
}

function isCurrencyCompatibleDefensiveCandidate(candidate, baseCurrency) {
  if (!isBondCandidate(candidate) && !isCashCandidate(candidate)) return false;

  const hedged = candidate?.h === true || candidate?.hedged === true;
  const hedgeTo = normalizeText(candidate?.ht || candidate?.hedgeTo).toUpperCase();
  const quoteCurrency = normalizeText(candidate?.qc || candidate?.quoteCurrency).toUpperCase();
  return (hedged && hedgeTo === baseCurrency) || (!hedged && quoteCurrency === baseCurrency);
}

function collectCurrencyCompatibleDefensiveCoverage(candidatePool, portfolioInput) {
  const preference = getDefensiveCurrencyPreference(portfolioInput);
  if (!preference) {
    return {
      applied: false,
      baseCurrency: null,
      mode: null,
      categoryCount: 0,
      candidates: [],
      isins: new Set(),
    };
  }

  const bestByCategory = new Map();
  (Array.isArray(candidatePool) ? candidatePool : []).forEach((candidate) => {
    const categoryId = getCandidateCategory(candidate);
    if (
      !DEFENSIVE_CURRENCY_COVERAGE_CATEGORY_IDS.has(categoryId) ||
      !isCurrencyCompatibleDefensiveCandidate(candidate, preference.baseCurrency)
    )
      return;

    const current = bestByCategory.get(categoryId);
    if (!current || compareCandidates(candidate, current, portfolioInput) < 0) {
      bestByCategory.set(categoryId, candidate);
    }
  });

  const candidates = Array.from(bestByCategory.values());
  return {
    applied: candidates.length > 0,
    baseCurrency: preference.baseCurrency,
    mode: preference.mode,
    categoryCount: candidates.length,
    candidates,
    isins: new Set(candidates.map((candidate) => normalizeImportedIsin(candidate?.isin || candidate?.i))),
  };
}

function buildCompactCandidateCompressionRows(promptUniverse, taxonomy) {
  const candidates = getPromptUniverseCandidates(promptUniverse);
  let categories = [];
  if (Array.isArray(taxonomy?.categories)) categories = taxonomy.categories;
  else if (Array.isArray(taxonomy)) categories = taxonomy;
  const categoryById = new Map(categories.map((category) => [getCategoryId(category), category]));
  const taxonomyGroupIndex = buildTaxonomyGroupIndex(taxonomy);

  return candidates.map((candidate) => {
    const categoryId = getCandidateCategory(candidate);
    const category = categoryById.get(categoryId) || null;
    const groupInfo = taxonomyGroupIndex.get(categoryId);
    return {
      ...candidate,
      isin: normalizeImportedIsin(candidate?.i || candidate?.isin),
      label: getCandidateLabel(candidate),
      categoryId,
      assetClass: normalizeText(candidate?.ac || candidate?.assetClass || category?.assetClass),
      role: normalizeText(candidate?.role || category?.role),
      membershipRank: Number.isFinite(Number(candidate?.rank ?? candidate?.membershipRank))
        ? Number(candidate?.rank ?? candidate?.membershipRank)
        : null,
      groupIds: groupInfo ? Array.from(groupInfo.groupIds) : [],
      blockIds: groupInfo ? Array.from(groupInfo.blockIds) : [],
    };
  });
}

function restoreProtectedCandidatesAfterCompression(
  selectedCandidates,
  candidatePool,
  {
    protectedIsins,
    candidateLimit,
    architecture,
    stage = 'protected_candidate_backfill',
    restoreReason = 'restored_existing_or_requested_candidate',
    displacementReason = 'displaced_to_preserve_existing_or_requested_candidate',
  } = {}
) {
  const selected = [...(Array.isArray(selectedCandidates) ? selectedCandidates : [])];
  const pool = Array.isArray(candidatePool) ? candidatePool : [];
  const protectedSet = protectedIsins instanceof Set ? protectedIsins : new Set();
  const restored = [];
  const displaced = [];
  const unresolved = [];

  for (const candidate of pool) {
    const isin = normalizeImportedIsin(candidate?.isin || candidate?.i);
    if (!protectedSet.has(isin) || selected.some((row) => normalizeImportedIsin(row?.isin || row?.i) === isin)) {
      continue;
    }

    if (selected.length >= candidateLimit) {
      const removableIndex = [...selected]
        .map((row, index) => ({ row, index }))
        .reverse()
        .find(({ row, index }) => {
          const selectedIsin = normalizeImportedIsin(row?.isin || row?.i);
          if (protectedSet.has(selectedIsin)) return false;
          const replacement = [...selected.filter((_, selectedIndex) => selectedIndex !== index), candidate];
          return architectureIsExecutable(replacement, architecture);
        })?.index;
      if (!Number.isInteger(removableIndex)) {
        unresolved.push(isin);
        continue;
      }
      const [removed] = selected.splice(removableIndex, 1);
      displaced.push(
        summarizeCandidateForAudit(removed, {
          stage,
          reason: displacementReason,
        })
      );
    }

    selected.push(candidate);
    restored.push(
      summarizeCandidateForAudit(candidate, {
        stage,
        reason: restoreReason,
      })
    );
  }

  const finalIsins = new Set(selected.map((candidate) => normalizeImportedIsin(candidate?.isin || candidate?.i)));
  return {
    candidates: pool.filter((candidate) => finalIsins.has(normalizeImportedIsin(candidate?.isin || candidate?.i))),
    restored,
    displaced,
    unresolved,
  };
}

function finalizeCompactCandidateUniverseForPromptV1({
  promptUniverse,
  taxonomy,
  portfolioInput,
  existingHoldings,
  requestedChanges,
  candidateLimits,
} = {}) {
  const candidateLimit = getCandidateLimit(candidateLimits);
  const sourceRows = buildCompactCandidateCompressionRows(promptUniverse, taxonomy);
  const thirdCurrencyHedgeExcluded = sourceRows.filter((candidate) => isHedgedToThirdCurrency(candidate, portfolioInput));
  const currencyCompatibleRows = sourceRows.filter((candidate) => !isHedgedToThirdCurrency(candidate, portfolioInput));
  const protectedIsins = collectProtectedCandidateIsins(existingHoldings, requestedChanges);
  const globallyOrderedRows = [...currencyCompatibleRows].sort((left, right) => {
    const leftProtected = protectedIsins.has(normalizeImportedIsin(left?.isin || left?.i));
    const rightProtected = protectedIsins.has(normalizeImportedIsin(right?.isin || right?.i));
    if (leftProtected !== rightProtected) return leftProtected ? -1 : 1;
    return compareCandidates(left, right, portfolioInput);
  });
  // Mixing category preferences with cross-category scores in one comparator
  // creates ordering cycles. Rank globally first, then reorder each category's slots.
  const orderedRows = getPromptUniverseCandidates(
    reorderCandidatesWithinCategorySlots({
      promptUniverse: globallyOrderedRows,
      portfolioInput,
      existingHoldings,
      requestedChanges,
    })
  );
  const shouldCompress = currencyCompatibleRows.length > candidateLimit;
  const afterCategoryCaps = shouldCompress
    ? applyCategoryCaps(orderedRows, portfolioInput, { preserveOrder: true })
    : orderedRows;
  const afterOverlapPolicy = shouldCompress
    ? applyOverlapPolicy(afterCategoryCaps, portfolioInput, { preserveOrder: true })
    : afterCategoryCaps;
  const afterCandidateLimit = limitCandidates(
    afterOverlapPolicy,
    portfolioInput,
    { maxCandidates: candidateLimit },
    { preserveOrder: true }
  );
  const architecture = normalizeText(promptUniverse?.architecture) || 'none';
  const architectureCapacity = preserveArchitectureAfterCompression(afterCandidateLimit, orderedRows, {
    architecture,
    candidateLimit,
  });
  const protectedCapacity = restoreProtectedCandidatesAfterCompression(architectureCapacity.candidates, orderedRows, {
    protectedIsins,
    candidateLimit,
    architecture,
  });
  const defensiveCoverage = collectCurrencyCompatibleDefensiveCoverage(orderedRows, portfolioInput);
  const defensiveCapacity = restoreProtectedCandidatesAfterCompression(protectedCapacity.candidates, orderedRows, {
    protectedIsins: new Set([...protectedIsins, ...defensiveCoverage.isins]),
    candidateLimit,
    architecture,
    stage: 'currency_defensive_backfill',
    restoreReason: 'restored_currency_compatible_defensive_candidate',
    displacementReason: 'displaced_to_preserve_currency_compatible_defensive_candidate',
  });
  const originalByIsin = new Map(
    getPromptUniverseCandidates(promptUniverse).map((candidate) => [
      normalizeImportedIsin(candidate?.i || candidate?.isin),
      candidate,
    ])
  );
  const candidates = defensiveCapacity.candidates.map((candidate) => {
    const original = originalByIsin.get(normalizeImportedIsin(candidate?.isin || candidate?.i)) || candidate;
    return {
      ...original,
      ...(original?.ac || !candidate.assetClass ? {} : { ac: candidate.assetClass }),
      ...(original?.role || !candidate.role ? {} : { role: candidate.role }),
    };
  });
  const eligibleProtectedIsins = Array.from(protectedIsins).filter((isin) =>
    orderedRows.some((candidate) => normalizeImportedIsin(candidate?.isin || candidate?.i) === isin)
  );
  const finalCandidateIsins = new Set(candidates.map((candidate) => normalizeImportedIsin(candidate?.i || candidate?.isin)));

  return {
    promptUniverse: withPromptUniverseCandidates(promptUniverse, candidates),
    review: {
      applied: shouldCompress,
      filterVersion: FILTER_AUDIT_VERSION,
      candidateLimit,
      beforeCount: sourceRows.length,
      afterCurrencyCompatibilityCount: currencyCompatibleRows.length,
      afterCategoryCapsCount: afterCategoryCaps.length,
      afterOverlapPolicyCount: afterOverlapPolicy.length,
      afterCandidateLimitCount: afterCandidateLimit.length,
      finalCandidateCount: candidates.length,
      architecture,
      architectureFeasible: architectureIsExecutable(protectedCapacity.candidates, architecture),
      currencyCompatibility: {
        applied: thirdCurrencyHedgeExcluded.length > 0,
        baseCurrency: normalizeText(portfolioInput?.baseCurrency).toUpperCase() || null,
        excluded: thirdCurrencyHedgeExcluded.map((candidate) =>
          summarizeCandidateForAudit(candidate, {
            stage: 'hard_eligibility',
            reason: 'third_currency_hedge_incompatible',
          })
        ),
      },
      architectureBackfill: {
        added: architectureCapacity.backfilled,
        displaced: architectureCapacity.displaced,
      },
      protectedCandidateBackfill: {
        requestedCount: eligibleProtectedIsins.length,
        requestedIsins: eligibleProtectedIsins,
        retainedIsins: eligibleProtectedIsins.filter((isin) => finalCandidateIsins.has(isin)),
        restored: protectedCapacity.restored,
        displaced: protectedCapacity.displaced,
        unresolved: protectedCapacity.unresolved,
      },
      currencyDefensiveBackfill: {
        applied: defensiveCoverage.applied,
        baseCurrency: defensiveCoverage.baseCurrency,
        mode: defensiveCoverage.mode,
        categoryCount: defensiveCoverage.categoryCount,
        requestedIsins: Array.from(defensiveCoverage.isins),
        retainedIsins: Array.from(defensiveCoverage.isins).filter((isin) => finalCandidateIsins.has(isin)),
        restored: defensiveCapacity.restored,
        displaced: defensiveCapacity.displaced,
        unresolved: defensiveCapacity.unresolved,
      },
    },
  };
}

function buildCompactCandidate(asset) {
  const effectiveRankSource = asset.contextualRank ?? asset.membershipRank;
  const effectiveRank =
    effectiveRankSource === null || effectiveRankSource === undefined || effectiveRankSource === ''
      ? Number.NaN
      : Number(effectiveRankSource);
  return {
    i: asset.isin,
    k: asset.k,
    l: asset.label,
    ac: asset.assetClass || undefined,
    ...(asset.categoryId ? { cat: asset.categoryId } : {}),
    role: asset.role,
    ...(Number.isFinite(effectiveRank) ? { rank: effectiveRank } : {}),
    risk: asset.membershipRiskLabel || undefined,
    x: asset.x,
    y: asset.yield || undefined,
    qc: asset.quoteCurrency || undefined,
    h: asset.hedged,
    ht: asset.hedgeTo || undefined,
    p: asset.price,
    mw: Number.isFinite(Number(asset.minimumWeight)) ? Math.ceil(Number(asset.minimumWeight)) : asset.minimumWeight,
    ...(asset.annualFundCostPct != null && Number.isFinite(Number(asset.annualFundCostPct))
      ? { fee: roundNumber(asset.annualFundCostPct) }
      : {}),
    ...(Number.isFinite(Number(asset.cap)) ? { cap: Number(asset.cap) } : {}),
    ...(asset.budgetGroup ? { budgetGroup: asset.budgetGroup } : {}),
  };
}

function buildSelectionSummary(candidates, debug = {}) {
  const rows = Array.isArray(candidates) ? candidates : [];
  const hasCore = rows.some((row) => row.role === 'core');
  const hasOptionalOrTilt = rows.some((row) => row.role === 'optional' || row.role === 'tilt');
  const overlapReduced =
    Number(debug.afterCategoryCapsCount || 0) < Number(debug.afterTechnicalEligibilityCount || 0) ||
    Number(debug.afterOverlapPolicyCount || 0) < Number(debug.afterCategoryCapsCount || 0);
  const detailLines = [];

  if (hasCore) detailLines.push('- Usa preferibilmente strumenti core come base.');
  if (hasOptionalOrTilt) detailLines.push('- Usa optional/tilt solo come complemento.');
  detailLines.push('- Evita duplicazioni tra strumenti molto simili o appartenenti allo stesso blocco economico.');
  if (overlapReduced)
    detailLines.push('- Il server ha ridotto candidati ridondanti tramite cap di categoria e overlap leggero.');

  return `SELEZIONE UNIVERSO

L'universo candidato e' stato filtrato e ordinato lato server.
Sono stati privilegiati strumenti reali, eseguibili e coerenti con richiesta, tassonomia, orizzonte, strumenti ammessi e fattibilita a quote intere.
Le esclusioni tecniche e le esclusioni chiaramente incompatibili con richiesta/orizzonte sono state gestite prima del prompt.

${detailLines.join('\n')}`;
}

function buildCandidateUniverseSelectionSummary({ selectedCandidates, debug }) {
  return buildSelectionSummary(selectedCandidates, debug);
}

function buildCandidateUniverseForPromptV1({
  universeAssets,
  universeMemberships,
  taxonomy,
  portfolioInput,
  riskProfileResult,
  pricesByIsin,
  amount,
  candidateLimits,
} = {}) {
  const joined = enrichUniverseAssets({ universeAssets, universeMemberships, taxonomy, pricesByIsin, amount });
  const excludedByReason = { ...joined.excludedByReason };
  let categoriesCount = 0;
  if (Array.isArray(taxonomy?.categories)) categoriesCount = taxonomy.categories.length;
  else if (Array.isArray(taxonomy)) categoriesCount = taxonomy.length;
  const enabledMembershipsCount = (Array.isArray(universeMemberships) ? universeMemberships : []).filter(
    (membership) => membership?.enabled === true
  ).length;

  const afterHardFilters = joined.enrichedAssets;
  const candidateExclusionResult = applyCandidateExclusions(afterHardFilters, {
    riskProfileResult,
    portfolioInput,
    taxonomy,
  });
  const candidateExclusionCounts = countCandidateExclusions(candidateExclusionResult.excluded);
  Object.entries(candidateExclusionCounts).forEach(([reason, count]) => {
    if (count > 0) excludedByReason[reason] = Number(excludedByReason[reason] || 0) + count;
  });
  const preferencePriorityResolution = applyContextualPreferencePriorities(
    candidateExclusionResult.candidates,
    portfolioInput,
    {
      resolutionCandidates: afterHardFilters,
    }
  );
  const afterCandidateExclusions = preferencePriorityResolution.candidates;
  const preferencePriorityAudit = buildPreferencePriorityAudit({
    sourceCandidates: afterHardFilters,
    eligibleCandidates: afterCandidateExclusions,
    portfolioInput,
    excluded: candidateExclusionResult.excluded,
    priorityIndex: preferencePriorityResolution.priorityIndex,
  });
  const baselineOrdered = [...afterCandidateExclusions].sort((left, right) =>
    compareCandidates(left, right, portfolioInput)
  );
  const intraCategoryOrdered = reorderCandidatesWithinCategorySlots({
    promptUniverse: baselineOrdered,
    portfolioInput,
    preferencePrioritiesByIsin: preferencePriorityResolution.priorityIndex.matchesByIsin,
  });
  const selectedEnriched = intraCategoryOrdered;
  const candidates = selectedEnriched.map(buildCompactCandidate);
  const baseHoldingRange = getPortfolioHoldingRangeForInput(portfolioInput || { amount });
  const effectiveHoldingRange = getEffectivePortfolioHoldingRangeForInput(portfolioInput || { amount }, {
    riskProfileResult,
  });
  const debugForSummary = {
    excludedByReason,
    afterTechnicalEligibilityCount: afterCandidateExclusions.length,
    afterCategoryCapsCount: selectedEnriched.length,
    afterOverlapPolicyCount: selectedEnriched.length,
  };
  const selectionSummary = buildCandidateUniverseSelectionSummary({
    selectedCandidates: candidates,
    debug: debugForSummary,
  });
  const stats = {
    assetsCount: joined.originalAssetsCount,
    membershipsCount: joined.membershipsCount,
    categoriesCount,
    enabledMembershipsCount,
    joinedCount: joined.enrichedAssets.length,
    afterHardFiltersCount: afterHardFilters.length,
    candidateExclusionsApplied: true,
    excludedCount: candidateExclusionResult.excluded.length,
    afterCandidateExclusionsCount: afterCandidateExclusions.length,
    afterInstrumentFilterCount: afterCandidateExclusions.length,
    afterTechnicalEligibilityCount: afterCandidateExclusions.length,
    afterCategoryCapsCount: selectedEnriched.length,
    afterOverlapPolicyCount: selectedEnriched.length,
    finalCandidateCount: candidates.length,
    candidateLimit: getCandidateLimit(candidateLimits),
    softFiltersDeferred: true,
    holdingRange: baseHoldingRange.schemaLabel,
    baseHoldingRange: baseHoldingRange.schemaLabel,
    effectiveHoldingRange: effectiveHoldingRange.schemaLabel,
    ambiguousMembershipCount: joined.ambiguousMembershipIsins.length,
    ambiguousMembershipIsins: joined.ambiguousMembershipIsins,
    excludedByReason,
  };

  return {
    candidates,
    enrichedCandidates: selectedEnriched,
    selectionSummary,
    stats,
    filterAudit: {
      version: FILTER_AUDIT_VERSION,
      rules: {
        sourceIntegrity: 'Keep only enabled, active, complete and checksum-valid catalog rows.',
        hardEligibility:
          'Exclude only explicit instrument conflicts, non-executable candidates, third-currency hedges, impossible whole-share weights, hard profile ceilings and clearly incompatible safety contexts.',
        preferencePriority:
          'Resolve explicit themes only through canonical preferenceThemeIds; promote eligible matches to contextual rank 1 without bypassing source integrity or hard eligibility.',
        architecture:
          'Apply equity architecture before shortlist reduction while preserving explicit preference-tag targets for concentration validation.',
        categoryCompression:
          'Compress repeated category alternatives only when the broad eligible set exceeds the prompt limit.',
        overlapCompression:
          'Compress repeated taxonomy groups/blocks only when the broad eligible set exceeds the prompt limit.',
        candidateLimit: 'Apply the final prompt candidate limit only after architecture and compression.',
        architectureBackfill:
          'Restore only candidates required by the selected equity architecture when compression would otherwise make it unusable.',
      },
      stages: {
        sourceIntegrity: {
          beforeCount: Array.isArray(universeMemberships) ? universeMemberships.length : 0,
          afterCount: joined.enrichedAssets.length,
          excludedByReason: { ...joined.excludedByReason },
          excluded: Array.isArray(joined.excluded) ? joined.excluded : [],
        },
        hardEligibility: {
          beforeCount: afterHardFilters.length,
          afterCount: selectedEnriched.length,
          excluded: candidateExclusionResult.excluded.map((row) => ({ ...row, stage: 'hard_eligibility' })),
        },
        preferencePriority: preferencePriorityAudit,
      },
    },
  };
}

function finalizeCandidateUniverseForPromptV1({
  candidateUniverse,
  shapedPromptUniverse,
  shapingReview,
  portfolioInput,
  candidateLimits,
} = {}) {
  const source = candidateUniverse && typeof candidateUniverse === 'object' ? candidateUniverse : {};
  const shaped = shapedPromptUniverse && typeof shapedPromptUniverse === 'object' ? shapedPromptUniverse : source;
  const candidateLimit = getCandidateLimit(candidateLimits || { maxCandidates: source?.stats?.candidateLimit });
  const enrichedPool = Array.isArray(source.enrichedCandidates) ? source.enrichedCandidates : [];
  const enrichedByIsin = new Map(enrichedPool.map((candidate) => [candidate.isin, candidate]));
  const shapedCompact = Array.isArray(shaped.candidates) ? shaped.candidates : [];
  const architectureCandidates = shapedCompact
    .map((candidate) => ({ ...(enrichedByIsin.get(candidate?.i || candidate?.isin) || {}), ...candidate }))
    .filter(Boolean);
  const removedAfterShaping = getRemovedCandidatesForAudit(
    enrichedPool,
    architectureCandidates,
    'equity_architecture',
    'removed_by_equity_architecture'
  );
  const concentrationRemovalByIsin = new Map(
    (Array.isArray(shapingReview?.removedCandidates) ? shapingReview.removedCandidates : []).map((row) => [
      normalizeText(row?.isin).toUpperCase(),
      row,
    ])
  );
  const concentrationRemoved = removedAfterShaping
    .filter((row) => concentrationRemovalByIsin.has(normalizeText(row.isin).toUpperCase()))
    .map((row) => {
      const removal = concentrationRemovalByIsin.get(normalizeText(row.isin).toUpperCase());
      return {
        ...row,
        stage: 'concentration_policy',
        reason: removal?.reason || 'removed_by_concentration_policy',
        ...(removal?.policy ? { policy: removal.policy } : {}),
      };
    });
  const concentrationRemovedIsins = new Set(concentrationRemoved.map((row) => row.isin));
  const architectureRemoved = removedAfterShaping
    .filter((row) => !concentrationRemovedIsins.has(row.isin))
    .map((row) => {
      const policyRemoval = shapingReview?.equityArchitecturePolicyReview?.removed?.find(
        (candidate) => normalizeText(candidate?.isin).toUpperCase() === normalizeText(row.isin).toUpperCase()
      );
      return policyRemoval?.reason ? { ...row, reason: policyRemoval.reason } : row;
    });

  const shouldCompress = architectureCandidates.length > candidateLimit;
  const afterCategoryCaps = shouldCompress
    ? applyCategoryCaps(architectureCandidates, portfolioInput, { preserveOrder: true })
    : architectureCandidates;
  const categoryRemoved = getRemovedCandidatesForAudit(
    architectureCandidates,
    afterCategoryCaps,
    'category_compression',
    'category_candidate_cap'
  ).map((row) => ({ ...row, categoryCap: getCategoryCandidateCap(row.categoryId, portfolioInput) }));
  const afterOverlapPolicy = shouldCompress
    ? applyOverlapPolicy(afterCategoryCaps, portfolioInput, { preserveOrder: true })
    : afterCategoryCaps;
  const overlapRemoved = getRemovedCandidatesForAudit(
    afterCategoryCaps,
    afterOverlapPolicy,
    'overlap_compression',
    'taxonomy_group_or_block_cap'
  ).map((row) => {
    const candidate = architectureCandidates.find((item) => item.isin === row.isin);
    return {
      ...row,
      groupIds: Array.isArray(candidate?.groupIds) ? candidate.groupIds : [],
      blockIds: Array.isArray(candidate?.blockIds) ? candidate.blockIds : [],
    };
  });
  const afterCandidateLimit = limitCandidates(
    afterOverlapPolicy,
    portfolioInput,
    { maxCandidates: candidateLimit },
    {
      preserveOrder: true,
    }
  );
  const limitRemoved = getRemovedCandidatesForAudit(
    afterOverlapPolicy,
    afterCandidateLimit,
    'candidate_limit',
    'outside_final_candidate_limit'
  ).map((row) => ({
    ...row,
    candidateLimit,
    orderedPosition: afterOverlapPolicy.findIndex((candidate) => candidate.isin === row.isin) + 1,
  }));
  const architecture =
    shaped.architecture ||
    shapingReview?.concentrationPolicy?.architecture ||
    shapingReview?.equityArchitecturePolicyReview?.selectedArchitecture ||
    'none';
  const architectureCapacity = preserveArchitectureAfterCompression(afterCandidateLimit, architectureCandidates, {
    architecture,
    candidateLimit,
  });
  const selectedEnriched = architectureCapacity.candidates;
  const candidates = selectedEnriched.map(buildCompactCandidate);
  const baseStats = source.stats && typeof source.stats === 'object' ? source.stats : {};
  const stats = {
    ...baseStats,
    architectureInputCount: enrichedPool.length,
    afterArchitectureCount: architectureCandidates.length,
    afterCategoryCapsCount: afterCategoryCaps.length,
    afterOverlapPolicyCount: afterOverlapPolicy.length,
    afterCandidateLimitCount: afterCandidateLimit.length,
    finalCandidateCount: candidates.length,
    candidateLimit,
    softFiltersDeferred: false,
    selectedArchitecture: architecture,
    architectureFeasibleAfterCompression: architectureCapacity.feasible,
  };
  const selectionSummary = buildCandidateUniverseSelectionSummary({
    selectedCandidates: candidates,
    debug: stats,
  });
  const baseAudit = source.filterAudit && typeof source.filterAudit === 'object' ? source.filterAudit : {};
  const preferencePriorityBase = baseAudit?.stages?.preferencePriority || {};
  const finalCandidateIsins = new Set(candidates.map((candidate) => candidate.i));
  const preferencePriorityDetected = Array.isArray(preferencePriorityBase.detected) ? preferencePriorityBase.detected : [];
  const preferencePriorityRemovedByStage = [
    ...architectureRemoved,
    ...concentrationRemoved,
    ...categoryRemoved,
    ...overlapRemoved,
    ...limitRemoved,
    ...architectureCapacity.displaced,
  ];
  const preferencePriorityRemovalByIsin = new Map(preferencePriorityRemovedByStage.map((row) => [row.isin, row]));
  const preferencePriorityFinal = preferencePriorityDetected.filter((row) => finalCandidateIsins.has(row.isin));
  const preferencePriorityExcluded = preferencePriorityDetected
    .filter((row) => !finalCandidateIsins.has(row.isin))
    .map((row) => ({
      ...row,
      finalStage: preferencePriorityRemovalByIsin.get(row.isin)?.stage || (row.eligible ? 'unknown' : 'hard_eligibility'),
      finalReason:
        preferencePriorityRemovalByIsin.get(row.isin)?.reason || row.exclusionReason || 'not_in_final_candidate_universe',
    }));

  return {
    ...shaped,
    candidates,
    enrichedCandidates: selectedEnriched,
    selectionSummary,
    stats,
    filterAudit: {
      ...baseAudit,
      version: FILTER_AUDIT_VERSION,
      finalCandidateIsins: Array.from(finalCandidateIsins),
      stages: {
        ...(baseAudit.stages || {}),
        preferencePriority: {
          ...preferencePriorityBase,
          finalCount: preferencePriorityFinal.length,
          final: preferencePriorityFinal,
          excluded: preferencePriorityExcluded,
        },
        equityArchitecture: {
          beforeCount: enrichedPool.length,
          afterCount: enrichedPool.length - architectureRemoved.length,
          selectedArchitecture: shapingReview?.equityArchitecturePolicyReview?.selectedArchitecture || null,
          reason: shapingReview?.reason || null,
          excluded: architectureRemoved,
          policyReview: shapingReview?.equityArchitecturePolicyReview || null,
        },
        concentrationPolicy: {
          beforeCount: enrichedPool.length - architectureRemoved.length,
          afterCount: architectureCandidates.length,
          excluded: concentrationRemoved,
        },
        categoryCompression: {
          applied: shouldCompress,
          beforeCount: architectureCandidates.length,
          afterCount: afterCategoryCaps.length,
          excluded: categoryRemoved,
        },
        overlapCompression: {
          applied: shouldCompress,
          beforeCount: afterCategoryCaps.length,
          afterCount: afterOverlapPolicy.length,
          excluded: overlapRemoved,
        },
        candidateLimit: {
          limit: candidateLimit,
          beforeCount: afterOverlapPolicy.length,
          afterCount: afterCandidateLimit.length,
          excluded: limitRemoved,
        },
        architectureBackfill: {
          architecture,
          feasible: architectureCapacity.feasible,
          added: architectureCapacity.backfilled,
          displaced: architectureCapacity.displaced,
        },
      },
    },
    architecture,
    architectureRequirements: getArchitectureCategoryRequirements(architecture),
    architectureFeasible: architectureCapacity.feasible,
  };
}

async function loadCandidateUniverseSourceData(db, { setId, taxonomyId } = {}) {
  if (!db) throw new Error('MongoDB db is required');

  const membershipQuery = {
    ...(setId ? { setId } : {}),
    ...(taxonomyId ? { taxonomyId } : {}),
  };
  const universeMemberships = await db.collection('universe_memberships').find(membershipQuery).toArray();
  const isins = [...new Set(universeMemberships.map(getMembershipIsin).filter(Boolean))];
  const universeAssets = isins.length
    ? await db
        .collection('universe_assets')
        .find({ $or: [{ _id: { $in: isins } }, { isin: { $in: isins } }] })
        .toArray()
    : [];
  const taxonomy = (await findUniverseTaxonomy(db, taxonomyId, { projection: { categories: 1, groups: 1 } })) || {
    categories: [],
  };

  return {
    universeAssets,
    universeMemberships,
    taxonomy,
  };
}

function logCandidateUniverseV1(requestLogger, traceId, stats) {
  if (!requestLogger || typeof requestLogger.info !== 'function') return;
  requestLogger.info('[%s] candidateUniverseDebug %s', traceId || 'portfolio', JSON.stringify(stats || {}));
}

module.exports = {
  applyCategoryCaps,
  applyCandidateExclusions,
  applyOverlapPolicy,
  buildCandidateUniverseForPromptV1,
  buildCandidateUniverseSelectionSummary,
  buildCompactCandidate,
  buildSelectionSummary,
  enrichUniverseAssets,
  finalizeCompactCandidateUniverseForPromptV1,
  finalizeCandidateUniverseForPromptV1,
  getPromptUniverseCandidates,
  getCandidateExclusionReason,
  loadCandidateUniverseSourceData,
  logCandidateUniverseV1,
  scoreCandidate,
};
