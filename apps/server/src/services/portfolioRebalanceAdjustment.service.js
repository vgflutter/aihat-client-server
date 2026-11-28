/* eslint-disable no-await-in-loop, no-restricted-syntax */
const { getFxRate: defaultGetFxRate } = require('../utils/walletPerformance');
const {
  hasValidPortfolioIsinCheckDigit: hasValidIsinCheckDigit,
  hasValidPortfolioIsinShape: hasValidIsinShape,
  normalizePortfolioIsin: normalizeImportedIsin,
} = require('../utils/portfolioIsin');
const { parseFiniteNumber } = require('./portfolioAnalytics.service');
const { normalizeImportedCurrency, normalizeImportedName } = require('./portfolioImport.service');
const { getExplicitPreferenceTags } = require('./portfolioCandidatePriority.service');

/**
 * Normalizza la richiesta di rebalance/adaptation.
 * Usato da direct-suggest e suggest.
 * Non chiama AI, non salva portfolio e non modifica Mongo.
 */
function normalizeAdjustmentRequest(input) {
  const source = input && typeof input === 'object' ? input : {};
  const preferenceTagsProvided = Object.prototype.hasOwnProperty.call(source, 'preferenceTags');
  const allowedObjectives = new Set([
    'more_prudent',
    'more_growth',
    'all_equity',
    'less_fx',
    'more_bonds',
    'less_concentration',
    'other',
  ]);
  const allowedActions = new Set(['keep', 'exclude', 'add']);
  const actionAliases = {
    remove: 'exclude',
    avoid: 'exclude',
  };

  const objectives = Array.isArray(source.objectives)
    ? source.objectives
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter((item) => allowedObjectives.has(item))
        .slice(0, 4)
    : [];
  const preferenceTags = getExplicitPreferenceTags(source);
  const note = typeof source.note === 'string' ? source.note.trim().replace(/\s+/g, ' ').slice(0, 480) : '';
  const isinConstraints = Array.isArray(source.isinConstraints)
    ? source.isinConstraints
        .map((item) => {
          const rawAction = typeof item?.action === 'string' ? item.action.trim().toLowerCase() : '';
          const action = actionAliases[rawAction] || rawAction;
          const isin = normalizeImportedIsin(item?.isin);
          const amount = parseFiniteNumber(item?.amount ?? item?.budget ?? item?.targetAmount);
          const currency = normalizeImportedCurrency(item?.currency);
          const sourceName = normalizeImportedName(item?.name);
          if (!allowedActions.has(action) || !isin) return null;
          return {
            action,
            isin,
            ...(typeof amount === 'number' && amount > 0 ? { amount: Number(amount.toFixed(2)) } : {}),
            ...(currency ? { currency } : {}),
            ...(sourceName ? { name: sourceName } : {}),
            validFormat: hasValidIsinShape(isin),
            validCheckDigit: hasValidIsinCheckDigit(isin),
          };
        })
        .filter(Boolean)
        .slice(0, 30)
    : [];

  const validIsinConstraints = isinConstraints.filter((item) => item.validFormat && item.validCheckDigit);
  const invalidIsinConstraints = isinConstraints.filter((item) => !item.validFormat || !item.validCheckDigit);

  return {
    kind: 'proposal_adaptation',
    objectives,
    preferenceTags,
    preferenceTagsProvided,
    note,
    isinConstraints: validIsinConstraints,
    invalidIsinConstraints,
    hasRequest: objectives.length > 0 || preferenceTags.length > 0 || !!note || validIsinConstraints.length > 0,
  };
}

function buildAdaptationHistoryEntry(adjustmentRequest, appliedAt) {
  const request = adjustmentRequest && typeof adjustmentRequest === 'object' ? adjustmentRequest : {};
  const objectives = Array.isArray(request.objectives) ? request.objectives.filter(Boolean) : [];
  const preferenceTags = Array.isArray(request.preferenceTags) ? request.preferenceTags.filter(Boolean) : [];
  const note = typeof request.note === 'string' && request.note.trim() ? request.note.trim() : null;
  const isinConstraints = (Array.isArray(request.isinConstraints) ? request.isinConstraints : []).map((item) => ({
    action: item.action,
    isin: item.isin,
    ...(typeof item.amount === 'number' ? { amount: item.amount } : {}),
    ...(item.currency ? { currency: item.currency } : {}),
  }));

  return {
    appliedAt,
    objectives,
    preferenceTags,
    note,
    isinConstraints,
  };
}

function getGuidedAdaptationMaxEquityPct(adjustmentRequest, diagnostics) {
  if (adjustmentRequest?.hasRequest !== true) return null;
  const objectives = Array.isArray(adjustmentRequest?.objectives) ? adjustmentRequest.objectives : [];
  if (objectives.includes('more_growth') || objectives.includes('all_equity')) return null;

  const currentEquityPct = Number(diagnostics?.metrics?.assetAllocation?.equities);
  if (!Number.isFinite(currentEquityPct) || currentEquityPct < 0 || currentEquityPct > 100) return null;
  return Math.ceil(currentEquityPct);
}

/**
 * Restituisce gli ISIN richiesti in esclusione dalla variante.
 */
function getAdjustmentExcludedIsins(adjustmentRequest) {
  const constraints = Array.isArray(adjustmentRequest?.isinConstraints) ? adjustmentRequest.isinConstraints : [];
  return new Set(
    constraints
      .filter((item) => item?.action === 'exclude')
      .map((item) => normalizeImportedIsin(item?.isin))
      .filter(Boolean)
  );
}

/** Reject mutually exclusive instructions before generating a guided proposal. */
function getAdjustmentConstraintConflictIssue(adjustmentRequest) {
  const constraints = Array.isArray(adjustmentRequest?.isinConstraints) ? adjustmentRequest.isinConstraints : [];
  const actionsByIsin = new Map();
  constraints.forEach((constraint) => {
    const isin = normalizeImportedIsin(constraint?.isin);
    const action = typeof constraint?.action === 'string' ? constraint.action.trim().toLowerCase() : '';
    if (!isin || !['keep', 'add', 'exclude'].includes(action)) return;
    if (!actionsByIsin.has(isin)) actionsByIsin.set(isin, new Set());
    actionsByIsin.get(isin).add(action);
  });
  const conflictingConstraints = Array.from(actionsByIsin.entries())
    .filter(([, actions]) => actions.has('exclude') && (actions.has('keep') || actions.has('add')))
    .map(([isin, actions]) => ({ isin, actions: Array.from(actions).sort() }));
  if (!conflictingConstraints.length) return null;
  return {
    status: 400,
    payload: {
      error: 'ADAPTATION_CONSTRAINTS_CONFLICT',
      code: 'ADAPTATION_CONSTRAINTS_CONFLICT',
      message: 'An instrument cannot be excluded and also kept or added in the same request.',
      conflictingConstraints,
    },
  };
}

/**
 * Normalizza l'ISIN da righe universe compatte o estese.
 */
function getIsinFromUniverseRow(row) {
  return normalizeImportedIsin(row?.i || row?.isin);
}

/**
 * Applica i vincoli di esclusione ISIN all'universo eseguibile.
 */
function filterUniverseForAdjustmentConstraints(universe, adjustmentRequest) {
  const rows = Array.isArray(universe) ? universe : [];
  const excludedIsins = getAdjustmentExcludedIsins(adjustmentRequest);
  if (!excludedIsins.size) {
    return {
      universe: rows,
      excludedIsins: [],
      removedCount: 0,
    };
  }

  const filtered = rows.filter((row) => {
    const isin = getIsinFromUniverseRow(row);
    return !isin || !excludedIsins.has(isin);
  });

  return {
    universe: filtered,
    excludedIsins: Array.from(excludedIsins),
    removedCount: rows.length - filtered.length,
  };
}

/**
 * Trova eventuali holdings generati in violazione dei vincoli exclude.
 */
function getProposalExcludedHoldings(proposal, adjustmentRequest) {
  const excludedIsins = getAdjustmentExcludedIsins(adjustmentRequest);
  if (!excludedIsins.size) return [];

  const holdings = Array.isArray(proposal?.holdings) ? proposal.holdings : [];
  return holdings
    .map((holding) => ({
      isin: normalizeImportedIsin(holding?.isin),
      name: typeof holding?.name === 'string' ? holding.name.trim() : null,
    }))
    .filter((holding) => holding.isin && excludedIsins.has(holding.isin));
}

/**
 * Converte eventuali budget dei vincoli nella valuta base del portfolio.
 */
async function normalizeAdjustmentConstraintAmounts({ adjustmentRequest, baseCurrency, getFxRate = defaultGetFxRate } = {}) {
  const request =
    adjustmentRequest && typeof adjustmentRequest === 'object' ? adjustmentRequest : normalizeAdjustmentRequest(null);
  const normalizedBaseCurrency = normalizeImportedCurrency(baseCurrency);
  const fxCache = {};
  const constraints = [];

  for (const item of request.isinConstraints || []) {
    const amount = parseFiniteNumber(item?.amount);
    const sourceCurrency = normalizeImportedCurrency(item?.currency) || normalizedBaseCurrency;
    let amountBase = typeof amount === 'number' && amount > 0 ? Number(amount.toFixed(2)) : null;
    let fx = null;

    if (amountBase && sourceCurrency && normalizedBaseCurrency && sourceCurrency !== normalizedBaseCurrency) {
      fx = await getFxRate(sourceCurrency, normalizedBaseCurrency, fxCache);
      amountBase = Number((amountBase * fx.rate).toFixed(2));
    }

    constraints.push({
      ...item,
      ...(sourceCurrency ? { currency: sourceCurrency } : {}),
      ...(amountBase ? { amountBase } : {}),
      ...(fx
        ? {
            fx: {
              from: sourceCurrency,
              to: normalizedBaseCurrency,
              pair: fx.pair,
              rate: fx.rate,
              asOf: fx.asOf,
            },
          }
        : {}),
    });
  }

  return {
    ...request,
    isinConstraints: constraints,
  };
}

/**
 * Annota i vincoli adjustment con metadati dell'universo prompt.
 */
function annotateAdjustmentRequestWithUniverse(adjustmentRequest, universe) {
  const request =
    adjustmentRequest && typeof adjustmentRequest === 'object' ? adjustmentRequest : normalizeAdjustmentRequest(null);
  const universeRows = Array.isArray(universe) ? universe : [];
  const universeByIsin = new Map(
    universeRows.map((row) => [typeof row?.i === 'string' ? row.i.trim().toUpperCase() : '', row]).filter(([isin]) => isin)
  );

  return {
    ...request,
    isinConstraints: (request.isinConstraints || []).map((item) => {
      const universeItem = universeByIsin.get(item.isin) || null;
      return {
        ...item,
        inUniverse: !!universeItem,
        universeLabel: typeof universeItem?.l === 'string' && universeItem.l.trim() ? universeItem.l.trim() : null,
        universeKind: typeof universeItem?.k === 'string' && universeItem.k.trim() ? universeItem.k.trim() : null,
        providerResolved: universeItem?.providerResolved === true,
        providerSource:
          typeof universeItem?.source === 'string' && universeItem.source.trim() ? universeItem.source.trim() : null,
      };
    }),
  };
}

module.exports = {
  annotateAdjustmentRequestWithUniverse,
  buildAdaptationHistoryEntry,
  filterUniverseForAdjustmentConstraints,
  getAdjustmentConstraintConflictIssue,
  getAdjustmentExcludedIsins,
  getGuidedAdaptationMaxEquityPct,
  getIsinFromUniverseRow,
  getProposalExcludedHoldings,
  normalizeAdjustmentConstraintAmounts,
  normalizeAdjustmentRequest,
};
