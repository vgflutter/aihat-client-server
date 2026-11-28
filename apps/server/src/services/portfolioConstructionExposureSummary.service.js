const { getCategoryConstructionMeta } = require('./categoryConstructionMeta.service');
const { inferEquityExposure } = require('./equityArchitecturePolicy.service');
const { buildPortfolioWeightPctReader } = require('../utils/portfolioWeightScale');

function normalizeText(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function normalizeLookup(value) {
  return normalizeText(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeIsin(value) {
  return normalizeText(value).toUpperCase();
}

function normalizeCategoryId(value) {
  return normalizeText(value).toUpperCase();
}

function getPromptUniverseRows(promptUniverse) {
  if (Array.isArray(promptUniverse)) return promptUniverse;
  if (Array.isArray(promptUniverse?.candidates)) return promptUniverse.candidates;
  return [];
}

function makeUniverseByIsin(promptUniverse) {
  const map = new Map();
  getPromptUniverseRows(promptUniverse).forEach((row) => {
    const isin = normalizeIsin(row?.i || row?.isin);
    if (isin) map.set(isin, row);
  });
  return map;
}

function toArray(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (value instanceof Set) return Array.from(value);
  return [value];
}

function normalizeIsinSet(...values) {
  const set = new Set();
  values.flatMap(toArray).forEach((value) => {
    const isin = typeof value === 'object' && value !== null ? normalizeIsin(value.isin || value.i) : normalizeIsin(value);
    if (isin) set.add(isin);
  });
  return set;
}

function buildRequestedChangeSets(requestedChanges) {
  const changes = requestedChanges && typeof requestedChanges === 'object' ? requestedChanges : {};
  const keepIsins = normalizeIsinSet(changes.keepIsins);
  const addIsins = normalizeIsinSet(changes.addIsins);
  const excludeIsins = normalizeIsinSet(changes.excludeIsins);
  const reduceIsins = normalizeIsinSet(changes.reduceIsins);
  const replaceIsins = normalizeIsinSet(changes.replaceIsins);
  const addHoldings = [];

  const constraints = Array.isArray(changes.isinConstraints) ? changes.isinConstraints : [];
  constraints.forEach((item) => {
    const action = normalizeLookup(item?.action);
    const isin = normalizeIsin(item?.isin || item?.i);
    if (!isin) return;

    if (action === 'keep') keepIsins.add(isin);
    if (action === 'add') {
      addIsins.add(isin);
      addHoldings.push(item);
    }
    if (action === 'exclude' || action === 'remove' || action === 'avoid') excludeIsins.add(isin);
    if (action === 'reduce') reduceIsins.add(isin);
    if (action === 'replace') replaceIsins.add(isin);
  });

  toArray(changes.addHoldings).forEach((item) => {
    const isin = normalizeIsin(item?.isin || item?.i);
    if (isin) {
      addIsins.add(isin);
      addHoldings.push(item);
    }
  });

  return {
    keepIsins,
    addIsins,
    excludeIsins,
    reduceIsins,
    replaceIsins,
    addHoldings,
  };
}

function getHoldingIsin(holding) {
  return normalizeIsin(holding?.isin || holding?.i);
}

function getHoldingName(holding, universeItem, fallbackIsin) {
  return (
    normalizeText(holding?.name) ||
    normalizeText(holding?.assetName) ||
    normalizeText(holding?.instrumentName) ||
    normalizeText(holding?.label) ||
    normalizeText(holding?.l) ||
    normalizeText(universeItem?.l) ||
    normalizeText(universeItem?.label) ||
    normalizeText(universeItem?.name) ||
    fallbackIsin ||
    null
  );
}

function getHoldingCategory(holding, universeItem) {
  return normalizeCategoryId(
    holding?.categoryId ||
      holding?.category ||
      holding?.taxonomyCategory ||
      holding?.cat ||
      universeItem?.cat ||
      universeItem?.categoryId ||
      universeItem?.category
  );
}

function getHoldingKind(holding, universeItem) {
  return normalizeText(
    holding?.type || holding?.instrumentType || holding?.k || universeItem?.k || universeItem?.type
  ).toUpperCase();
}

function getHoldingAssetClass(holding, universeItem, meta) {
  return normalizeLookup(
    holding?.assetClass || holding?.ac || universeItem?.ac || universeItem?.assetClass || meta?.assetClass
  );
}

function isEquity({ category, meta, kind, assetClass }) {
  return (
    meta?.assetClass === 'equity' ||
    assetClass === 'equity' ||
    assetClass === 'equities' ||
    assetClass === 'stock' ||
    assetClass === 'stocks' ||
    kind === 'STOCK' ||
    kind.startsWith('ETF_EQ') ||
    category.startsWith('EQ_') ||
    meta?.equityArchitectureRole === 'single_stock'
  );
}

function getEquityArchitectureRole({ meta, kind }) {
  if (meta?.equityArchitectureRole) return meta.equityArchitectureRole;
  if (kind === 'STOCK') return 'single_stock';
  return null;
}

function getConstructionRole({ meta }) {
  return meta?.constructionRole || null;
}

function buildSyntheticAddHoldings(changeSets, universeByIsin, existingIsins) {
  const byIsin = new Map();
  changeSets.addHoldings.forEach((item) => {
    const isin = normalizeIsin(item?.isin || item?.i);
    if (isin) byIsin.set(isin, item);
  });

  return Array.from(changeSets.addIsins)
    .filter((isin) => !existingIsins.has(isin))
    .map((isin) => {
      const source = byIsin.get(isin) || {};
      const universeItem = universeByIsin.get(isin) || {};
      return {
        ...universeItem,
        ...source,
        isin,
        providerResolved: source.providerResolved === true || universeItem.providerResolved === true,
        __syntheticRequestedAdd: true,
      };
    });
}

function getHoldingSource({ providerResolved, requestedAdd, isSyntheticRequestedAdd, isin }) {
  if (providerResolved) return 'provider_resolved';
  if (requestedAdd || isSyntheticRequestedAdd) return 'user_requested_add';
  if (isin) return 'baseline';
  return 'unknown';
}

function resolveUniverseBoolean({ holdingValue, universeValue, fallback }) {
  if (typeof holdingValue === 'boolean') return holdingValue;
  if (typeof universeValue === 'boolean') return universeValue;
  return fallback;
}

function normalizeHolding(holding, { universeByIsin, changeSets, readWeightPct }) {
  const isin = getHoldingIsin(holding);
  const universeItem = isin ? universeByIsin.get(isin) || null : null;
  const category = getHoldingCategory(holding, universeItem);
  const meta = getCategoryConstructionMeta(category);
  const kind = getHoldingKind(holding, universeItem);
  const assetClass = getHoldingAssetClass(holding, universeItem, meta);
  const equity = isEquity({ category, meta, kind, assetClass });
  const equityRow = {
    i: isin,
    isin,
    l: getHoldingName(holding, universeItem, isin),
    k: kind,
    ac: assetClass,
    cat: category,
  };
  const exposure = equity ? inferEquityExposure(equityRow) : { exposureType: null, exposureKey: null };
  const inPromptUniverse = Boolean(universeItem);
  const providerResolved = holding?.providerResolved === true || universeItem?.providerResolved === true;
  const requestedAdd = changeSets.addIsins.has(isin);
  const source = getHoldingSource({
    providerResolved,
    requestedAdd,
    isSyntheticRequestedAdd: holding?.__syntheticRequestedAdd === true,
    isin,
  });

  return {
    isin,
    name: getHoldingName(holding, universeItem, isin),
    weightPct: readWeightPct(holding),
    assetClass: equity ? 'equity' : assetClass || null,
    category: category || null,
    inPromptUniverse,
    executable: resolveUniverseBoolean({
      holdingValue: holding?.executable,
      universeValue: universeItem?.executable,
      fallback: inPromptUniverse,
    }),
    purchasable: resolveUniverseBoolean({
      holdingValue: holding?.purchasable,
      universeValue: universeItem?.purchasable,
      fallback: inPromptUniverse,
    }),
    outOfUniverse: !inPromptUniverse,
    providerResolved,
    requestedKeep: changeSets.keepIsins.has(isin),
    requestedAdd,
    requestedExclude: changeSets.excludeIsins.has(isin),
    requestedReduce: changeSets.reduceIsins.has(isin),
    requestedReplace: changeSets.replaceIsins.has(isin),
    exposureType: exposure.exposureType,
    exposureKey: exposure.exposureKey,
    equityArchitectureRole: equity ? getEquityArchitectureRole({ meta, kind }) : null,
    constructionRole: getConstructionRole({ meta }),
    source,
  };
}

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean))].sort();
}

function buildEquityExposure(holdings) {
  const equityHoldings = holdings.filter((holding) => holding.assetClass === 'equity');
  const roles = uniqueSorted(equityHoldings.map((holding) => holding.equityArchitectureRole));
  const exposureKeys = uniqueSorted(equityHoldings.map((holding) => holding.exposureKey));
  const roleSet = new Set(roles);
  const hasGlobalCore = roleSet.has('global_core');
  const hasDevelopedCore = roleSet.has('developed_core');
  const hasEmergingCore = roleSet.has('emerging_core');
  const hasWorldExUs = roleSet.has('developed_ex_us_component');
  const hasRegionalTilt = roleSet.has('regional_tilt');
  const hasHomeBias = roleSet.has('home_bias_tilt');
  const hasReit = roleSet.has('reit_tilt');
  const hasFactorTilt = roleSet.has('factor_tilt');
  const hasSingleStock = roleSet.has('single_stock');
  const hasDevelopedPlusEmergingCore = hasDevelopedCore && hasEmergingCore;
  const hasAnyTilt = hasRegionalTilt || hasHomeBias || hasReit || hasFactorTilt || hasSingleStock;

  let architectureGuess = 'unknown';
  if (!equityHoldings.length) {
    architectureGuess = 'none';
  } else if (hasGlobalCore && (hasDevelopedCore || hasEmergingCore || hasWorldExUs || hasRegionalTilt)) {
    architectureGuess = 'mixed_overlap';
  } else if (hasGlobalCore) {
    architectureGuess = 'global_core';
  } else if (hasDevelopedPlusEmergingCore) {
    architectureGuess = 'modular_core';
  } else if (!hasDevelopedCore && !hasEmergingCore && !hasWorldExUs && hasAnyTilt) {
    architectureGuess = 'regional_only';
  }

  return {
    hasGlobalCore,
    hasDevelopedCore,
    hasEmergingCore,
    hasDevelopedPlusEmergingCore,
    hasWorldExUs,
    hasRegionalTilt,
    hasHomeBias,
    hasReit,
    hasFactorTilt,
    hasSingleStock,
    architectureGuess,
    roles,
    exposureKeys,
  };
}

function makeWarning(code, message, holdings = []) {
  return {
    code,
    message,
    isins: uniqueSorted(holdings.map((holding) => holding.isin)),
  };
}

function buildWarnings(holdings, equityExposure) {
  const warnings = [];
  const equityHoldings = holdings.filter((holding) => holding.assetClass === 'equity');
  const globalCore = equityHoldings.filter((holding) => holding.equityArchitectureRole === 'global_core');
  const developedCore = equityHoldings.filter((holding) => holding.equityArchitectureRole === 'developed_core');
  const emergingCore = equityHoldings.filter((holding) => holding.equityArchitectureRole === 'emerging_core');
  const worldExUs = equityHoldings.filter((holding) => holding.equityArchitectureRole === 'developed_ex_us_component');
  const unknownEquity = equityHoldings.filter((holding) => !holding.equityArchitectureRole);
  const outOfUniverse = holdings.filter((holding) => holding.outOfUniverse && holding.source === 'baseline');

  if (globalCore.length && (developedCore.length || emergingCore.length || equityExposure.hasRegionalTilt)) {
    warnings.push(
      makeWarning(
        'BASELINE_GLOBAL_CORE_WITH_MODULAR_EXPOSURE',
        'Baseline contains global core exposure together with modular or regional equity exposure.',
        [...globalCore, ...developedCore, ...emergingCore]
      )
    );
  }

  if (developedCore.length && worldExUs.length) {
    warnings.push(
      makeWarning(
        'BASELINE_DEVELOPED_WITH_WORLD_EX_US',
        'Baseline contains developed world exposure together with developed ex-USA exposure.',
        [...developedCore, ...worldExUs]
      )
    );
  }

  if (outOfUniverse.length) {
    warnings.push(
      makeWarning(
        'BASELINE_OUT_OF_UNIVERSE_HOLDING',
        'Baseline contains one or more holdings outside the prompt universe.',
        outOfUniverse
      )
    );
  }

  const requestedKeepOverlap = equityHoldings.filter(
    (holding) =>
      holding.requestedKeep &&
      (equityExposure.architectureGuess === 'mixed_overlap' ||
        (holding.equityArchitectureRole === 'global_core' &&
          (equityExposure.hasDevelopedCore || equityExposure.hasEmergingCore)) ||
        (holding.equityArchitectureRole === 'developed_core' && equityExposure.hasWorldExUs))
  );
  if (requestedKeepOverlap.length) {
    warnings.push(
      makeWarning(
        'BASELINE_USER_KEEP_OVERLAP',
        'User requested keeping a holding that participates in an equity overlap.',
        requestedKeepOverlap
      )
    );
  }

  const requestedAddOverlap = equityHoldings.filter(
    (holding) =>
      holding.requestedAdd &&
      (equityExposure.architectureGuess === 'mixed_overlap' ||
        (holding.equityArchitectureRole === 'global_core' &&
          (equityExposure.hasDevelopedCore || equityExposure.hasEmergingCore)) ||
        (holding.equityArchitectureRole === 'developed_core' && equityExposure.hasWorldExUs))
  );
  if (requestedAddOverlap.length) {
    warnings.push(
      makeWarning(
        'BASELINE_USER_ADD_OVERLAP',
        'User requested adding a holding that may increase equity overlap.',
        requestedAddOverlap
      )
    );
  }

  if (unknownEquity.length) {
    warnings.push(
      makeWarning(
        'BASELINE_UNKNOWN_EQUITY_EXPOSURE',
        'Baseline contains equity exposure that cannot be classified into the construction map.',
        unknownEquity
      )
    );
  }

  return warnings;
}

function buildExistingHoldingsExposureSummary({ existingHoldings, promptUniverse, requestedChanges, options = {} } = {}) {
  const universeByIsin = makeUniverseByIsin(promptUniverse);
  const changeSets = buildRequestedChangeSets(requestedChanges);
  const inputHoldings = Array.isArray(existingHoldings) ? existingHoldings : [];
  const existingIsins = new Set(inputHoldings.map(getHoldingIsin).filter(Boolean));
  const syntheticAdds =
    options.includeSyntheticAdds === false ? [] : buildSyntheticAddHoldings(changeSets, universeByIsin, existingIsins);
  const combinedHoldings = [...inputHoldings, ...syntheticAdds];
  const readWeightPct = buildPortfolioWeightPctReader(combinedHoldings, {
    fallbackKeys: ['targetWeight', 'weight'],
  });
  const holdings = combinedHoldings
    .map((holding) => normalizeHolding(holding, { universeByIsin, changeSets, readWeightPct }))
    .filter((holding) => holding.isin || holding.name);
  const equityExposure = buildEquityExposure(holdings);
  const warnings = buildWarnings(holdings, equityExposure);

  return {
    totalHoldings: holdings.length,
    matchedHoldings: holdings.filter((holding) => holding.inPromptUniverse).length,
    unmatchedHoldings: holdings.filter((holding) => !holding.inPromptUniverse).length,
    equityHoldings: holdings.filter((holding) => holding.assetClass === 'equity').length,
    nonEquityHoldings: holdings.filter((holding) => holding.assetClass !== 'equity').length,
    holdings,
    equityExposure,
    warnings,
  };
}

module.exports = {
  buildExistingHoldingsExposureSummary,
};
