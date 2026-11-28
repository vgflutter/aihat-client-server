jest.mock('./eodhdClient', () => ({ eodhdGet: jest.fn() }));
const { eodhdGet } = require('./eodhdClient');
const { fetchEodhdEtfData } = require('./eodhdEtfData');

const isin = 'IE00BYM11K57';
const primary = { ISIN: isin, Company_Name: 'Current issuer', Holdings: {}, World_Regions: {}, Sector_Weights: {} };
const alternative = {
  General: { Type: 'ETF', UpdatedAt: '2025-05-10' },
  ETF_Data: {
    ISIN: isin,
    Company_Name: 'Previous issuer',
    Holdings: {
      'AAA.US': { Name: 'AAA', Sector: 'Technology', 'Assets_%': 20 },
      'BBB.US': { Name: 'BBB', Sector: 'Industrials', 'Assets_%': 11.7 },
    },
    World_Regions: { Europe: { 'Equity_%': 40 }, 'North America': { 'Equity_%': 60 } },
    Sector_Weights: { Technology: { 'Equity_%': 60 }, Industrials: { 'Equity_%': 40 } },
  },
};

function provider({
  current = primary,
  mappings = [
    { symbol: 'ACWIE.SW', isin },
    { symbol: 'ACWIE_old.SW', isin },
  ],
  records = { 'ACWIE_old.SW': alternative },
  mappingError = false,
} = {}) {
  eodhdGet.mockImplementation(async (path, params) => {
    if (params?.filter === 'ETF_Data') return current;
    if (path === '/id-mapping') {
      if (mappingError) throw new Error('Mapping unavailable');
      return { data: mappings };
    }
    const symbol = decodeURIComponent(path.split('/').pop());
    if (!records[symbol]) throw new Error('No alternative record');
    return records[symbol];
  });
}

beforeEach(() => eodhdGet.mockReset());

test('recovers missing composition with explicit identity, source date and partial coverage', async () => {
  provider();
  const result = await fetchEodhdEtfData('ACWIE.SW', { fallback: true });
  expect(result.info.name).toBe('Current issuer');
  expect(result.holdings).toHaveLength(2);
  expect(result.dataSources).toHaveLength(3);
  expect(result.dataSources[0]).toMatchObject({
    requestedSymbol: 'ACWIE.SW',
    sourceSymbol: 'ACWIE_old.SW',
    isin,
    recordUpdatedAt: '2025-05-10',
    compositionAsOf: null,
    legacyRecord: true,
    fallback: true,
    coveragePct: 31.7,
  });
  expect(eodhdGet).toHaveBeenCalledWith('/v1.1/fundamentals/ACWIE_old.SW');
});

test('pricing/classification callers do not enable fallback implicitly', async () => {
  provider();
  const result = await fetchEodhdEtfData('ACWIE.SW');
  expect(result.holdings).toEqual([]);
  expect(eodhdGet).toHaveBeenCalledTimes(1);
});

test('a complete required section makes no ID mapping request', async () => {
  provider({ current: alternative.ETF_Data });
  await fetchEodhdEtfData('ACWIE.SW', { fallback: true, sections: ['holdings'] });
  expect(eodhdGet).toHaveBeenCalledTimes(1);
});

test('available partial current data is never overwritten by an alternative', async () => {
  const current = {
    ...primary,
    Holdings: { 'CURRENT.US': { Name: 'Current company', Sector: 'Technology', 'Assets_%': 5 } },
  };
  provider({ current });
  const result = await fetchEodhdEtfData('ACWIE.SW', { fallback: true });
  expect(result.holdings[0].symbol).toBe('CURRENT.US');
  expect(result.dataSources.map((source) => source.section)).not.toContain('holdings');
  expect(current.Holdings['CURRENT.US']['Assets_%']).toBe(5);
});

test('mapping from another share class cannot provide composition', async () => {
  provider({ mappings: [{ symbol: 'OTHER.SW', isin: 'IE00BYM11L64' }], records: { 'OTHER.SW': alternative } });
  const result = await fetchEodhdEtfData('ACWIE.SW', { fallback: true });
  expect(result.holdings).toEqual([]);
  expect(eodhdGet).toHaveBeenCalledTimes(2);
});

test.each([
  ['ETF ISIN mismatch', { ...alternative, ETF_Data: { ...alternative.ETF_Data, ISIN: 'IE00BYM11L64' } }],
  ['General ISIN mismatch', { ...alternative, General: { ...alternative.General, ISIN: 'IE00BYM11L64' } }],
  ['non-fund record', { ...alternative, General: { ...alternative.General, Type: 'Common Stock' } }],
])('%s rejects an apparently complete alternative', async (_label, record) => {
  provider({ records: { 'ACWIE_old.SW': record } });
  const result = await fetchEodhdEtfData('ACWIE.SW', { fallback: true });
  expect(result.holdings).toEqual([]);
  expect(result.dataSources).toBeUndefined();
});

test('a supplied portfolio ISIN must match the current ETF record', async () => {
  provider();
  const result = await fetchEodhdEtfData('ACWIE.SW', { fallback: true, expectedIsin: 'IE00BYM11L64' });
  expect(result.holdings).toEqual([]);
  expect(eodhdGet).toHaveBeenCalledTimes(1);
});

test('unknown current identity does not search other funds', async () => {
  provider({ current: { Holdings: {} } });
  const result = await fetchEodhdEtfData('ACWIE.SW', { fallback: true });
  expect(result.holdings).toEqual([]);
  expect(eodhdGet).toHaveBeenCalledTimes(1);
});

test('mapping/provider failure leaves the original section available', async () => {
  provider({ mappingError: true });
  const result = await fetchEodhdEtfData('ACWIE.SW', { fallback: true });
  expect(result.info.name).toBe('Current issuer');
  expect(result.holdings).toEqual([]);
});

test('unknown source dates stay explicitly unknown', async () => {
  provider({ records: { 'ACWIE_old.SW': { ...alternative, General: { Type: 'ETF', UpdatedAt: '2025-02-31' } } } });
  const result = await fetchEodhdEtfData('ACWIE.SW', { fallback: true });
  expect(result.dataSources[0].recordUpdatedAt).toBeNull();
  expect(result.dataSources[0].compositionAsOf).toBeNull();
});

test('a current alternative is preferred over the legacy record', async () => {
  const currentAlternative = { ...alternative, General: { Type: 'ETF', UpdatedAt: '2026-10-13' } };
  provider({
    mappings: [
      { symbol: 'ACWIE_old.SW', isin },
      { symbol: 'CURRENT.MI', isin },
    ],
    records: { 'ACWIE_old.SW': alternative, 'CURRENT.MI': currentAlternative },
  });
  const result = await fetchEodhdEtfData('ACWIE.SW', { fallback: true });
  expect(result.dataSources.every((source) => source.sourceSymbol === 'CURRENT.MI')).toBe(true);
});

test('fallback requests are bounded even if mapping supplies many records', async () => {
  provider({ mappings: Array.from({ length: 20 }, (_, index) => ({ symbol: `ALTERNATIVE${index}.SW`, isin })) });
  await fetchEodhdEtfData('ACWIE.SW', { fallback: true });
  expect(eodhdGet).toHaveBeenCalledTimes(8); // current, mapping, six alternative records
});

test('empty placeholder holdings do not block recovery of usable composition', async () => {
  provider({ current: { ...primary, Holdings: { placeholder: { Name: 'Unknown', 'Assets_%': null } } } });
  const result = await fetchEodhdEtfData('ACWIE.SW', { fallback: true, sections: ['holdings'] });
  expect(result.holdings[0].name).toBe('AAA');
});

test('impossible recovered coverage is rejected instead of being normalized', async () => {
  const oversized = {
    ...alternative,
    ETF_Data: { ...alternative.ETF_Data, Holdings: { 'AAA.US': { Name: 'AAA', 'Assets_%': 150 } } },
  };
  provider({ records: { 'ACWIE_old.SW': oversized } });
  const result = await fetchEodhdEtfData('ACWIE.SW', { fallback: true, sections: ['holdings'] });
  expect(result.holdings).toEqual([]);
});

test('the source date takes priority over an alias name that merely looks current', async () => {
  const olderCurrent = { ...alternative, General: { Type: 'ETF', UpdatedAt: '2024-01-01' } };
  provider({
    mappings: [
      { symbol: 'ACWIE_old.SW', isin },
      { symbol: 'CURRENT.MI', isin },
    ],
    records: { 'ACWIE_old.SW': alternative, 'CURRENT.MI': olderCurrent },
  });
  const result = await fetchEodhdEtfData('ACWIE.SW', { fallback: true });
  expect(result.dataSources.every((source) => source.sourceSymbol === 'ACWIE_old.SW')).toBe(true);
});
