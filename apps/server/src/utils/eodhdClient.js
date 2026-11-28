require('dotenv').config();

const EODHD_BASE_URL = 'https://eodhd.com/api';
const EODHD_TIMEOUT_MS = 12_000;
const EODHD_CACHE_COLLECTION = 'market_data_cache';
const EODHD_CACHE_TTLS_MS = Object.freeze({
  realTime: 5 * 60 * 1000,
  lastClose: 24 * 60 * 60 * 1000,
  history: 12 * 60 * 60 * 1000,
  fundamentals: 7 * 24 * 60 * 60 * 1000,
  mapping: 30 * 24 * 60 * 60 * 1000,
  rates: 12 * 60 * 60 * 1000,
  default: 15 * 60 * 1000,
});

let cacheDb = null;
const inFlightRequests = new Map();

class EodhdError extends Error {
  constructor(message, { code = 'EODHD_REQUEST_FAILED', status = null } = {}) {
    super(message);
    this.name = 'EodhdError';
    this.code = code;
    this.status = status;
  }
}

function requireToken() {
  const token = process.env.EODHD_API_TOKEN;
  if (!token) {
    throw new EodhdError('EODHD API token is not configured', { code: 'EODHD_TOKEN_MISSING' });
  }
  return token;
}

function buildUrl(pathname, params = {}) {
  const url = new URL(`${EODHD_BASE_URL}${pathname}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== null && value !== undefined && value !== '') url.searchParams.set(key, String(value));
  });
  url.searchParams.set('api_token', requireToken());
  url.searchParams.set('fmt', 'json');
  return url;
}

function hasProviderError(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  return Boolean(payload.error || payload.errors || payload.code === 401 || payload.code === 403);
}

function normalizeCacheParams(params = {}) {
  return Object.fromEntries(
    Object.entries(params)
      .filter(([, value]) => value !== null && value !== undefined && value !== '')
      .map(([key, value]) => [key, String(value)])
      .sort(([left], [right]) => left.localeCompare(right))
  );
}

function getEodhdCachePolicy(pathname, params = {}) {
  const normalizedPath = String(pathname || '').toLowerCase();
  if (normalizedPath.startsWith('/real-time/')) {
    return { kind: 'real_time', ttlMs: EODHD_CACHE_TTLS_MS.realTime };
  }
  if (normalizedPath.startsWith('/eod/')) {
    if (String(params?.filter || '').toLowerCase() === 'last_close') {
      return { kind: 'last_close', ttlMs: EODHD_CACHE_TTLS_MS.lastClose };
    }
    return { kind: 'history', ttlMs: EODHD_CACHE_TTLS_MS.history };
  }
  if (normalizedPath.startsWith('/v1.1/fundamentals/')) {
    return { kind: 'fundamentals', ttlMs: EODHD_CACHE_TTLS_MS.fundamentals };
  }
  if (normalizedPath === '/id-mapping') {
    return { kind: 'mapping', ttlMs: EODHD_CACHE_TTLS_MS.mapping };
  }
  if (normalizedPath.startsWith('/rates/')) {
    return { kind: 'rates', ttlMs: EODHD_CACHE_TTLS_MS.rates };
  }
  return { kind: 'default', ttlMs: EODHD_CACHE_TTLS_MS.default };
}

function buildEodhdCacheKey(pathname, params = {}) {
  const normalizedParams = normalizeCacheParams(params);
  const query = new URLSearchParams(normalizedParams).toString();
  return query ? `${pathname}?${query}` : String(pathname);
}

function configureEodhdCache(db) {
  cacheDb = db && typeof db.collection === 'function' ? db : null;
}

async function readFreshCache(cacheKey) {
  if (!cacheDb) return null;
  try {
    const cached = await cacheDb.collection(EODHD_CACHE_COLLECTION).findOne({
      provider: 'eodhd',
      cacheKey,
      expiresAt: { $gt: new Date() },
    });
    if (!cached || typeof cached.payloadJson !== 'string') return null;
    return { payload: JSON.parse(cached.payloadJson) };
  } catch {
    return null;
  }
}

async function writeCache({ cacheKey, kind, pathname, params, payload, ttlMs }) {
  if (!cacheDb) return;
  const now = new Date();
  try {
    await cacheDb.collection(EODHD_CACHE_COLLECTION).updateOne(
      { provider: 'eodhd', cacheKey },
      {
        $set: {
          provider: 'eodhd',
          cacheKey,
          kind,
          pathname,
          params: normalizeCacheParams(params),
          // JSON evita che chiavi provider con "." o "$" diventino campi Mongo non validi.
          payloadJson: JSON.stringify(payload),
          fetchedAt: now,
          expiresAt: new Date(now.getTime() + ttlMs),
        },
      },
      { upsert: true }
    );
  } catch {
    // La cache e' un'ottimizzazione: un errore Mongo non deve cambiare l'esito EODHD.
  }
}

async function fetchEodhd(pathname, params = {}) {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), EODHD_TIMEOUT_MS);
  try {
    const response = await fetch(buildUrl(pathname, params), { signal: ctrl.signal });
    if (!response.ok) {
      throw new EodhdError(`EODHD request failed with HTTP ${response.status}`, {
        code: 'EODHD_HTTP_ERROR',
        status: response.status,
      });
    }
    const payload = await response.json();
    if (hasProviderError(payload)) {
      throw new EodhdError('EODHD returned an error payload', { code: 'EODHD_PROVIDER_ERROR' });
    }
    return payload;
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new EodhdError('EODHD request timed out', { code: 'EODHD_TIMEOUT', status: 504 });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function eodhdGet(pathname, params = {}) {
  const cacheKey = buildEodhdCacheKey(pathname, params);
  const cached = await readFreshCache(cacheKey);
  if (cached) return cached.payload;

  if (inFlightRequests.has(cacheKey)) return inFlightRequests.get(cacheKey);

  const policy = getEodhdCachePolicy(pathname, params);
  const request = fetchEodhd(pathname, params)
    .then(async (payload) => {
      await writeCache({
        cacheKey,
        kind: policy.kind,
        pathname,
        params,
        payload,
        ttlMs: policy.ttlMs,
      });
      return payload;
    })
    .finally(() => {
      inFlightRequests.delete(cacheKey);
    });

  inFlightRequests.set(cacheKey, request);
  return request;
}

function resetEodhdCacheForTests() {
  cacheDb = null;
  inFlightRequests.clear();
}

module.exports = {
  EODHD_CACHE_COLLECTION,
  EODHD_CACHE_TTLS_MS,
  EodhdError,
  buildEodhdCacheKey,
  configureEodhdCache,
  eodhdGet,
  getEodhdCachePolicy,
  resetEodhdCacheForTests,
};
