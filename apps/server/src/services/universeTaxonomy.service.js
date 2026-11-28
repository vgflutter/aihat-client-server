const DEFAULT_UNIVERSE_TAXONOMY_ID = 'universe_taxonomy_v2_1';
const HIGH_VOL_BETS_CATEGORY_ID = 'HIGH_VOL_BETS';

/**
 * Resolve taxonomy document from universe_sets using _id = taxonomyId.
 */
async function findUniverseTaxonomy(db, taxonomyId, options = {}) {
  const findOptions = options.projection ? { projection: options.projection } : undefined;
  return db.collection('universe_sets').findOne({ _id: taxonomyId }, findOptions);
}

function buildClassicUniverseMembershipFilterFromCategories(categories) {
  const rows = Array.isArray(categories) ? categories : [];
  const roleBetIds = rows
    .filter((category) => category?.role === 'bet' && typeof category?.id === 'string')
    .map((category) => category.id.trim())
    .filter(Boolean);

  return {
    categoryId: {
      $nin: [...new Set([...roleBetIds, HIGH_VOL_BETS_CATEGORY_ID])],
    },
  };
}

async function resolveClassicUniverseMembershipFilter(db, taxonomyId = DEFAULT_UNIVERSE_TAXONOMY_ID) {
  const taxonomy = await findUniverseTaxonomy(db, taxonomyId, {
    projection: { categories: 1 },
  });
  return buildClassicUniverseMembershipFilterFromCategories(taxonomy?.categories);
}

module.exports = {
  DEFAULT_UNIVERSE_TAXONOMY_ID,
  findUniverseTaxonomy,
  resolveClassicUniverseMembershipFilter,
  buildClassicUniverseMembershipFilterFromCategories,
};
