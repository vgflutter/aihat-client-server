const { loadUniverseForLLM } = require('./univers.service');

function createDb(pipelines) {
  return {
    collection(name) {
      if (name === 'universe_sets') {
        return {
          findOne: jest.fn(async () => ({ categories: [] })),
        };
      }
      if (name === 'universe_memberships') {
        return {
          aggregate: jest.fn((pipeline) => {
            pipelines.push(pipeline);
            return {
              toArray: jest.fn(async () => [{ i: 'IE00B4L5Y983', k: 'ETF_EQ', l: 'World', x: 3 }]),
            };
          }),
        };
      }
      throw new Error(`Unexpected collection ${name}`);
    },
  };
}

describe('loadUniverseForLLM compact projection', () => {
  test('adds asset and membership metadata only for includeMembershipMeta', async () => {
    const pipelines = [];
    const db = createDb(pipelines);

    await loadUniverseForLLM(db, { compact: true }, {});
    await loadUniverseForLLM(db, { compact: true, includeMembershipMeta: true }, {});

    const standardProject = pipelines[0].find((stage) => stage.$project).$project;
    const classificationProject = pipelines[1].find((stage) => stage.$project).$project;
    expect(pipelines[0][0]).toEqual(
      expect.objectContaining({
        $match: expect.objectContaining({ enabled: true }),
      })
    );
    expect(pipelines[1][0]).toEqual(
      expect.objectContaining({
        $match: expect.objectContaining({ enabled: true }),
      })
    );
    expect(standardProject).toEqual({
      _id: 0,
      i: '$a.isin',
      k: '$a.k',
      l: '$a.l',
      x: '$a.x',
    });
    expect(classificationProject).toEqual({
      ...standardProject,
      cat: '$categoryId',
      rank: 1,
      y: '$a.yield',
      qc: '$a.quoteCurrency',
      h: '$a.hedged',
      ht: '$a.hedgeTo',
      fee: '$a.fundMetrics.annualCostPct',
    });
  });
});
