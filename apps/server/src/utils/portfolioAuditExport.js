/* eslint-disable security/detect-non-literal-fs-filename */
const fs = require('fs');
const path = require('path');

const DEFAULT_PORTFOLIO_AUDIT_DIR = '/var/lib/aihat/portfolio-audit';
const REDACTED = '[REDACTED]';
const SENSITIVE_KEY_PATTERN =
  /(^|_)(authorization|cookie|password|passwd|api_?key|secret|access_?token|refresh_?token|id_?token|apply_?token|token_?hash|signature|mongo(db)?_?uri|connection_?string)($|_)/i;

function isPortfolioAuditExportEnabled() {
  return (
    String(process.env.PORTFOLIO_AUDIT_EXPORTS || '')
      .trim()
      .toLowerCase() === 'true'
  );
}

function getPortfolioAuditRootDir() {
  const configured = String(process.env.PORTFOLIO_AUDIT_DIR || '').trim();
  return configured ? path.resolve(configured) : DEFAULT_PORTFOLIO_AUDIT_DIR;
}

function safePathSegment(value, fallback) {
  const normalized = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 160);
  return normalized || fallback;
}

function redactSensitiveString(value) {
  return String(value)
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`)
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, REDACTED)
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"']+/gi, REDACTED);
}

function sanitizePortfolioAuditValue(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactSensitiveString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]`;
  if (typeof value !== 'object') return String(value);
  if (typeof value.toHexString === 'function' && /objectid/i.test(String(value._bsontype || ''))) {
    return value.toHexString();
  }
  if (seen.has(value)) return '[Circular]';

  seen.add(value);
  if (Array.isArray(value)) {
    const result = value.map((item) => sanitizePortfolioAuditValue(item, seen));
    seen.delete(value);
    return result;
  }

  const result = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : sanitizePortfolioAuditValue(item, seen);
  }
  seen.delete(value);
  return result;
}

function createPortfolioAuditContext({ flow, traceId, userEmail, portfolioId = null, parentTraceId = null } = {}) {
  if (!isPortfolioAuditExportEnabled()) return null;

  const createdAt = new Date();
  const date = createdAt.toISOString().slice(0, 10);
  const safeTraceId = safePathSegment(traceId, `portfolio-${createdAt.getTime()}`);
  const safeFlow = safePathSegment(flow, 'portfolio');

  const rootDirectory = getPortfolioAuditRootDir();
  const dateDirectory = path.join(rootDirectory, date);
  return {
    enabled: true,
    flow: safeFlow,
    traceId: String(traceId || safeTraceId),
    userEmail: typeof userEmail === 'string' ? userEmail : null,
    portfolioId: portfolioId == null ? null : String(portfolioId),
    parentTraceId: parentTraceId == null ? null : String(parentTraceId),
    createdAt,
    rootDirectory,
    dateDirectory,
    directory: path.join(dateDirectory, `${safeTraceId}--${safeFlow}`),
    nextAiAttempt: 0,
  };
}

function logAuditWriteFailure(context, fileName, error) {
  // Keep this operational log metadata-only: full audit data lives exclusively in protected files.
  // eslint-disable-next-line no-console
  console.warn(
    'portfolio_audit_write_failed',
    JSON.stringify({
      traceId: context?.traceId || null,
      flow: context?.flow || null,
      file: safePathSegment(fileName, 'unknown'),
      errorCode: error?.code || 'AUDIT_WRITE_FAILED',
    })
  );
}

async function ensureAuditDirectory(context) {
  for (const directory of [context.rootDirectory, context.dateDirectory, context.directory].filter(Boolean)) {
    await fs.promises.mkdir(directory, { recursive: true, mode: 0o700 });
    await fs.promises.chmod(directory, 0o700);
  }
}

async function writePortfolioAuditText(context, fileName, value) {
  if (!context?.enabled) return false;
  const safeFileName = safePathSegment(fileName, 'audit.txt');
  try {
    await ensureAuditDirectory(context);
    await fs.promises.writeFile(
      path.join(context.directory, safeFileName),
      redactSensitiveString(value == null ? '' : String(value)),
      { encoding: 'utf8', mode: 0o600 }
    );
    return true;
  } catch (error) {
    logAuditWriteFailure(context, safeFileName, error);
    return false;
  }
}

async function writePortfolioAuditJson(context, fileName, value) {
  if (!context?.enabled) return false;
  const serialized = `${JSON.stringify(sanitizePortfolioAuditValue(value), null, 2)}\n`;
  return writePortfolioAuditText(context, fileName, serialized);
}

async function initializePortfolioAudit(context, metadata = {}) {
  if (!context?.enabled) return false;
  return writePortfolioAuditJson(context, 'meta.json', {
    schemaVersion: 'portfolio_audit_v1',
    traceId: context.traceId,
    parentTraceId: context.parentTraceId,
    flow: context.flow,
    userEmail: context.userEmail,
    portfolioId: context.portfolioId,
    createdAt: context.createdAt,
    nodeEnv: process.env.NODE_ENV || null,
    ...metadata,
  });
}

function getSanitizedAuditError(error) {
  if (!error || typeof error !== 'object') {
    return { message: redactSensitiveString(error || 'Unknown error') };
  }
  return {
    name: error.name || null,
    code: error.code || error.providerCode || null,
    type: error.providerType || null,
    status: error.status || error.statusCode || error.response?.status || error.cause?.status || null,
    message: redactSensitiveString(error.providerMessage || error.message || 'Unknown error'),
  };
}

function roundAuditNumber(value, decimals = 6) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function buildWholeShareAllocationAudit(proposal, { capitalBase = null, baseCurrency = null } = {}) {
  const holdings = Array.isArray(proposal?.holdings) ? proposal.holdings : [];
  const capital = Number(capitalBase);

  const rows = holdings.map((holding) => {
    const calc = holding.calc || {};
    const targetWeightPct = Number(holding.weight);
    const targetAmountBase = Number(calc.targetBase);
    const quantity = Number(calc.qty);
    const unitPrice = Number(calc.price);
    const fxRate = Number(calc.fxRate);
    const purchasableAmountBase = quantity >= 0 && unitPrice > 0 && fxRate > 0 ? (quantity * unitPrice) / fxRate : null;
    const purchasableWeightPct =
      Number.isFinite(purchasableAmountBase) && capital > 0 ? (purchasableAmountBase / capital) * 100 : null;

    return {
      isin: holding?.isin || null,
      symbol: holding?.symbol || null,
      targetWeightPct: roundAuditNumber(targetWeightPct),
      purchasableWeightPct: roundAuditNumber(purchasableWeightPct),
      weightDeltaPct:
        Number.isFinite(targetWeightPct) && Number.isFinite(purchasableWeightPct)
          ? roundAuditNumber(purchasableWeightPct - targetWeightPct)
          : null,
      targetAmountBase: roundAuditNumber(targetAmountBase),
      purchasableAmountBase: roundAuditNumber(purchasableAmountBase),
      roundingResidualBase:
        Number.isFinite(targetAmountBase) && Number.isFinite(purchasableAmountBase)
          ? roundAuditNumber(targetAmountBase - purchasableAmountBase)
          : null,
      quantity: Number.isFinite(quantity) ? quantity : null,
      unitPrice: Number.isFinite(unitPrice) ? unitPrice : null,
      priceCurrency: calc.priceCcy || holding?.m?.ccy || null,
      fxRate: Number.isFinite(fxRate) ? fxRate : null,
    };
  });

  const targetAmountBaseTotal = rows.reduce(
    (sum, row) => sum + (Number.isFinite(row.targetAmountBase) ? row.targetAmountBase : 0),
    0
  );
  const purchasableAmountBaseTotal = rows.reduce(
    (sum, row) => sum + (Number.isFinite(row.purchasableAmountBase) ? row.purchasableAmountBase : 0),
    0
  );
  const roundingResidualBaseTotal = rows.reduce(
    (sum, row) => sum + (Number.isFinite(row.roundingResidualBase) ? row.roundingResidualBase : 0),
    0
  );

  return {
    schemaVersion: 'portfolio_whole_share_allocation_v1',
    interpretation: 'planned_whole_share_allocation_not_execution_record',
    baseCurrency: typeof baseCurrency === 'string' ? baseCurrency.trim().toUpperCase() || null : null,
    capitalBase: capital > 0 ? roundAuditNumber(capital) : null,
    holdings: rows,
    totals: {
      targetAmountBase: roundAuditNumber(targetAmountBaseTotal),
      purchasableAmountBase: roundAuditNumber(purchasableAmountBaseTotal),
      roundingResidualBase: roundAuditNumber(roundingResidualBaseTotal),
      purchasableWeightPct: capital > 0 ? roundAuditNumber((purchasableAmountBaseTotal / capital) * 100) : null,
    },
  };
}

async function writePortfolioAuditWholeShareAllocation(context, proposal, options = {}) {
  if (!context?.enabled) return false;
  return writePortfolioAuditJson(context, 'whole-share-allocation.json', buildWholeShareAllocationAudit(proposal, options));
}

async function recordPortfolioAuditAiInvocation({
  context,
  aiSetup,
  prompt,
  system,
  response,
  error,
  startedAt,
  finishedAt,
} = {}) {
  if (!context?.enabled) return false;

  context.nextAiAttempt = Number(context.nextAiAttempt || 0) + 1;
  const attempt = String(context.nextAiAttempt).padStart(2, '0');
  const start = startedAt instanceof Date ? startedAt : new Date(startedAt || Date.now());
  const finish = finishedAt instanceof Date ? finishedAt : new Date(finishedAt || Date.now());

  await Promise.all([
    writePortfolioAuditText(context, `prompt-${attempt}.txt`, prompt || ''),
    writePortfolioAuditText(context, `system-${attempt}.txt`, system || ''),
    response == null ? Promise.resolve(false) : writePortfolioAuditText(context, `response-${attempt}.txt`, response),
    writePortfolioAuditJson(context, `ai-attempt-${attempt}-meta.json`, {
      attempt: Number(attempt),
      purpose: aiSetup?.purpose || null,
      provider: aiSetup?.engine || 'chatgpt',
      model: aiSetup?.model || null,
      status: error ? 'failed' : 'completed',
      startedAt: start,
      finishedAt: finish,
      latencyMs: Math.max(0, finish.getTime() - start.getTime()),
      error: error ? getSanitizedAuditError(error) : null,
    }),
  ]);

  return true;
}

async function completePortfolioAudit(context, { status, httpStatus = null, portfolioId = null, details = null } = {}) {
  if (!context?.enabled) return false;
  return writePortfolioAuditJson(context, 'status.json', {
    traceId: context.traceId,
    flow: context.flow,
    status: status || 'completed',
    httpStatus,
    portfolioId: portfolioId == null ? context.portfolioId : String(portfolioId),
    aiCallCount: Number(context.nextAiAttempt || 0),
    completedAt: new Date(),
    details,
  });
}

async function writePersistedPortfolioAudit(context, db, filter) {
  if (!context?.enabled) return false;
  try {
    const persistedPortfolio = await db.collection('portfolios').findOne(filter);
    return writePortfolioAuditJson(context, 'persisted-portfolio.json', persistedPortfolio);
  } catch (error) {
    logAuditWriteFailure(context, 'persisted-portfolio.json', error);
    return false;
  }
}

async function writePortfolioAuditFrom(context, fileName, loader) {
  if (!context?.enabled) return false;
  try {
    return writePortfolioAuditJson(context, fileName, await loader());
  } catch (error) {
    logAuditWriteFailure(context, fileName, error);
    return false;
  }
}

module.exports = {
  buildWholeShareAllocationAudit,
  DEFAULT_PORTFOLIO_AUDIT_DIR,
  completePortfolioAudit,
  createPortfolioAuditContext,
  getPortfolioAuditRootDir,
  initializePortfolioAudit,
  isPortfolioAuditExportEnabled,
  recordPortfolioAuditAiInvocation,
  sanitizePortfolioAuditValue,
  writePersistedPortfolioAudit,
  writePortfolioAuditWholeShareAllocation,
  writePortfolioAuditFrom,
  writePortfolioAuditJson,
  writePortfolioAuditText,
};
