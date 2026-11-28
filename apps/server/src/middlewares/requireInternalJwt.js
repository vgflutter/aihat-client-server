// src/middlewares/requireInternalJwt.js
const jwt = require('jsonwebtoken');
const logger = require('../config/logger');
const { runWithE2ERequestContext } = require('../utils/e2eRequestContext');

function getInternalJwtSecret() {
  // INTERNAL_JWT_SECRET is the preferred secret for BFF -> backend tokens.
  // JWT_SECRET remains as backward-compatible fallback for existing deployments.
  return process.env.INTERNAL_JWT_SECRET || process.env.JWT_SECRET || '';
}

function requireInternalJwt(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const secret = getInternalJwtSecret();
    if (!secret) {
      logger.error('INTERNAL_JWT_SECRET/JWT_SECRET is missing');
      return res.status(500).json({ error: 'Server misconfigured' });
    }

    const payload = jwt.verify(token, secret, {
      issuer: 'lazylizard-next',
      audience: 'lazylizard-express',
    });

    req.auth = payload; // { sub, email, provider, providerAccountId, iat, exp }

    const rawTestRunId = req.headers['x-e2e-test-run-id'];
    let testRunId = '';
    if (typeof rawTestRunId === 'string') {
      testRunId = rawTestRunId.trim();
    } else if (Array.isArray(rawTestRunId)) {
      testRunId = rawTestRunId[0]?.trim() || '';
    }

    return runWithE2ERequestContext(
      {
        db: req.app?.locals?.db || null,
        endpoint: req.originalUrl || req.path || null,
        method: req.method || null,
        testRunId: testRunId || null,
        userEmail: payload.email || payload.sub || null,
      },
      () => next()
    );
  } catch (err) {
    logger.warn('internal jwt verify failed: %s', err?.message || String(err));
    return res.status(401).json({ error: 'Unauthorized' });
  }
}

module.exports = requireInternalJwt;
