const { getE2ERequestContext } = require('./e2eRequestContext');

const COLLECTION = 'e2e_ai_invocations';

function isAuditEnabled() {
  return process.env.E2E_LIVE === 'true' || process.env.E2E_AI_AUDIT === 'true';
}

function normalizeProvider(engine) {
  const raw = typeof engine === 'string' ? engine.trim().toLowerCase() : '';
  if (raw === 'chatgpt' || raw === 'openai') return 'openai';
  return raw || 'unknown';
}

function inferPurpose({ aiSetup, endpoint, context }) {
  if (context && typeof context.aiPurpose === 'string' && context.aiPurpose.trim()) {
    return context.aiPurpose.trim();
  }
  if (aiSetup && typeof aiSetup.purpose === 'string' && aiSetup.purpose.trim()) {
    return aiSetup.purpose.trim();
  }

  const route = typeof endpoint === 'string' ? endpoint.toLowerCase() : '';
  if (route.includes('/portfolio/insights')) return 'diagnosis';
  if (route.includes('/portfolio/interest-rates-check')) return 'interest_rates_check';
  if (route.includes('/portfolio/rebalance/suggest')) return 'rebalance_suggest';
  if (route.includes('/portfolio/rebalance/direct-suggest')) return 'direct_adapt';
  if (route.includes('/portfolio/chat')) return 'portfolio_chat';
  if (route === '/api/v1/portfolio' || route.endsWith('/portfolio')) return 'create_portfolio';
  if (route.includes('/portfolio/import/accept')) return 'import_accept';
  return route || 'unknown';
}

async function recordE2EAiInvocation({ aiSetup, success, error, startedAt, finishedAt }) {
  if (!isAuditEnabled()) return;

  const context = getE2ERequestContext();
  const { db } = context;
  const testRunId = typeof context.testRunId === 'string' && context.testRunId.trim() ? context.testRunId.trim() : null;

  if (!db || !testRunId) return;

  const provider = normalizeProvider(aiSetup?.engine);
  const model = typeof aiSetup?.model === 'string' && aiSetup.model.trim() ? aiSetup.model.trim() : null;
  const endpoint = typeof context.endpoint === 'string' ? context.endpoint : null;
  const purpose = inferPurpose({ aiSetup, endpoint, context });

  const doc = {
    testRunId,
    correlationId: testRunId,
    userEmail: context.userEmail || null,
    endpoint,
    method: context.method || null,
    purpose,
    provider,
    model,
    success: success === true,
    errorCode: error?.providerCode || error?.providerType || error?.code || (error?.status ? String(error.status) : null),
    errorMessage: success === true ? null : error?.providerMessage || error?.message || String(error || ''),
    startedAt: startedAt instanceof Date ? startedAt : new Date(),
    finishedAt: finishedAt instanceof Date ? finishedAt : new Date(),
    createdAt: new Date(),
  };

  try {
    await db.collection(COLLECTION).insertOne(doc);
  } catch (auditError) {
    // E2E audit must never break the product request.
    // eslint-disable-next-line no-console
    console.error('[e2e-ai-audit] insert failed:', auditError?.message || String(auditError));
  }
}

module.exports = {
  COLLECTION,
  recordE2EAiInvocation,
};
