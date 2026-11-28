const { hashStableValue } = require('./portfolioAiSnapshot.service');
const {
  getAiReallocationContextIssue,
  buildPortfolioContextWriteFilter,
} = require('./portfolioAiReallocationPolicy.service');
const { sanitizePortfolioInput } = require('./portfolioInputNormalization.service');
const { isUserDirectedAllEquityOverride } = require('./portfolioAllEquityPolicy.service');

const CONTEXT_FIELDS = ['objective', 'horizonBucket', 'riskUsage'];

function contextVersion(doc, investorDefaults) {
  return hashStableValue({
    portfolioId: String(doc._id),
    portfolioInput: doc.portfolioInput || null,
    contextRevision: doc.contextRevision || 0,
    profile: investorDefaults?.result?.profile || null,
    constructionPolicy: investorDefaults?.result?.constructionPolicy || null,
    answers: investorDefaults?.answers || null,
  });
}

function serializePortfolioContext(doc, investorDefaults) {
  const issue = getAiReallocationContextIssue({ investorDefaults, portfolioInput: doc.portfolioInput });
  const profile = investorDefaults?.result?.profile;
  return {
    portfolioId: String(doc._id),
    portfolioInput: doc.portfolioInput || {},
    profile:
      profile && !issue?.body.missingFields.includes('riskProfile')
        ? { code: profile.code, label: profile.label || profile.code }
        : null,
    contextStatus: {
      ready: !issue,
      missingFields: issue?.body.missingFields || [],
      nextSteps: issue?.body.nextSteps || [],
    },
    contextVersion: contextVersion(doc, investorDefaults),
  };
}

function validateContextUpdate(body, existingInput = {}) {
  const input = body?.portfolioInput;
  const invalidFields = Object.keys(body || {}).filter(
    (field) => !['portfolioId', 'portfolioInput', 'expectedContextVersion'].includes(field)
  );
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    invalidFields.push('portfolioInput');
  } else {
    invalidFields.push(...Object.keys(input).filter((field) => !CONTEXT_FIELDS.includes(field)));
    const canonical = sanitizePortfolioInput(input);
    invalidFields.push(...CONTEXT_FIELDS.filter((field) => !canonical[field] || canonical[field] !== input[field]));
    // This endpoint cannot create or revoke the separately acknowledged override.
    // Merely changing riskUsage would leave its allocation and policy override active.
    const hasOverride = isUserDirectedAllEquityOverride(existingInput);
    if (
      (input.riskUsage === 'all_equity' && (!hasOverride || existingInput.riskUsage !== 'all_equity')) ||
      (hasOverride && input.riskUsage !== existingInput.riskUsage)
    ) {
      invalidFields.push('riskUsage');
    }
  }
  if (invalidFields.length) {
    return {
      status: 400,
      body: {
        error: 'PORTFOLIO_CONTEXT_INVALID',
        message:
          'Provide valid portfolio objectives, horizon and risk usage. All-equity changes require their dedicated flow.',
        fields: [...new Set(invalidFields)],
      },
    };
  }
  if (typeof body.expectedContextVersion !== 'string' || !/^[a-f0-9]{64}$/.test(body.expectedContextVersion)) {
    return {
      status: 400,
      body: { error: 'PORTFOLIO_CONTEXT_VERSION_REQUIRED', message: 'Reload the portfolio context before saving.' },
    };
  }
  return null;
}

function contextConflict() {
  return {
    status: 409,
    body: {
      error: 'PORTFOLIO_CONTEXT_CONFLICT',
      message: 'The portfolio or risk profile changed. Reload the current context before saving.',
      nextSteps: ['reload_portfolio_context'],
    },
  };
}

async function updatePortfolioContext({ db, emailNorm, doc, investorDefaults, body }) {
  const issue = validateContextUpdate(body, doc.portfolioInput);
  if (issue) return issue;
  if (body.expectedContextVersion !== contextVersion(doc, investorDefaults)) return contextConflict();
  const changed = CONTEXT_FIELDS.some((field) => doc.portfolioInput?.[field] !== body.portfolioInput[field]);
  if (!changed) return { status: 200, body: serializePortfolioContext(doc, investorDefaults) };

  const now = new Date();
  const revision = (Number(doc.contextRevision) || 0) + 1;
  const contextSet =
    doc.portfolioInput == null
      ? { portfolioInput: { ...body.portfolioInput } }
      : Object.fromEntries(CONTEXT_FIELDS.map((field) => [`portfolioInput.${field}`, body.portfolioInput[field]]));
  const invalidatesDraft = Boolean(doc.rebalanceDraft && doc.rebalanceDraft.source !== 'adaptation_direct');
  const updated = await db.collection('portfolios').updateOne(buildPortfolioContextWriteFilter(doc, emailNorm), {
    $set: { ...contextSet, contextRevision: revision, contextUpdatedAt: now },
    ...(invalidatesDraft ? { $unset: { rebalanceDraft: '' } } : {}),
  });
  if (updated.matchedCount !== 1) return contextConflict();

  // Keep invalidated adaptation generations for quota accounting. A new context
  // changes fingerprints and the snapshot context revision even if cleanup is retried.
  await db.collection('portfolio_ai_snapshots').updateMany(
    {
      userEmail: emailNorm,
      portfolioId: String(doc._id),
      type: { $in: ['diagnosis', 'rebalance', 'adaptation'] },
      status: 'completed',
      createdAt: { $lte: now },
    },
    { $set: { status: 'invalidated', invalidatedAt: now, invalidationReason: 'portfolio_context_changed' } }
  );
  return {
    status: 200,
    body: serializePortfolioContext(
      { ...doc, portfolioInput: { ...doc.portfolioInput, ...body.portfolioInput }, contextRevision: revision },
      investorDefaults
    ),
  };
}

module.exports = { serializePortfolioContext, updatePortfolioContext };
