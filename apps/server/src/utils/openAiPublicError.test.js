const { openAiPublicError } = require('./openAiPublicError');
describe('public OpenAI profile errors', () => {
  test.each([
    [{ status: 429, providerCode: 'insufficient_quota' }, /credito|spesa/i],
    [{ status: 429, providerCode: 'rate_limit_exceeded' }, /temporaneo/i],
    [{ status: 401, providerCode: 'invalid_api_key' }, /chiave.*valida/i],
    [{ status: 403, providerCode: 'permission_denied' }, /permessi/i],
    [{ status: 404, providerCode: 'model_not_found' }, /accesso.*modello/i],
    [{ isTimeout: true, code: 'ETIMEDOUT' }, /tempo previsto/i],
    [{ code: 'ENOTFOUND' }, /connessione/i],
    [{ status: 503 }, /momento/i],
  ])('classifies %j without returning raw provider details', (error, expected) => {
    const result = openAiPublicError({ ...error, providerMessage: 'secret-key-and-private-data' });
    expect(result.message).toMatch(expected);
    expect(JSON.stringify(result)).not.toContain('secret-key-and-private-data');
    expect(result.providerStatus).toBe(error.status || null);
  });
});
