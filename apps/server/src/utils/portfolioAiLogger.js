const SAFE_METADATA_KEYS = new Set([
  'traceId',
  'flow',
  'provider',
  'model',
  'status',
  'latencyMs',
  'aiCallCount',
  'providerRetryCount',
  'validationRetryCount',
  'holdingsCount',
  'candidateCount',
  'errorCode',
  'errorType',
  'retryCount',
  'message',
]);

function isPortfolioAiDebugEnabled() {
  return process.env.NODE_ENV === 'development' && process.env.PORTFOLIO_AI_DEBUG_LOGS === 'true';
}

function redactSensitiveText(value) {
  return String(value)
    .replace(/bearer\s+[^\s,;]+/gi, 'Bearer [redacted]')
    .replace(/(authorization|api[-_ ]?key|token|password)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]');
}

function sanitizeErrorMessage(value) {
  if (!value) return null;
  return redactSensitiveText(value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function redactDebugDetails(value) {
  if (typeof value === 'string') return redactSensitiveText(value);
  if (Array.isArray(value)) return value.map(redactDebugDetails);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      /authorization|api[-_]?key|token|password/i.test(key) ? '[redacted]' : redactDebugDetails(item),
    ])
  );
}

function safeMetadata(metadata = {}) {
  return Object.fromEntries(
    Object.entries(metadata)
      .filter(([key, value]) => SAFE_METADATA_KEYS.has(key) && value !== undefined)
      .map(([key, value]) => [key, key === 'message' ? sanitizeErrorMessage(value) : value])
  );
}

function logPortfolioAiEvent(logger, metadata, details) {
  if (!logger || typeof logger.info !== 'function') return;
  logger.info('portfolio_ai %s', JSON.stringify(safeMetadata(metadata)));
  if (details && isPortfolioAiDebugEnabled()) {
    logger.info('portfolio_ai_debug %s', JSON.stringify(redactDebugDetails(details)));
  }
}

module.exports = {
  isPortfolioAiDebugEnabled,
  logPortfolioAiEvent,
  redactSensitiveText,
  sanitizeErrorMessage,
};
