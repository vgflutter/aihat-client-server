const { buildPortfolioWeightPctReader } = require('./portfolioWeightScale');

describe('buildPortfolioWeightPctReader', () => {
  test('keeps every row on the percentage scale when the complete vector sums to 100', () => {
    const holdings = [{ weight: 98.7 }, { weight: 0.56 }, { weight: 0.74 }];
    const readWeightPct = buildPortfolioWeightPctReader(holdings);

    expect(holdings.map(readWeightPct)).toEqual([98.7, 0.56, 0.74]);
  });

  test('converts every row together when the complete vector uses fractional weights', () => {
    const holdings = [{ weight: 0.6 }, { weight: 0.3951 }, { weight: 0.0049 }];
    const readWeightPct = buildPortfolioWeightPctReader(holdings);

    expect(holdings.map(readWeightPct)).toEqual([60, 39.51, 0.49]);
  });

  test('combines explicit percentage fields with fractional fallback fields', () => {
    const holdings = [{ weightPct: 60 }, { weight: 0.4 }];
    const readWeightPct = buildPortfolioWeightPctReader(holdings);

    expect(holdings.map(readWeightPct)).toEqual([60, 40]);
  });

  test('treats null and empty values as absent and supports an ordered fallback', () => {
    const holdings = [
      { weightPct: null, targetWeight: 99.26 },
      { weightPct: '', targetWeight: 0.74, weight: 74 },
    ];
    const readWeightPct = buildPortfolioWeightPctReader(holdings, {
      fallbackKeys: ['targetWeight', 'weight'],
    });

    expect(holdings.map(readWeightPct)).toEqual([99.26, 0.74]);
  });
});
