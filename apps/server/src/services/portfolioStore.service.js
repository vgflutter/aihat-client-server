const crypto = require('crypto');
const { ObjectId } = require('mongodb');
const { resolveEffectiveUserPlan } = require('./userPlan.service');

const FREE_PORTFOLIOS_PER_USER = 1;
const MAX_PORTFOLIOS_PER_USER = 10000;
const PORTFOLIO_CREATION_LOCKS_COLLECTION = 'portfolio_creation_locks';
const PORTFOLIO_CREATION_LOCK_TTL_SECONDS = 60;

function portfolioFallbackSort() {
  return { updatedAt: -1, createdAt: -1, _id: -1 };
}

function getRawRequestedPortfolioId(selection = {}) {
  if (typeof selection.portfolioId === 'string') return selection.portfolioId.trim();
  if (typeof selection.queryPortfolioId === 'string') return selection.queryPortfolioId.trim();
  if (typeof selection.bodyPortfolioId === 'string') return selection.bodyPortfolioId.trim();
  return '';
}

/**
 * Normalizza un portfolioId MongoDB senza lanciare errori su input vuoto/non valido.
 */
function normalizePortfolioObjectId(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  return ObjectId.isValid(raw) ? new ObjectId(raw) : null;
}

/**
 * Costruisce il payload di limite portfolio gia' usato dagli endpoint.
 */
function portfolioLimitPayload(status = {}) {
  const normalizedStatus =
    status && typeof status === 'object'
      ? status
      : {
          portfolioCount: Number(status) || MAX_PORTFOLIOS_PER_USER,
          portfolioLimit: MAX_PORTFOLIOS_PER_USER,
          premiumRequired: false,
        };
  const portfolioCount = Number(normalizedStatus.portfolioCount) || 0;
  const portfolioLimit =
    Number(normalizedStatus.portfolioLimit) ||
    (normalizedStatus.premiumRequired ? FREE_PORTFOLIOS_PER_USER : MAX_PORTFOLIOS_PER_USER);
  const premiumRequired = normalizedStatus.premiumRequired === true;

  return {
    error: premiumRequired ? 'PORTFOLIO_PREMIUM_REQUIRED' : 'PORTFOLIO_LIMIT_REACHED',
    message: premiumRequired
      ? 'A Premium plan is required to create or import an additional portfolio.'
      : `You can keep at most ${portfolioLimit} portfolios at the same time.`,
    portfolioCount,
    portfolioLimit,
    portfolioLimitReached: true,
    premiumRequired,
  };
}

function portfolioCreationInProgressPayload() {
  return {
    error: 'PORTFOLIO_CREATION_IN_PROGRESS',
    message: 'Portfolio creation or import is already in progress for this user. Please retry in a moment.',
  };
}

function isDuplicateKeyError(error) {
  return error?.code === 11000;
}

async function acquirePortfolioCreationLock(db, emailNorm) {
  const token = crypto.randomUUID();

  try {
    await db.collection(PORTFOLIO_CREATION_LOCKS_COLLECTION).insertOne({
      _id: emailNorm,
      token,
      createdAt: new Date(),
    });
    return { acquired: true, token };
  } catch (error) {
    if (isDuplicateKeyError(error)) return { acquired: false, token: null };
    throw error;
  }
}

async function releasePortfolioCreationLock(db, emailNorm, token) {
  if (!token) return;
  await db.collection(PORTFOLIO_CREATION_LOCKS_COLLECTION).deleteOne({ _id: emailNorm, token });
}

/**
 * Conta i portfolio utente e restituisce stato/limite senza modificare Mongo.
 */
async function getPortfolioLimitStatus(db, emailNorm) {
  const [portfolioCount, user] = await Promise.all([
    db.collection('portfolios').countDocuments({ userEmail: emailNorm }),
    db
      .collection('users')
      .findOne({ email: emailNorm }, { projection: { profile: 1, premiumTrialStartedAt: 1, premiumTrialEndsAt: 1 } }),
  ]);
  const isPremium = true; // Local edition: every portfolio feature is available.
  const portfolioLimit = isPremium ? MAX_PORTFOLIOS_PER_USER : FREE_PORTFOLIOS_PER_USER;
  return {
    portfolioCount,
    portfolioLimit,
    portfolioLimitReached: portfolioCount >= portfolioLimit,
    premiumRequired: !isPremium && portfolioCount >= FREE_PORTFOLIOS_PER_USER,
  };
}

/**
 * Legge il portfolio default configurato nelle preferenze utente.
 */
async function getUserDefaultPortfolioId(db, emailNorm) {
  const user = await db
    .collection('users')
    .findOne({ email: emailNorm }, { projection: { 'preferences.defaultPortfolioId': 1 } });
  const raw = user?.preferences?.defaultPortfolioId;
  return typeof raw === 'string' && ObjectId.isValid(raw) ? raw : null;
}

/**
 * Cerca il portfolio default dell'utente quando il defaultPortfolioId e' valido.
 */
async function findDefaultPortfolio(db, emailNorm, defaultPortfolioId, options = {}) {
  const portfolioId = normalizePortfolioObjectId(defaultPortfolioId);
  if (!portfolioId) return null;
  return db.collection('portfolios').findOne({ _id: portfolioId, userEmail: emailNorm }, options);
}

/**
 * Risolve il portfolio corrente usando default utente e fallback cronologico.
 */
async function findCurrentPortfolio(db, emailNorm, options = {}) {
  const defaultPortfolioId = await getUserDefaultPortfolioId(db, emailNorm);
  const defaultDoc = await findDefaultPortfolio(db, emailNorm, defaultPortfolioId, options);
  if (defaultDoc) return defaultDoc;

  return db.collection('portfolios').findOne(
    { userEmail: emailNorm },
    {
      ...options,
      sort: portfolioFallbackSort(),
    }
  );
}

/**
 * Risolve il portfolio richiesto dall'utente usando portfolioId, default o current.
 * Non conosce req/res e non costruisce response HTTP.
 */
async function findRequestedPortfolio(db, emailNorm, selection = {}, options = {}) {
  const rawPortfolioId = getRawRequestedPortfolioId(selection);
  if (rawPortfolioId && !ObjectId.isValid(rawPortfolioId)) return null;

  const portfolioId = normalizePortfolioObjectId(rawPortfolioId);
  if (portfolioId) {
    return db.collection('portfolios').findOne({ _id: portfolioId, userEmail: emailNorm }, options);
  }
  return findCurrentPortfolio(db, emailNorm, options);
}

/**
 * Serializza una voce lista portfolio nella shape consumata dal frontend.
 */
function serializePortfolioListItem(doc, defaultId = null) {
  const id = doc?._id ? String(doc._id) : '';
  return {
    id,
    isDefault: !!defaultId && id === defaultId,
    portfolioInput: doc?.portfolioInput ?? null,
    portfolioMeta: doc?.portfolioMeta ?? null,
    result: doc?.result ?? null,
    createdAt: doc?.createdAt ?? null,
    updatedAt: doc?.updatedAt ?? null,
  };
}

/**
 * Lista i portfolio utente rispettando sort, limite e default-first gia' esistenti.
 */
async function listUserPortfolios(db, emailNorm, defaultId = null, options = {}) {
  const docs = await db
    .collection('portfolios')
    .find({ userEmail: emailNorm })
    .sort(portfolioFallbackSort())
    .limit(MAX_PORTFOLIOS_PER_USER)
    .toArray();
  const sortedDocs = defaultId
    ? [...docs].sort((a, b) => {
        const aDefault = String(a?._id) === defaultId ? 1 : 0;
        const bDefault = String(b?._id) === defaultId ? 1 : 0;
        return bDefault - aDefault;
      })
    : docs;
  const resolvePortfolio = typeof options.resolvePortfolio === 'function' ? options.resolvePortfolio : null;
  const resolvedDocs = await Promise.all(sortedDocs.map((doc) => (resolvePortfolio ? resolvePortfolio(doc) : doc)));
  return resolvedDocs.map((doc) => serializePortfolioListItem(doc, defaultId));
}

/**
 * Inserisce un portfolio rispettando il limite e imposta il default se e' il primo.
 */
async function insertPortfolio(db, { emailNorm, portfolioInput, portfolioMeta, result, now }) {
  const lock = await acquirePortfolioCreationLock(db, emailNorm);
  if (!lock.acquired) {
    return {
      ok: false,
      statusCode: 409,
      body: portfolioCreationInProgressPayload(),
    };
  }

  try {
    const limitStatus = await getPortfolioLimitStatus(db, emailNorm);
    if (limitStatus.portfolioLimitReached) {
      return {
        ok: false,
        statusCode: limitStatus.premiumRequired ? 403 : 409,
        body: portfolioLimitPayload(limitStatus),
        status: limitStatus,
      };
    }

    const portfolioDoc = {
      userEmail: emailNorm,
      portfolioInput,
      portfolioMeta: { ...(portfolioMeta || {}), ...(typeof db.projectId === 'function' ? { universeSnapshot: await db.collection('local_universes').findOne({ _id: db.projectId() }) } : {}) },
      result,
      createdAt: now,
      updatedAt: now,
    };
    const insertResult = await db.collection('portfolios').insertOne(portfolioDoc);
    const defaultPortfolioId = await getUserDefaultPortfolioId(db, emailNorm);
    if (!defaultPortfolioId) {
      await db.collection('users').updateOne(
        { email: emailNorm },
        {
          $set: {
            'preferences.defaultPortfolioId': String(insertResult.insertedId),
            'preferences.defaultPortfolioUpdatedAt': now,
          },
        }
      );
    }

    return {
      ok: true,
      insertedId: insertResult.insertedId,
      status: {
        portfolioCount: limitStatus.portfolioCount + 1,
        portfolioLimit: limitStatus.portfolioLimit,
        portfolioLimitReached: limitStatus.portfolioCount + 1 >= limitStatus.portfolioLimit,
        premiumRequired:
          limitStatus.portfolioLimit === FREE_PORTFOLIOS_PER_USER &&
          limitStatus.portfolioCount + 1 >= FREE_PORTFOLIOS_PER_USER,
      },
    };
  } finally {
    try {
      await releasePortfolioCreationLock(db, emailNorm, lock.token);
    } catch {
      // TTL cleanup protects against orphan locks; do not mask a successful insert response.
    }
  }
}

module.exports = {
  FREE_PORTFOLIOS_PER_USER,
  MAX_PORTFOLIOS_PER_USER,
  PORTFOLIO_CREATION_LOCKS_COLLECTION,
  PORTFOLIO_CREATION_LOCK_TTL_SECONDS,
  normalizePortfolioObjectId,
  portfolioLimitPayload,
  portfolioCreationInProgressPayload,
  acquirePortfolioCreationLock,
  releasePortfolioCreationLock,
  getPortfolioLimitStatus,
  findCurrentPortfolio,
  getUserDefaultPortfolioId,
  findDefaultPortfolio,
  findRequestedPortfolio,
  serializePortfolioListItem,
  listUserPortfolios,
  insertPortfolio,
};
