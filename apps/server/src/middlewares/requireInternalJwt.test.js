jest.mock('jsonwebtoken', () => ({
  verify: jest.fn(),
}));
jest.mock('../config/logger', () => ({
  error: jest.fn(),
  warn: jest.fn(),
}));

const jwt = require('jsonwebtoken');
const logger = require('../config/logger');
const requireInternalJwt = require('./requireInternalJwt');

const ORIGINAL_ENV = { ...process.env };

const AUTH_PAYLOAD = {
  sub: 'user@example.com',
  email: 'user@example.com',
};

const VERIFY_OPTIONS = {
  issuer: 'lazylizard-next',
  audience: 'lazylizard-express',
};

function mockVerifyByTokenAndSecret() {
  jwt.verify.mockImplementation((token, secret) => {
    if (token === 'internal-token' && secret === 'internal-secret') return AUTH_PAYLOAD;
    if (token === 'legacy-token' && secret === 'legacy-secret') return AUTH_PAYLOAD;
    throw new Error('invalid signature');
  });
}

function createRequest(token) {
  return {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    app: { locals: { db: null } },
    originalUrl: '/api/v1/test',
    method: 'GET',
  };
}

function createResponse() {
  return {
    statusCode: null,
    body: null,
    status: jest.fn(function setStatus(code) {
      this.statusCode = code;
      return this;
    }),
    json: jest.fn(function sendJson(body) {
      this.body = body;
      return this;
    }),
  };
}

function invokeMiddleware(token) {
  const req = createRequest(token);
  const res = createResponse();
  const next = jest.fn();

  requireInternalJwt(req, res, next);

  return { req, res, next };
}

describe('requireInternalJwt secret selection', () => {
  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV };
    delete process.env.INTERNAL_JWT_SECRET;
    delete process.env.JWT_SECRET;
    jest.clearAllMocks();
    mockVerifyByTokenAndSecret();
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  it('authorizes tokens signed with INTERNAL_JWT_SECRET when only INTERNAL_JWT_SECRET is set', () => {
    process.env.INTERNAL_JWT_SECRET = 'internal-secret';

    const { req, res, next } = invokeMiddleware('internal-token');

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
    expect(jwt.verify).toHaveBeenCalledWith('internal-token', 'internal-secret', VERIFY_OPTIONS);
    expect(req.auth.email).toBe('user@example.com');
  });

  it('authorizes tokens signed with JWT_SECRET when only JWT_SECRET is set', () => {
    process.env.JWT_SECRET = 'legacy-secret';

    const { req, res, next } = invokeMiddleware('legacy-token');

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
    expect(jwt.verify).toHaveBeenCalledWith('legacy-token', 'legacy-secret', VERIFY_OPTIONS);
    expect(req.auth.email).toBe('user@example.com');
  });

  it('prefers INTERNAL_JWT_SECRET over JWT_SECRET when both are set', () => {
    process.env.INTERNAL_JWT_SECRET = 'internal-secret';
    process.env.JWT_SECRET = 'legacy-secret';

    const accepted = invokeMiddleware('internal-token');
    const rejected = invokeMiddleware('legacy-token');

    expect(accepted.next).toHaveBeenCalledTimes(1);
    expect(accepted.res.status).not.toHaveBeenCalled();
    expect(jwt.verify).toHaveBeenCalledWith('internal-token', 'internal-secret', VERIFY_OPTIONS);
    expect(jwt.verify).toHaveBeenCalledWith('legacy-token', 'internal-secret', VERIFY_OPTIONS);
    expect(rejected.next).not.toHaveBeenCalled();
    expect(rejected.res.status).toHaveBeenCalledWith(401);
    expect(rejected.res.body).toEqual({ error: 'Unauthorized' });
  });

  it('returns 500 when no internal JWT secret is configured', () => {
    const { res, next } = invokeMiddleware('internal-token');

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.body).toEqual({ error: 'Server misconfigured' });
    expect(jwt.verify).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith('INTERNAL_JWT_SECRET/JWT_SECRET is missing');
  });
});
