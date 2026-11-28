jest.mock('dotenv', () => ({
  config: jest.fn(),
}));

const ORIGINAL_ENV = { ...process.env };

function loadConfig(env) {
  jest.resetModules();
  process.env = {
    NODE_ENV: 'test',
    ...env,
  };
  // eslint-disable-next-line global-require
  return require('./config');
}

describe('config JWT secret validation', () => {
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  it('is valid with only INTERNAL_JWT_SECRET', () => {
    const config = loadConfig({ INTERNAL_JWT_SECRET: 'internal-secret' });

    expect(config.internalJwt.secret).toBe('internal-secret');
    expect(config.jwt.secret).toBe('internal-secret');
  });

  it('is valid with only JWT_SECRET', () => {
    const config = loadConfig({ JWT_SECRET: 'legacy-secret' });

    expect(config.internalJwt.secret).toBe('legacy-secret');
    expect(config.jwt.secret).toBe('legacy-secret');
  });

  it('fails when both INTERNAL_JWT_SECRET and JWT_SECRET are missing', () => {
    expect(() => loadConfig({})).toThrow(/INTERNAL_JWT_SECRET.*JWT_SECRET|JWT_SECRET.*INTERNAL_JWT_SECRET/);
  });

  it('prefers INTERNAL_JWT_SECRET for internal JWT when both secrets are present', () => {
    const config = loadConfig({
      INTERNAL_JWT_SECRET: 'internal-secret',
      JWT_SECRET: 'legacy-secret',
    });

    expect(config.internalJwt.secret).toBe('internal-secret');
    expect(config.jwt.secret).toBe('legacy-secret');
  });
});
