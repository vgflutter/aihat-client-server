const { DEFAULT_SET_ID, DEFAULT_TAXONOMY_ID } = require('./univers.service');
const { findUniverseTaxonomy } = require('./universeTaxonomy.service');

function normalizeText(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function normalizeNullableText(value) {
  const normalized = normalizeText(value);
  return normalized || null;
}

function normalizeNumber(value) {
  const normalized = Number(value);
  return Number.isFinite(normalized) ? normalized : null;
}

function buildCategoryIndex(taxonomy) {
  const categories = Array.isArray(taxonomy?.categories) ? taxonomy.categories : [];
  return new Map(
    categories
      .map((category) => {
        const id = normalizeText(category?.id);
        if (!id) return null;
        return [
          id,
          {
            id,
            name: normalizeNullableText(category?.name || category?.label),
            assetClass: normalizeNullableText(category?.assetClass),
            role: normalizeNullableText(category?.role),
          },
        ];
      })
      .filter(Boolean)
  );
}

function serializeMembership(membership, categoryIndex) {
  const categoryId = normalizeText(membership?.categoryId);
  const category = categoryIndex.get(categoryId);

  return {
    categoryId,
    categoryName: category?.name || null,
    assetClass: category?.assetClass || null,
    role: category?.role || null,
    rank: normalizeNumber(membership?.rank),
    riskLabel: normalizeNullableText(membership?.riskLabel),
  };
}

function parseCachedPrice(row) {
  if (!row) return null;
  try {
    const value = JSON.parse(row.payloadJson);
    const price = Number(value);
    return Number.isFinite(price) && price > 0 ? price : null;
  } catch (_error) {
    return null;
  }
}

async function loadCachedPrices(db, symbols) {
  const pathnames = symbols.filter(Boolean).map((symbol) => `/eod/${symbol}`);
  if (!pathnames.length) return new Map();

  const rows = await db
    .collection('market_data_cache')
    .find(
      {
        kind: 'last_close',
        pathname: { $in: pathnames },
        expiresAt: { $gt: new Date() },
      },
      {
        projection: {
          _id: 0,
          pathname: 1,
          payloadJson: 1,
          fetchedAt: 1,
        },
      }
    )
    .sort({ fetchedAt: -1 })
    .toArray();

  const prices = new Map();
  rows.forEach((row) => {
    const pathname = normalizeText(row?.pathname);
    const price = parseCachedPrice(row);
    if (!pathname || price === null || prices.has(pathname)) return;
    prices.set(pathname, {
      price,
      fetchedAt: row?.fetchedAt || null,
    });
  });
  return prices;
}

function serializeAsset(asset, memberships, categoryIndex, cachedPrice = null) {
  const isin = normalizeText(asset?.isin || asset?._id);
  const orderedMemberships = memberships
    .map((membership) => serializeMembership(membership, categoryIndex))
    .sort(
      (left, right) =>
        (left.rank ?? Number.MAX_SAFE_INTEGER) - (right.rank ?? Number.MAX_SAFE_INTEGER) ||
        left.categoryId.localeCompare(right.categoryId)
    );

  return {
    isin,
    symbol: normalizeNullableText(asset?.symbol),
    kind: normalizeNullableText(asset?.k),
    name: normalizeNullableText(asset?.l) || isin,
    description: normalizeNullableText(asset?.d),
    suitabilityCeiling: normalizeNumber(asset?.x),
    distribution: normalizeNullableText(asset?.yield),
    quoteCurrency: normalizeNullableText(asset?.quoteCurrency),
    hedged: asset?.hedged === true,
    hedgeTo: normalizeNullableText(asset?.hedgeTo),
    provider: normalizeNullableText(asset?.provider),
    annualCostPct: normalizeNumber(asset?.fundMetrics?.annualCostPct),
    price: cachedPrice?.price ?? null,
    priceFetchedAt: cachedPrice?.fetchedAt ?? null,
    memberships: orderedMemberships,
  };
}

async function listUniverseCatalog({
  db,
  setId = DEFAULT_SET_ID,
  taxonomyId = DEFAULT_TAXONOMY_ID,
  includeMarketPrices = false,
} = {}) {
  if (!db) throw new Error('MongoDB db is required');

  const [memberships, taxonomy] = await Promise.all([
    db
      .collection('universe_memberships')
      .find(
        {
          setId,
          taxonomyId,
          enabled: true,
        },
        {
          projection: {
            _id: 0,
            isin: 1,
            categoryId: 1,
            rank: 1,
            riskLabel: 1,
          },
        }
      )
      .sort({ categoryId: 1, rank: 1, isin: 1 })
      .toArray(),
    findUniverseTaxonomy(db, taxonomyId, {
      projection: { categories: 1 },
    }),
  ]);

  const membershipsByIsin = new Map();
  memberships.forEach((membership) => {
    const isin = normalizeText(membership?.isin);
    if (!isin) return;
    const current = membershipsByIsin.get(isin) || [];
    current.push(membership);
    membershipsByIsin.set(isin, current);
  });

  const isins = [...membershipsByIsin.keys()];
  if (!isins.length) {
    return {
      setId,
      taxonomyId,
      count: 0,
      membershipCount: 0,
      assets: [],
    };
  }

  const assets = await db
    .collection('universe_assets')
    .find(
      {
        _id: { $in: isins },
        enabled: { $ne: false },
        disabled: { $ne: true },
        deprecated: { $ne: true },
        isDeprecated: { $ne: true },
        status: { $nin: ['disabled', 'deprecated'] },
      },
      {
        projection: {
          _id: 1,
          isin: 1,
          symbol: 1,
          k: 1,
          l: 1,
          d: 1,
          x: 1,
          yield: 1,
          quoteCurrency: 1,
          hedged: 1,
          hedgeTo: 1,
          provider: 1,
          'fundMetrics.annualCostPct': 1,
        },
      }
    )
    .toArray();

  const categoryIndex = buildCategoryIndex(taxonomy);
  const cachedPrices = includeMarketPrices
    ? await loadCachedPrices(db, assets.map((asset) => normalizeText(asset?.symbol)).filter(Boolean))
    : new Map();
  const serializedAssets = assets
    .map((asset) => {
      const symbol = normalizeText(asset?.symbol);
      return serializeAsset(
        asset,
        membershipsByIsin.get(normalizeText(asset?.isin || asset?._id)) || [],
        categoryIndex,
        cachedPrices.get(`/eod/${symbol}`) || null
      );
    })
    .filter((asset) => asset.isin && asset.memberships.length > 0)
    .sort((left, right) => left.name.localeCompare(right.name) || left.isin.localeCompare(right.isin));

  return {
    setId,
    taxonomyId,
    count: serializedAssets.length,
    membershipCount: serializedAssets.reduce((sum, asset) => sum + asset.memberships.length, 0),
    assets: serializedAssets,
  };
}

module.exports = {
  listUniverseCatalog,
};
