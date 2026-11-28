// services/universeService.js
const { findUniverseTaxonomy } = require('./universeTaxonomy.service');

const DEFAULT_SET_ID = 'universe_set_default_v1';
const DEFAULT_TAXONOMY_ID = 'universe_taxonomy_v2_1';

function getUniverseCache(app) {
  if (!app?.locals) return null;
  const { locals } = app;
  if (!locals.universeCache) locals.universeCache = new Map();
  return locals.universeCache;
}

/**
 * Ritorna uno o più stage $match per filtrare per instrument constraint.
 * - etf_only: ETF_* OR ETC
 * - etf_plus_bonds: ETF_* OR ETC OR BOND
 * - dont_know/missing: no filter
 */
function buildInstrumentMatchStages(portfolioInput) {
  const instruments = portfolioInput?.instruments;

  if (instruments === 'etf_only') {
    return [
      {
        $match: {
          $or: [{ 'a.k': { $regex: '^ETF_' } }, { 'a.k': 'ETC' }],
        },
      },
    ];
  }

  if (instruments === 'etf_plus_bonds') {
    return [
      {
        $match: {
          $or: [{ 'a.k': { $regex: '^ETF_' } }, { 'a.k': 'ETC' }, { 'a.k': 'BOND' }],
        },
      },
    ];
  }

  return [];
}

function buildCacheKey(opts, portfolioInput) {
  const {
    setId = DEFAULT_SET_ID,
    taxonomyId = DEFAULT_TAXONOMY_ID,
    compact = true,
    includeMembershipMeta = false,
    includeBets = false,
  } = opts || {};

  return JSON.stringify({
    setId,
    taxonomyId,
    compact,
    includeMembershipMeta,
    includeBets,
    instruments: portfolioInput?.instruments ?? null,
  });
}

function normText(s) {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : s;
}

async function resolveBetCategoryIds(db, taxonomyId) {
  const taxonomy = await findUniverseTaxonomy(db, taxonomyId, { projection: { categories: 1 } });
  const categories = Array.isArray(taxonomy?.categories) ? taxonomy.categories : [];
  const roleBetIds = categories
    .filter((category) => category?.role === 'bet' && typeof category?.id === 'string')
    .map((category) => category.id.trim())
    .filter(Boolean);
  return [...new Set([...roleBetIds, 'HIGH_VOL_BETS'])];
}

async function classicMembershipFilter(db, taxonomyId, includeBets = false) {
  if (includeBets) return {};
  const betCategoryIds = await resolveBetCategoryIds(db, taxonomyId);
  return {
    categoryId: { $nin: betCategoryIds },
  };
}

/**
 * Carica l'universo da Mongo (memberships -> assets) e lo prepara per l'LLM.
 *
 * Default: compact=true -> ritorna SOLO { i,k,l,x } (meno token).
 * Se ti serve più contesto: compact=false -> include anche d/yield/hedge...
 */
async function loadUniverseForLLM(db, opts = {}, portfolioInput = {}) {
  if (!db) throw new Error('MongoDB db is required');

  const {
    setId = DEFAULT_SET_ID,
    taxonomyId = DEFAULT_TAXONOMY_ID,
    compact = true,
    includeMembershipMeta = false,
    includeBets = false,
  } = opts;

  const matchMembership = {
    setId,
    ...(taxonomyId ? { taxonomyId } : {}),
    enabled: true,
    ...(await classicMembershipFilter(db, taxonomyId, includeBets)),
  };

  const pipeline = [
    { $match: matchMembership },
    {
      $lookup: {
        from: 'universe_assets',
        localField: 'isin',
        foreignField: '_id', // assets._id = ISIN
        as: 'a',
      },
    },
    { $unwind: '$a' },

    // filtro per instruments (etf_only / etf_plus_bonds)
    ...buildInstrumentMatchStages(portfolioInput),

    // proiezione "token-saver"
    {
      $project: compact
        ? {
            _id: 0,
            i: '$a.isin',
            k: '$a.k',
            l: '$a.l',
            x: '$a.x',
            ...(includeMembershipMeta
              ? {
                  cat: '$categoryId',
                  rank: 1,
                  y: '$a.yield',
                  qc: '$a.quoteCurrency',
                  h: '$a.hedged',
                  ht: '$a.hedgeTo',
                  fee: '$a.fundMetrics.annualCostPct',
                }
              : {}),
          }
        : {
            _id: 0,
            i: '$a.isin',
            k: '$a.k',
            l: '$a.l',
            d: '$a.d',
            x: '$a.x',
            yield: '$a.yield',
            quoteCurrency: '$a.quoteCurrency',
            hedged: '$a.hedged',
            hedgeTo: '$a.hedgeTo',
            provider: '$a.provider',
            fundMetrics: '$a.fundMetrics',
            ...(includeMembershipMeta ? { categoryId: 1, rank: 1 } : {}),
          },
    },

    // ordine deterministico
    includeMembershipMeta ? { $sort: { cat: 1, rank: 1, i: 1 } } : { $sort: { i: 1 } },
  ];

  const rows = await db.collection('universe_memberships').aggregate(pipeline).toArray();

  if (!rows.length) {
    throw new Error(`Universe empty for setId=${setId} taxonomyId=${taxonomyId} (check memberships/assets)`);
  }

  // ✅ sanitize text fields (avoid \n, \t, double spaces)
  const cleaned = rows.map((u) => {
    if (compact) {
      // compact: { i,k,l,x } (+ membership meta opzionale)
      return {
        ...u,
        l: normText(u.l),
      };
    }

    // full: include d/provider etc.
    return {
      ...u,
      l: normText(u.l),
      d: normText(u.d),
      provider: normText(u.provider),
    };
  });

  return cleaned;
}

/**
 * Cached version (no TTL):
 * - prima call: carica da Mongo e mette in cache
 * - call successive: usa cache finché non riavvii o fai clearUniverseCache()
 */
async function getUniverseForLLM(app, db, opts = {}, portfolioInput = {}) {
  if (!db) throw new Error('MongoDB db is required');

  const cache = getUniverseCache(app);
  if (!cache) return loadUniverseForLLM(db, opts, portfolioInput);

  const key = buildCacheKey(opts, portfolioInput);
  const hit = cache.get(key);
  if (hit) return hit;

  const data = await loadUniverseForLLM(db, opts, portfolioInput);
  cache.set(key, data);
  return data;
}

function clearUniverseCache(app) {
  const cache = getUniverseCache(app);
  if (cache) cache.clear();
}

module.exports = {
  DEFAULT_SET_ID,
  DEFAULT_TAXONOMY_ID,
  loadUniverseForLLM,
  getUniverseForLLM,
  clearUniverseCache,
};
