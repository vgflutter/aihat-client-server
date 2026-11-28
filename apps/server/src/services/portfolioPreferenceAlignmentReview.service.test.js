const {
  addPortfolioPreferenceDisclosureWarnings,
  buildPortfolioPreferenceAlignmentReview,
  buildPortfolioPreferenceRetryIssues,
  buildPortfolioPreferenceRetryPrompt,
  buildPreferencePriorityRows,
  loadPreferenceCandidateMetadata,
} = require('./portfolioPreferenceAlignmentReview.service');

describe('portfolio preference alignment review', () => {
  const candidates = [
    {
      i: 'IE000U9ODG19',
      l: 'Global Aerospace & Defence',
      preferenceThemeIds: ['defense_aerospace'],
    },
    {
      i: 'IE00BYTRRC02',
      l: 'World Industrials',
      preferenceThemeIds: [],
    },
  ];

  test('reports a recognized positive preference that the proposal did not represent', () => {
    const priorityRows = buildPreferencePriorityRows({
      candidates,
      preferenceTags: ['defense_aerospace'],
    });
    const review = buildPortfolioPreferenceAlignmentReview({
      proposal: { holdings: [{ isin: 'IE00B4L5Y983' }] },
      priorityRows,
    });

    expect(priorityRows).toEqual([expect.objectContaining({ isin: 'IE000U9ODG19', tag: 'defense_aerospace' })]);
    expect(review.status).toBe('deviations');
    expect(review.deviations).toEqual([
      expect.objectContaining({
        code: 'EXPLICIT_PREFERENCE_NOT_REPRESENTED',
        tag: 'defense_aerospace',
        candidateIsins: ['IE000U9ODG19'],
        reasonCode: 'ELIGIBLE_NOT_SELECTED',
      }),
    ]);
  });

  test('marks the preference aligned when one eligible alternative is selected', () => {
    const priorityRows = buildPreferencePriorityRows({ candidates, preferenceTags: ['defense_aerospace'] });
    const review = buildPortfolioPreferenceAlignmentReview({
      proposal: { holdings: [{ isin: 'IE000U9ODG19' }] },
      priorityRows,
    });

    expect(review.status).toBe('aligned');
    expect(review.deviations).toEqual([]);
    expect(review.recognizedPreferences[0].representedBy).toEqual(['IE000U9ODG19']);
  });

  test('turns an unmet preference into a soft retry issue with eligible candidates', () => {
    const review = buildPortfolioPreferenceAlignmentReview({
      proposal: { holdings: [{ isin: 'IE00B4L5Y983' }] },
      priorityRows: buildPreferencePriorityRows({ candidates, preferenceTags: ['defense_aerospace'] }),
    });

    expect(buildPortfolioPreferenceRetryIssues(review)).toEqual([
      expect.objectContaining({
        code: 'EXPLICIT_PREFERENCE_NOT_REPRESENTED',
        source: 'preference_alignment',
        severity: 'soft',
        retryable: true,
        retryKind: 'preference_alignment',
        candidateIsins: ['IE000U9ODG19'],
      }),
    ]);
  });

  test('keeps every originally requested preference in the review without retrying blocked preferences', () => {
    const review = buildPortfolioPreferenceAlignmentReview({
      proposal: { holdings: [{ isin: 'IE000U9ODG19' }] },
      priorityRows: buildPreferencePriorityRows({ candidates, preferenceTags: ['defense_aerospace'] }),
      preferenceTags: ['defense_aerospace', 'healthcare'],
    });

    expect(review.status).toBe('deviations');
    expect(review.recognizedPreferences).toEqual([
      expect.objectContaining({
        tag: 'defense_aerospace',
        represented: true,
        reasonCode: null,
      }),
      expect.objectContaining({
        tag: 'healthcare',
        represented: false,
        reasonCode: 'NO_ELIGIBLE_CANDIDATE_AFTER_RULES',
      }),
    ]);
    expect(review.deviations).toEqual([
      expect.objectContaining({
        tag: 'healthcare',
        reasonCode: 'NO_ELIGIBLE_CANDIDATE_AFTER_RULES',
      }),
    ]);
    expect(buildPortfolioPreferenceRetryIssues(review)).toEqual([]);
  });

  test('builds a one-time retry prompt that freezes allocation and names eligible ISINs', () => {
    const retryPrompt = buildPortfolioPreferenceRetryPrompt(
      'ORIGINAL_PROMPT',
      [
        {
          code: 'EXPLICIT_PREFERENCE_NOT_REPRESENTED',
          tag: 'defense_aerospace',
          candidateIsins: ['IE000U9ODG19'],
          candidateLabels: ['Global Aerospace & Defence'],
        },
      ],
      { proposal: { asset_allocation: { equities: 70, bonds: 30, commodities: 0, cash: 0 } } }
    );

    expect(retryPrompt).toContain('ONE-TIME PREFERENCE ALIGNMENT RETRY');
    expect(retryPrompt).toContain('IE000U9ODG19');
    expect(retryPrompt).toContain('defense_aerospace');
    expect(retryPrompt).toContain('preserve the exact asset-allocation percentages');
    expect(retryPrompt).toContain('"equities":70');
  });

  test('loads metadata only for the eligible shortlist', async () => {
    const toArray = jest
      .fn()
      .mockResolvedValue([{ _id: 'IE000U9ODG19', l: 'Defence', preferenceThemeIds: ['defense_aerospace'] }]);
    const find = jest.fn(() => ({ toArray }));
    const db = { collection: jest.fn(() => ({ find })) };

    const metadata = await loadPreferenceCandidateMetadata(db, candidates.slice(0, 1));

    expect(metadata.get('IE000U9ODG19')).toEqual(expect.objectContaining({ preferenceThemeIds: ['defense_aerospace'] }));
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ $or: expect.any(Array) }),
      expect.objectContaining({ projection: expect.objectContaining({ preferenceThemeIds: 1 }) })
    );
  });

  test('adds deterministic disclosures for unavailable and unresolved preferences', () => {
    const review = buildPortfolioPreferenceAlignmentReview({
      proposal: { holdings: [{ isin: 'IE00B4L5Y983' }] },
      priorityRows: buildPreferencePriorityRows({ candidates, preferenceTags: ['defense_aerospace'] }),
      preferenceTags: ['defense_aerospace', 'clean_energy'],
    });
    const proposal = addPortfolioPreferenceDisclosureWarnings(
      { warnings: ['Warning esistente'] },
      {
        review,
        preferenceTags: ['defense_aerospace', 'clean_energy'],
        contentLocale: 'it',
      }
    );

    expect(proposal.warnings).toEqual([
      'Warning esistente',
      'La preferenza "Difesa e aerospazio" non è rappresentata nella proposta finale; hanno prevalso gli altri vincoli di costruzione.',
      'La preferenza "Energia pulita" non è stata inclusa perché non compatibile con i vincoli di costruzione attuali.',
    ]);
  });

  test('does not add a warning when every requested preference is represented', () => {
    const review = buildPortfolioPreferenceAlignmentReview({
      proposal: { holdings: [{ isin: 'IE000U9ODG19' }] },
      priorityRows: buildPreferencePriorityRows({ candidates, preferenceTags: ['defense_aerospace'] }),
    });
    const proposal = { warnings: [] };

    expect(
      addPortfolioPreferenceDisclosureWarnings(proposal, {
        review,
        preferenceTags: ['defense_aerospace'],
        contentLocale: 'it',
      })
    ).toBe(proposal);
  });

  test('does not duplicate an existing client-facing warning for the same tag', () => {
    const proposal = {
      warnings: ['La preferenza Difesa e aerospazio non è stata inserita perché non compatibile con gli altri vincoli.'],
    };

    expect(
      addPortfolioPreferenceDisclosureWarnings(proposal, {
        review: { recognizedPreferences: [] },
        preferenceTags: ['defense_aerospace'],
        contentLocale: 'it',
      })
    ).toBe(proposal);
  });
});
