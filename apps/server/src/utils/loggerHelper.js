const logger = require('../config/logger');
const { redactSensitiveText } = require('./portfolioAiLogger');

const MAX_LOG_TEXT = 1200;
const MAX_LOG_ARRAY = 8;
const SENSITIVE_KEYS = new Set([
  'authorization',
  'apikey',
  'api_key',
  'cookie',
  'email',
  'emailnorm',
  'password',
  'passwordHash',
  'passwordhash',
  'rawToken',
  'rawtoken',
  'token',
  'useremail',
]);

function truncateText(value) {
  const text = redactSensitiveText(value);
  return text.length > MAX_LOG_TEXT ? `${text.slice(0, MAX_LOG_TEXT)}... [truncated:${text.length}]` : text;
}

function redact(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return truncateText(value);
  if (typeof value !== 'object') return value;
  if (depth >= 4) return '[max-depth]';

  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_LOG_ARRAY).map((item) => redact(item, depth + 1));
    if (value.length > MAX_LOG_ARRAY) items.push(`[+${value.length - MAX_LOG_ARRAY} more]`);
    return items;
  }

  return Object.entries(value).reduce((acc, [key, item]) => {
    acc[key] = SENSITIVE_KEYS.has(String(key).toLowerCase()) ? '[redacted]' : redact(item, depth + 1);
    return acc;
  }, {});
}

function safeJson(value) {
  try {
    return JSON.stringify(redact(value), null, 2);
  } catch (error) {
    return `[unserializable:${error?.message || String(error)}]`;
  }
}

const logRequest = (endpoint, req, prompt, response) => {
  logger.info(`${endpoint} status=%s`, response ? 'completed' : 'started');
  if (process.env.NODE_ENV === 'development' && process.env.PORTFOLIO_AI_DEBUG_LOGS === 'true') {
    logger.info(`${endpoint} REQUEST: %s`, safeJson(req));
    logger.info(`${endpoint} GENERATED PROMPT: %s`, truncateText(prompt || ''));
    logger.info(`${endpoint} RESPONSE: %s`, safeJson(response));
  }
};

module.exports = { logRequest };
