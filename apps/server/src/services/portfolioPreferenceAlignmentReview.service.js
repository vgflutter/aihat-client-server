const { buildCandidatePreferencePriorityIndex } = require('./portfolioCandidatePriority.service');
const { getPortfolioPreferenceThemeLabel } = require('../config/portfolioPreferenceThemes');
const { normalizePortfolioIsin: normalizeImportedIsin } = require('../utils/portfolioIsin');

function normalizeText(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function normalizePreferenceKey(value) {
  return normalizeText(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function getCandidateIsin(candidate) {
  return normalizeImportedIsin(candidate?.isin || candidate?.i);
}

function getCandidateLabel(candidate) {
  return normalizeText(candidate?.label || candidate?.l || candidate?.name) || null;
}

function buildPreferencePriorityRows({ candidates, preferenceTags, metadataByIsin } = {}) {
  const rows = (Array.isArray(candidates) ? candidates : []).map((candidate) => {
    const isin = getCandidateIsin(candidate);
    const metadata = metadataByIsin instanceof Map ? metadataByIsin.get(isin) : null;
    return {
      ...(metadata || {}),
      ...candidate,
      i: isin,
      l: getCandidateLabel(candidate) || getCandidateLabel(metadata),
      d: candidate?.d || candidate?.description || metadata?.d || metadata?.description,
      preferenceThemeIds: candidate?.preferenceThemeIds || metadata?.preferenceThemeIds,
    };
  });
  const priorityIndex = buildCandidatePreferencePriorityIndex(rows, { preferenceTags });

  return rows.flatMap((candidate) => {
    const isin = getCandidateIsin(candidate);
    const match = priorityIndex.matchesByIsin.get(isin);
    if (!match) return [];
    return (Array.isArray(match.matchedTags) ? match.matchedTags : []).map((tag) => ({
      tag,
      isin,
      label: getCandidateLabel(candidate),
    }));
  });
}

function expandPreferencePriorityAuditRows(rows) {
  return (Array.isArray(rows) ? rows : []).flatMap((row) =>
    (Array.isArray(row?.matchedTags) ? row.matchedTags : []).map((tag) => ({
      tag,
      isin: getCandidateIsin(row),
      label: getCandidateLabel(row),
    }))
  );
}

async function loadPreferenceCandidateMetadata(db, candidates) {
  const isins = Array.from(new Set((Array.isArray(candidates) ? candidates : []).map(getCandidateIsin).filter(Boolean)));
  if (!isins.length || typeof db?.collection !== 'function') return new Map();

  const collection = db.collection('universe_assets');
  if (typeof collection?.find !== 'function') return new Map();
  const assets = await collection
    .find(
      { $or: [{ _id: { $in: isins } }, { isin: { $in: isins } }] },
      { projection: { _id: 1, isin: 1, l: 1, d: 1, preferenceThemeIds: 1 } }
    )
    .toArray();

  return new Map(
    (Array.isArray(assets) ? assets : [])
      .map((asset) => [normalizeImportedIsin(asset?.isin || asset?._id), asset])
      .filter(([isin]) => isin)
  );
}

function buildPortfolioPreferenceAlignmentReview({ proposal, priorityRows, preferenceTags } = {}) {
  const selectedIsins = new Set(
    (Array.isArray(proposal?.holdings) ? proposal.holdings : []).map(getCandidateIsin).filter(Boolean)
  );
  const groups = new Map();

  const requestedTags = Array.from(
    new Map(
      (Array.isArray(preferenceTags) ? preferenceTags : [])
        .map(normalizeText)
        .filter(Boolean)
        .map((tag) => [normalizePreferenceKey(tag), tag])
    ).values()
  );
  requestedTags.forEach((tag) => {
    groups.set(normalizePreferenceKey(tag), {
      tag,
      candidateIsins: [],
      candidateLabels: [],
    });
  });

  (Array.isArray(priorityRows) ? priorityRows : []).forEach((row) => {
    const tag = normalizeText(row?.tag);
    if (!tag) return;
    const key = normalizePreferenceKey(tag);
    const group = groups.get(key) || {
      tag,
      candidateIsins: [],
      candidateLabels: [],
    };
    const isin = getCandidateIsin(row);
    const label = getCandidateLabel(row);
    if (isin && !group.candidateIsins.includes(isin)) group.candidateIsins.push(isin);
    if (label && !group.candidateLabels.includes(label)) group.candidateLabels.push(label);
    groups.set(key, group);
  });

  const recognizedPreferences = Array.from(groups.values()).map((group) => {
    const representedBy = group.candidateIsins.filter((isin) => selectedIsins.has(isin));
    const represented = representedBy.length > 0;
    let reasonCode = null;
    if (!represented) {
      reasonCode = group.candidateIsins.length ? 'ELIGIBLE_NOT_SELECTED' : 'NO_ELIGIBLE_CANDIDATE_AFTER_RULES';
    }
    return {
      ...group,
      represented,
      representedBy,
      reasonCode,
    };
  });
  const deviations = recognizedPreferences
    .filter((preference) => !preference.represented)
    .map((preference) => ({
      code: 'EXPLICIT_PREFERENCE_NOT_REPRESENTED',
      tag: preference.tag,
      candidateIsins: preference.candidateIsins,
      candidateLabels: preference.candidateLabels,
      reasonCode: preference.reasonCode,
    }));

  let status = 'not_assessed';
  if (recognizedPreferences.length > 0) status = deviations.length > 0 ? 'deviations' : 'aligned';

  return {
    version: 1,
    status,
    assessmentMode: 'disclosure_only',
    recognizedPreferences,
    deviations,
  };
}

function buildPortfolioPreferenceRetryIssues(review) {
  return (Array.isArray(review?.deviations) ? review.deviations : [])
    .filter(
      (deviation) =>
        deviation?.reasonCode === 'ELIGIBLE_NOT_SELECTED' ||
        (!deviation?.reasonCode && Array.isArray(deviation?.candidateIsins) && deviation.candidateIsins.length > 0)
    )
    .map((deviation) => ({
      ...deviation,
      source: 'preference_alignment',
      severity: 'soft',
      retryable: true,
      retryKind: 'preference_alignment',
    }));
}

function buildPortfolioPreferenceRetryPrompt(prompt, issues, context = {}) {
  const retryIssues = (Array.isArray(issues) ? issues : []).filter(
    (issue) => issue?.code === 'EXPLICIT_PREFERENCE_NOT_REPRESENTED'
  );
  if (!retryIssues.length) return null;

  const preferenceRows = retryIssues.map((issue) => ({
    tag: normalizeText(issue?.tag),
    eligibleCandidateIsins: Array.isArray(issue?.candidateIsins) ? issue.candidateIsins : [],
    eligibleCandidateLabels: Array.isArray(issue?.candidateLabels) ? issue.candidateLabels : [],
  }));
  const referenceAllocation =
    context?.proposal?.asset_allocation && typeof context.proposal.asset_allocation === 'object'
      ? context.proposal.asset_allocation
      : null;

  return `${prompt}

---
ONE-TIME PREFERENCE ALIGNMENT RETRY
The previous proposal was technically valid, but it did not represent one or more explicit client preferences even
though compatible instruments were present in the same eligible candidate universe.

Preferences and eligible candidates:
${JSON.stringify(preferenceRows, null, 2)}

Correct the proposal minimally:
- include at least one eligible candidate for each listed preference;
- use only instruments already available in the original candidate universe;
- preserve the exact asset-allocation percentages already decided${
    referenceAllocation ? `: ${JSON.stringify(referenceAllocation)}` : ''
  };
- continue to respect every risk, concentration, currency, architecture, holdings-count and execution constraint;
- return the complete corrected proposal as JSON only.`;
}

function addPortfolioPreferenceDisclosureWarnings(proposal, { review, preferenceTags, contentLocale = 'it' } = {}) {
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) return proposal;

  const locale = contentLocale === 'en' ? 'en' : 'it';
  const requestedTags = Array.from(
    new Map(
      (Array.isArray(preferenceTags) ? preferenceTags : [])
        .map(normalizeText)
        .filter(Boolean)
        .map((tag) => [normalizePreferenceKey(tag), tag])
    ).values()
  );
  const recognized = Array.isArray(review?.recognizedPreferences) ? review.recognizedPreferences : [];
  const recognizedByKey = new Map(
    recognized.map((preference) => [normalizePreferenceKey(preference?.tag), preference]).filter(([key]) => key)
  );
  const existingWarnings = (Array.isArray(proposal.warnings) ? proposal.warnings : []).map(normalizeText).filter(Boolean);
  const disclosureWarnings = [];

  requestedTags.forEach((tag) => {
    const tagKey = normalizePreferenceKey(tag);
    const label = getPortfolioPreferenceThemeLabel(tag, locale) || tag;
    const labelKey = normalizePreferenceKey(label);
    if (
      existingWarnings.some((warning) => {
        const warningKey = normalizePreferenceKey(warning);
        return warningKey.includes(tagKey) || warningKey.includes(labelKey);
      })
    )
      return;
    const preference = recognizedByKey.get(tagKey);
    if (!preference) {
      disclosureWarnings.push(
        locale === 'en'
          ? `The preference "${label}" could not be assessed against the current construction rules.`
          : `La preferenza "${label}" non ha potuto essere valutata rispetto alle regole di costruzione attuali.`
      );
      return;
    }
    if (preference.reasonCode === 'NO_ELIGIBLE_CANDIDATE_AFTER_RULES') {
      disclosureWarnings.push(
        locale === 'en'
          ? `The preference "${label}" was not included because it is not compatible with the current construction constraints.`
          : `La preferenza "${label}" non è stata inclusa perché non compatibile con i vincoli di costruzione attuali.`
      );
      return;
    }
    if (preference.represented !== true) {
      disclosureWarnings.push(
        locale === 'en'
          ? `The preference "${label}" is not represented in the final proposal; the other construction constraints prevailed.`
          : `La preferenza "${label}" non è rappresentata nella proposta finale; hanno prevalso gli altri vincoli di costruzione.`
      );
    }
  });

  if (!disclosureWarnings.length) return proposal;
  return {
    ...proposal,
    warnings: Array.from(new Set([...existingWarnings, ...disclosureWarnings])),
  };
}

module.exports = {
  addPortfolioPreferenceDisclosureWarnings,
  buildPortfolioPreferenceAlignmentReview,
  buildPortfolioPreferenceRetryIssues,
  buildPortfolioPreferenceRetryPrompt,
  buildPreferencePriorityRows,
  expandPreferencePriorityAuditRows,
  loadPreferenceCandidateMetadata,
};
