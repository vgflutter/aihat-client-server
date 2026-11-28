const crypto = require('crypto');

const { normalizeWeight } = require('../utils/walletPerformance');

const REBALANCE_APPLY_TOKEN_TTL_MS = 15 * 60 * 1000;
const AI_SNAPSHOT_COLLECTION = 'portfolio_ai_snapshots';
const AI_SNAPSHOT_TTL_DAYS = 30;
const ADAPTATION_AI_GENERATION_LIMIT = 2;
const REBALANCE_RECOMMENDED_PORTFOLIO_AGE_DAYS = 60;
const AI_SNAPSHOT_SCHEMA_VERSION = 3;

/**
 * Crea il token raw usato per applicare una bozza rebalance.
 */
function createRebalanceApplyToken() {
  return `rbap-${Date.now().toString(36)}-${crypto.randomBytes(12).toString('hex')}`;
}

/**
 * Hash SHA-256 stabile del token rebalance apply.
 */
function hashRebalanceApplyToken(token) {
  return crypto
    .createHash('sha256')
    .update(String(token || ''))
    .digest('hex');
}

/**
 * Crea token, hash e scadenza della bozza rebalance senza cambiare TTL.
 */
function createRebalanceApplyTokenPayload() {
  const applyToken = createRebalanceApplyToken();
  return {
    applyToken,
    applyTokenHash: hashRebalanceApplyToken(applyToken),
    applyTokenExpiresAt: new Date(Date.now() + REBALANCE_APPLY_TOKEN_TTL_MS),
  };
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }

  return `{${Object.entries(value)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`)
    .join(',')}}`;
}

/**
 * Hash SHA-256 di un valore serializzato con ordinamento stabile delle chiavi.
 */
function hashStableValue(value) {
  return crypto.createHash('sha256').update(stableStringify(value)).digest('hex');
}

/**
 * Costruisce fingerprint stabile per cache AI portfolio.
 * Usato da insights, rates e rebalance snapshot.
 * Non chiama AI e non modifica il portfolio.
 */
function normalizeFingerprintList(value) {
  return (Array.isArray(value) ? value : [])
    .map((item) => {
      if (typeof item === 'string') return item.trim().toUpperCase();
      const isin = item?.isin || item?.i;
      return typeof isin === 'string' ? isin.trim().toUpperCase() : null;
    })
    .filter(Boolean)
    .sort();
}

function normalizePreferenceTagsForFingerprint(value) {
  return Array.from(
    new Set(
      (Array.isArray(value) ? value : [])
        .map((item) =>
          String(item || '')
            .trim()
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
        )
        .filter(Boolean)
    )
  ).sort();
}

function normalizeAdaptationRequestForFingerprint(value) {
  const request = value && typeof value === 'object' ? value : {};
  const objectives = (Array.isArray(request.objectives) ? request.objectives : [])
    .map((item) =>
      String(item || '')
        .trim()
        .toLowerCase()
    )
    .filter(Boolean)
    .sort();
  const preferenceTags = normalizePreferenceTagsForFingerprint(request.preferenceTags);
  const note = typeof request.note === 'string' ? request.note.trim().replace(/\s+/g, ' ').toLowerCase() : '';
  const isinConstraints = (Array.isArray(request.isinConstraints) ? request.isinConstraints : [])
    .map((item) => {
      const action = typeof item?.action === 'string' ? item.action.trim().toLowerCase() : '';
      const isin = typeof item?.isin === 'string' ? item.isin.trim().toUpperCase() : '';
      // The request identity is its original budget/currency, not a changing live FX conversion.
      // Keep amountBase as a fallback for older callers that only provide a base-currency budget.
      const originalAmount =
        typeof item?.amount === 'number' || typeof item?.amount === 'string' ? Number(item.amount) : NaN;
      const hasOriginalAmount = Number.isFinite(originalAmount) && originalAmount > 0;
      const amountSource = hasOriginalAmount ? originalAmount : item?.amountBase;
      const amount = Number(amountSource);
      const currency = typeof item?.currency === 'string' ? item.currency.trim().toUpperCase() : '';
      if (!action || !isin) return null;
      return {
        action,
        isin,
        amount: Number.isFinite(amount) ? Number(amount.toFixed(2)) : null,
        currency: currency || null,
        // Separate original-currency budgets from hashes created with legacy converted amounts.
        ...(hasOriginalAmount ? { amountBasis: 'original_currency_v1' } : {}),
      };
    })
    .filter(Boolean)
    .sort((a, b) => `${a.action}:${a.isin}`.localeCompare(`${b.action}:${b.isin}`));

  return {
    objectives,
    preferenceTags,
    note,
    isinConstraints,
  };
}

function buildPortfolioAiFingerprint(doc, context = {}) {
  const holdings = Array.isArray(doc?.result?.holdings) ? doc.result.holdings : [];
  const normalizedHoldings = holdings
    .map((holding) => ({
      isin: typeof holding?.isin === 'string' ? holding.isin.trim().toUpperCase() : null,
      weight: normalizeWeight(holding?.weight ?? holding?.allocation ?? holding?.weightPct),
    }))
    .filter((holding) => holding.isin)
    .sort((a, b) => a.isin.localeCompare(b.isin));

  const input = doc?.portfolioInput && typeof doc.portfolioInput === 'object' ? doc.portfolioInput : {};
  const amount = Number(input.amount);
  const portfolioInput = {
    objective: input.objective || null,
    horizonBucket: input.horizonBucket || null,
    riskUsage: input.riskUsage || null,
    incomeNeed: input.incomeNeed || null,
    plannedWithdrawals: Array.isArray(input.plannedWithdrawals) ? input.plannedWithdrawals : [],
    geos: Array.isArray(input.geos) ? [...input.geos].sort() : [],
    preferenceTags: normalizePreferenceTagsForFingerprint(input.preferenceTags),
    instruments: input.instruments || null,
    yieldPreference: input.yieldPreference || null,
    baseCurrency: typeof input.baseCurrency === 'string' ? input.baseCurrency.trim().toUpperCase() : null,
    amount: Number.isFinite(amount) ? Number(amount.toFixed(2)) : null,
  };
  const constructionLimits =
    context?.constructionPolicy?.limits && typeof context.constructionPolicy.limits === 'object'
      ? context.constructionPolicy.limits
      : {};

  return hashStableValue({
    snapshotSchemaVersion: AI_SNAPSHOT_SCHEMA_VERSION,
    portfolioId: context.portfolioId || (doc?._id ? String(doc._id) : null),
    ...(doc?.contextRevision ? { contextRevision: doc.contextRevision } : {}),
    flow: context.flow || null,
    ...(context.contentLocale ? { contentLocale: context.contentLocale === 'en' ? 'en' : 'it' } : {}),
    analysisVersion: context.analysisVersion || null,
    ...(context.aiReallocationContext ? { aiReallocationContext: context.aiReallocationContext } : {}),
    ...(context.narrativeVersion ? { narrativeVersion: context.narrativeVersion } : {}),
    ...(context.rebalanceDecisionPolicy ? { rebalanceDecisionPolicy: context.rebalanceDecisionPolicy } : {}),
    portfolioInput,
    constructionLimits,
    baselineHoldings: normalizedHoldings,
    requestedKeep: normalizeFingerprintList(context.requestedKeep),
    requestedExclude: normalizeFingerprintList(context.requestedExclude),
    requestedAdd: normalizeFingerprintList(context.requestedAdd),
    adaptationRequest: context.adaptationRequest
      ? normalizeAdaptationRequestForFingerprint(context.adaptationRequest)
      : null,
    policyMode: context.policyMode || null,
    universeSetId: context.universeSetId || null,
    taxonomyId: context.taxonomyId || null,
    universeIsins: normalizeFingerprintList(context.universeIsins),
  });
}

async function getAdaptationAiUsageStatus(
  db,
  { emailNorm, portfolioId, now = new Date(), limit = ADAPTATION_AI_GENERATION_LIMIT } = {}
) {
  const normalizedLimit = Number.isFinite(Number(limit)) ? Math.max(1, Math.floor(Number(limit))) : 1;
  if (!emailNorm || !portfolioId) {
    return {
      isAvailable: false,
      used: 0,
      limit: normalizedLimit,
      remaining: 0,
      nextAvailableAt: null,
      daysRemaining: 0,
    };
  }

  const snapshots = await db
    .collection(AI_SNAPSHOT_COLLECTION)
    .find(
      {
        userEmail: emailNorm,
        portfolioId: String(portfolioId),
        snapshotSchemaVersion: AI_SNAPSHOT_SCHEMA_VERSION,
        type: 'adaptation',
        segment: 'suggestion',
        status: { $in: ['completed', 'invalidated'] },
        expiresAt: { $gt: now },
      },
      {
        projection: {
          createdAt: 1,
          expiresAt: 1,
          portfolioFingerprint: 1,
        },
      }
    )
    .sort({ expiresAt: 1 })
    .toArray();

  const used = snapshots.length;
  const remaining = Math.max(0, normalizedLimit - used);
  const releaseIndex = used >= normalizedLimit ? used - normalizedLimit : -1;
  const nextAvailableSnapshot = releaseIndex >= 0 ? snapshots[releaseIndex] : null;
  const nextAvailableAtValue = nextAvailableSnapshot?.expiresAt;
  let nextAvailableAt = null;
  if (nextAvailableAtValue instanceof Date) {
    nextAvailableAt = nextAvailableAtValue;
  } else if (nextAvailableAtValue) {
    nextAvailableAt = new Date(nextAvailableAtValue);
  }
  const validNextAvailableAt = nextAvailableAt && !Number.isNaN(nextAvailableAt.getTime()) ? nextAvailableAt : null;
  const daysRemaining = validNextAvailableAt
    ? Math.max(0, Math.ceil((validNextAvailableAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)))
    : 0;

  return {
    isAvailable: remaining > 0,
    used,
    limit: normalizedLimit,
    remaining,
    nextAvailableAt: validNextAvailableAt ? validNextAvailableAt.toISOString() : null,
    daysRemaining,
  };
}

function getAiSnapshotExpiresAt(createdAt = new Date()) {
  return new Date(createdAt.getTime() + AI_SNAPSHOT_TTL_DAYS * 24 * 60 * 60 * 1000);
}

function daysRemainingUntil(value) {
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return 0;
  return Math.max(0, Math.ceil((dt.getTime() - Date.now()) / (24 * 60 * 60 * 1000)));
}

/**
 * Il rebalance resta sempre disponibile. Nei primi 60 giorni restituisce
 * soltanto la data fino alla quale e' consigliabile attendere, cosi' il
 * frontend puo' chiedere una conferma prima di avviare una nuova generazione.
 */
function getRebalanceAvailability(createdAtValue, nowValue = new Date()) {
  if (createdAtValue == null || createdAtValue === '') {
    return {
      isAvailable: true,
      isRecommended: true,
      recommendedAt: null,
      daysUntilRecommended: 0,
    };
  }

  const createdAt = createdAtValue instanceof Date ? createdAtValue : new Date(createdAtValue);
  const now = nowValue instanceof Date ? nowValue : new Date(nowValue);

  if (Number.isNaN(createdAt.getTime()) || Number.isNaN(now.getTime())) {
    return {
      isAvailable: true,
      isRecommended: true,
      recommendedAt: null,
      daysUntilRecommended: 0,
    };
  }

  const recommendedAt = new Date(createdAt.getTime() + REBALANCE_RECOMMENDED_PORTFOLIO_AGE_DAYS * 24 * 60 * 60 * 1000);

  return {
    isAvailable: true,
    isRecommended: now.getTime() >= recommendedAt.getTime(),
    recommendedAt: recommendedAt.toISOString(),
    daysUntilRecommended: Math.max(0, Math.ceil((recommendedAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000))),
  };
}

/**
 * Serializza metadata cache snapshot nella shape gia' consumata dal frontend.
 */
function serializeAiSnapshotMeta(snapshot, { source, type, segment, portfolioFingerprint }) {
  if (!snapshot) return null;
  const createdAt = snapshot.createdAt instanceof Date ? snapshot.createdAt : new Date(snapshot.createdAt);
  const expiresAt = snapshot.expiresAt instanceof Date ? snapshot.expiresAt : new Date(snapshot.expiresAt);

  return {
    type,
    segment,
    source,
    portfolioFingerprint,
    createdAt: Number.isNaN(createdAt.getTime()) ? null : createdAt.toISOString(),
    expiresAt: Number.isNaN(expiresAt.getTime()) ? null : expiresAt.toISOString(),
    nextRefreshAt: Number.isNaN(expiresAt.getTime()) ? null : expiresAt.toISOString(),
    daysRemaining: daysRemainingUntil(expiresAt),
  };
}

/**
 * Aggiunge metadata snapshot alla response mantenendo la shape esistente.
 */
function withAiSnapshotMeta(payload, meta) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { value: payload, aiSnapshot: meta };
  }

  return {
    ...payload,
    aiSnapshot: meta,
  };
}

/**
 * Cerca uno snapshot AI ancora fresco per fingerprint/tipo/segmento.
 */
async function findFreshAiSnapshot(db, { emailNorm, portfolioId, type, segment, portfolioFingerprint }) {
  if (!emailNorm || !portfolioId || !portfolioFingerprint) return null;
  return db.collection(AI_SNAPSHOT_COLLECTION).findOne({
    userEmail: emailNorm,
    portfolioId: String(portfolioId),
    snapshotSchemaVersion: AI_SNAPSHOT_SCHEMA_VERSION,
    type,
    segment,
    portfolioFingerprint,
    status: 'completed',
    expiresAt: { $gt: new Date() },
  });
}

/**
 * Recupera l'ultimo snapshot ancora valido riferito all'esatta versione
 * persistita del portafoglio. Serve a riprendere un'anteprima senza una
 * nuova chiamata AI dopo refresh o navigazione.
 */
async function findLatestFreshAiSnapshotForPortfolioState(
  db,
  { emailNorm, portfolioId, type, segment, portfolioUpdatedAt, portfolioContextRevision = 0 }
) {
  if (!emailNorm || !portfolioId || !type || !segment || !portfolioUpdatedAt) return null;
  return db.collection(AI_SNAPSHOT_COLLECTION).findOne(
    {
      userEmail: emailNorm,
      portfolioId: String(portfolioId),
      snapshotSchemaVersion: AI_SNAPSHOT_SCHEMA_VERSION,
      type,
      segment,
      status: 'completed',
      portfolioUpdatedAt,
      contextRevision: portfolioContextRevision || { $in: [null, 0] },
      expiresAt: { $gt: new Date() },
    },
    {
      sort: { updatedAt: -1, createdAt: -1 },
    }
  );
}

/**
 * Salva uno snapshot AI completed nella collection portfolio_ai_snapshots.
 */
async function saveAiSnapshot(
  db,
  {
    emailNorm,
    portfolioId,
    type,
    segment,
    portfolioFingerprint,
    value,
    portfolioUpdatedAt,
    portfolioContextRevision = 0,
    model,
  }
) {
  if (!emailNorm) throw new Error('Authenticated user is required to save an AI snapshot.');
  if (!portfolioId) throw new Error('portfolioId is required to save an AI snapshot.');
  const now = new Date();
  const expiresAt = getAiSnapshotExpiresAt(now);
  const doc = {
    userEmail: emailNorm,
    portfolioId: String(portfolioId),
    snapshotSchemaVersion: AI_SNAPSHOT_SCHEMA_VERSION,
    type,
    segment,
    portfolioFingerprint,
    portfolioUpdatedAt: portfolioUpdatedAt || null,
    contextRevision: portfolioContextRevision,
    value,
    status: 'completed',
    model: model || null,
    createdAt: now,
    expiresAt,
    updatedAt: now,
  };

  await db.collection(AI_SNAPSHOT_COLLECTION).replaceOne(
    {
      userEmail: emailNorm,
      portfolioId: String(portfolioId),
      snapshotSchemaVersion: AI_SNAPSHOT_SCHEMA_VERSION,
      type,
      segment,
      portfolioFingerprint,
    },
    doc,
    { upsert: true }
  );

  return doc;
}

/**
 * Rimuove snapshot AI portfolio, opzionalmente tenendo o selezionando un fingerprint.
 */
async function deletePortfolioAiSnapshots(
  db,
  {
    emailNorm,
    portfolioId,
    exceptFingerprint = null,
    portfolioFingerprint = null,
    types = ['diagnosis', 'rebalance', 'adaptation'],
  }
) {
  if (!emailNorm || !portfolioId) return { deletedCount: 0 };

  const filter = {
    userEmail: emailNorm,
    portfolioId: String(portfolioId),
    type: { $in: types },
  };

  if (portfolioFingerprint) {
    filter.portfolioFingerprint = portfolioFingerprint;
  } else if (exceptFingerprint) {
    filter.portfolioFingerprint = { $ne: exceptFingerprint };
  }

  return db.collection(AI_SNAPSHOT_COLLECTION).deleteMany(filter);
}

/**
 * Rimuove snapshot non piu' coerenti con il fingerprint corrente del portfolio.
 */
async function deleteStalePortfolioAiSnapshots(db, { emailNorm, portfolioDoc }) {
  const portfolioId = portfolioDoc?._id ? String(portfolioDoc._id) : null;
  if (!portfolioId) return { deletedCount: 0 };
  if (!portfolioDoc?.result) {
    return deletePortfolioAiSnapshots(db, {
      emailNorm,
      portfolioId,
      types: ['diagnosis', 'rebalance'],
    });
  }

  const currentFingerprint = buildPortfolioAiFingerprint(portfolioDoc);
  return deletePortfolioAiSnapshots(db, {
    emailNorm,
    portfolioId,
    exceptFingerprint: currentFingerprint,
    types: ['diagnosis', 'rebalance'],
  });
}

/**
 * Serializza lo stato fresh/stale di uno snapshot AI.
 */
function serializeFreshAiSnapshotStatus(snapshot, { type, segment, portfolioFingerprint }) {
  if (!snapshot) {
    return {
      isFresh: false,
      type,
      segment,
      portfolioFingerprint,
      createdAt: null,
      expiresAt: null,
      nextAvailableAt: null,
      daysRemaining: 0,
    };
  }

  const meta = serializeAiSnapshotMeta(snapshot, {
    source: 'cache',
    type,
    segment,
    portfolioFingerprint,
  });

  return {
    isFresh: true,
    type,
    segment,
    portfolioFingerprint,
    createdAt: meta.createdAt,
    expiresAt: meta.expiresAt,
    nextAvailableAt: meta.nextRefreshAt,
    daysRemaining: meta.daysRemaining,
  };
}

module.exports = {
  ADAPTATION_AI_GENERATION_LIMIT,
  AI_SNAPSHOT_SCHEMA_VERSION,
  AI_SNAPSHOT_TTL_DAYS,
  REBALANCE_RECOMMENDED_PORTFOLIO_AGE_DAYS,
  REBALANCE_APPLY_TOKEN_TTL_MS,
  buildPortfolioAiFingerprint,
  createRebalanceApplyToken,
  createRebalanceApplyTokenPayload,
  daysRemainingUntil,
  deletePortfolioAiSnapshots,
  deleteStalePortfolioAiSnapshots,
  findFreshAiSnapshot,
  findLatestFreshAiSnapshotForPortfolioState,
  getAdaptationAiUsageStatus,
  getRebalanceAvailability,
  hashRebalanceApplyToken,
  hashStableValue,
  normalizeAdaptationRequestForFingerprint,
  saveAiSnapshot,
  serializeAiSnapshotMeta,
  serializeFreshAiSnapshotStatus,
  stableStringify,
  withAiSnapshotMeta,
};
