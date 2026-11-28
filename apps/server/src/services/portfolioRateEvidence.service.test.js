const {
  buildRateEvidence,
  nominalRateSentence,
  createRateNarrativeValidator,
  buildPortfolioNarrativeEvidence,
  createPortfolioNarrativeValidator,
} = require('./portfolioRateEvidence.service');

describe('typed rate evidence and qualitative narrative boundary', () => {
  test('keeps the SOFR compounded index outside nominal percentages', () => {
    const evidence = buildRateEvidence(
      {
        referenceRates: [
          { code: 'SOFRINDEX', rateType: 'index', rate: 1.25976815, currency: 'USD', date: '2026-09-22' },
          { code: 'SOFR', rateType: 'overnight', rate: 3.85, currency: 'USD', date: '2026-09-21' },
        ],
      },
      'USD'
    );
    expect(evidence.nominalRates.map((row) => row.code)).toEqual(['SOFR']);
    expect(evidence.referenceIndices).toEqual([
      expect.objectContaining({ code: 'SOFRINDEX', value: 1.25976815, unit: 'index_points' }),
    ]);
    expect(evidence.referenceIndices[0].rate).toBeUndefined();
    expect(evidence.referenceIndices[0].basis).toBeUndefined();
    expect(nominalRateSentence(evidence, 'en')).toContain('SOFR (USD): 3.85%');
  });

  test.each([
    ['Il portafoglio è adatto a un profilo prudente, ma non garantisce rendimenti.', 'investor_profile'],
    [
      'Il peso del 45% rende il portafoglio sensibile a un singolo emittente, ma non garantisce rendimenti.',
      'issuer_exposure',
    ],
    ['La quotazione USD rende dominante il rischio dei tassi USA, ma non assicura stabilità.', 'geography_inference'],
  ])('does not mistake an unrelated negation for qualification: %s', (text, reason) => {
    const evidence = buildPortfolioNarrativeEvidence({
      enrichedHoldings: [
        { isin: 'GBPO', weight: 0.45 },
        { isin: 'OTHER', weight: 0.55 },
      ],
    });
    const validator = createPortfolioNarrativeValidator({ evidence, locale: 'it' });
    const result = validator.validate(text);
    expect(result).not.toBe(text);
    expect([...validator.rejected]).toEqual([reason]);
    expect(validator.validate(result)).toBe(result);
  });

  test('keeps explicit portfolio evidence distinct from issuer exposure and questionnaire suitability', () => {
    const evidence = buildPortfolioNarrativeEvidence({
      enrichedHoldings: [
        { isin: 'ACWI', assetClass: 'equity', weight: 75 },
        { isin: 'BOND', assetClass: 'bonds', weight: 22 },
        { isin: 'CRYPTO', assetClass: 'crypto', weight: 3 },
      ],
      investmentAllocation: {
        asset_class: { Equities: 75, Bonds: 22, Crypto: 3 },
        geography: { Europe: 20 },
        sectors: { Technology: 25 },
      },
    });
    expect(evidence.classifiedEquitiesWeightPct).toBe(75);
    expect(evidence.explicitCryptoWeightPct).toBe(3);
    expect(evidence.sectorExposure.weights).toEqual({ Technology: 25 });
    expect(evidence.positionConcentration).toMatchObject({ largestHoldingWeightPct: 75, issuerExposureAvailable: false });
    expect(evidence.investorProfile.available).toBe(false);
  });
  test.each([
    'I rendimenti reali sono oggi elevati e penalizzano l’oro.',
    'I tassi di interesse reali sono positivi e in aumento.',
    'US real yields are currently falling.',
  ])('replaces an unobserved current real-rate claim: %s', (text) => {
    const validator = createRateNarrativeValidator({ locale: 'it' });
    const result = validator.validate(text);
    expect(result).toContain('non sono ricavabili');
    expect(result).not.toBe(text);
    expect([...validator.rejected]).toEqual(['real_rate']);
  });

  test.each([
    ['it', 'Monitorare i settori sensibili ai tassi: Financial Services, Real Estate, Utilities e Technology.'],
    ['en', 'Financial Services and Real Estate can react differently to interest rates and valuation changes.'],
  ])('preserves the Real Estate sector without treating it as a real-rate claim (%s)', (locale, text) => {
    const validator = createRateNarrativeValidator({ locale });
    expect(validator.validate(text)).toBe(text);
    expect([...validator.rejected]).toEqual([]);
  });

  test('still rejects a real-yield observation in a sentence mentioning Real Estate', () => {
    const validator = createRateNarrativeValidator({ locale: 'en' });
    expect(validator.validate('Real Estate is exposed to rising real yields, but does not guarantee returns.')).toContain(
      'cannot be established'
    );
    expect([...validator.rejected]).toEqual(['real_rate']);
  });

  test.each(['p.es.', 'p. es.', 'e.g.', 'i.e.'])(
    'preserves an abbreviation (%s) without hiding an unsupported claim in the following sentence',
    (abbreviation) => {
      const first = `Monitor financing conditions (${abbreviation} Real Estate borrowing costs).`;
      const validator = createRateNarrativeValidator({ locale: 'en' });
      const result = validator.validate(`${first} Real yields are currently rising.`);
      expect(result).toContain(first);
      expect(result).not.toContain('Real yields are currently rising');
      expect([...validator.rejected]).toEqual(['real_rate']);
    }
  );

  test.each(['it', 'en'])('does not reclassify server-owned hedge cautions as missing geography (%s)', (locale) => {
    const rateValidator = createRateNarrativeValidator({ locale });
    const portfolioValidator = createPortfolioNarrativeValidator({
      evidence: buildPortfolioNarrativeEvidence({
        investmentAllocation: { geography: { Japan: 4.1174 } },
        diagnosisEvidence: { geography_lookthrough_coverage_weight_pct: 75 },
      }),
      locale,
    });
    const caution = rateValidator.validate('Irish domicile makes hedging expensive.');
    const repeatedRateValidator = createRateNarrativeValidator({ locale });
    expect(portfolioValidator.validate(caution)).toBe(caution);
    expect(repeatedRateValidator.validate(caution)).toBe(caution);
    expect([...portfolioValidator.rejected]).toEqual([]);
    expect([...repeatedRateValidator.rejected]).toEqual([]);
    // Matching the complete canonical sentence does not exempt appended claims.
    const falseInference =
      locale === 'en'
        ? ' Listing currency USD makes US interest rates the dominant exposure.'
        : ' La quotazione USD rende dominante il rischio dei tassi USA.';
    expect(portfolioValidator.validate(caution + falseInference)).not.toBe(caution + falseInference);
    expect([...portfolioValidator.rejected]).toEqual(['geography_inference']);
  });

  test.each([
    'Il tasso nominale della BCE oggi è 9,99.',
    'The portfolio has five funds and a yield of 7.',
    'Una variazione del 3% avrebbe un impatto limitato.',
  ])('omits numerical model statements even without a percent sign: %s', (text) => {
    const validator = createRateNarrativeValidator({ locale: 'en' });
    expect(validator.validate(text)).toBe('N/A');
    expect([...validator.rejected]).toEqual(['quantitative_prose']);
  });

  test('does not infer hedge costs from a currency pair or fund domicile', () => {
    const validator = createRateNarrativeValidator({ locale: 'it' });
    expect(
      validator.validate('La copertura EUR/GBP riduce il rendimento perché il differenziale dei tassi è sfavorevole.')
    ).toContain('costo della copertura valutaria non è disponibile');
    expect(validator.validate('Irish domicile makes hedging expensive.')).toContain('non si deduce dal domicilio');
  });

  describe('audit regressions: preserve the subject and useful qualitative explanations', () => {
    const holdings = [
      {
        isin: 'GB00BH4HKS39',
        name: 'Vodafone Group PLC',
        symbol: 'VOD.LSE',
        weight: 0.15,
        assetClass: 'equity',
        type: 'Common Stock',
      },
      { isin: 'IE000WNEYKM1', weight: 0.45, assetClass: 'cash', isEtf: true },
      { isin: 'IE00B4WXJK79', weight: 0.4, assetClass: 'bonds', isEtf: true },
    ];
    const issuerValidator = (rows = holdings, locale = 'it') =>
      createPortfolioNarrativeValidator({
        evidence: buildPortfolioNarrativeEvidence({ enrichedHoldings: rows }),
        locale,
      });

    test('retains the actual M25-17 equity rationale rather than replacing it with the 45% money-market fund', () => {
      const validator = issuerValidator();
      const text =
        'La sua volatilità osservata è elevata rispetto al profilo complessivo e il rischio è specifico di un solo emittente.';
      expect(
        validator.validate(text, {
          subject: 'Monitorare separatamente la componente azionaria concentrata con una soglia di rischio dedicata.',
        })
      ).toBe(text);
      expect([...validator.rejected]).toEqual([]);
    });

    test.each([
      ['it', 'Vodafone Group PLC pesa il 15% e comporta un rischio specifico del singolo emittente.'],
      ['en', 'Vodafone Group PLC represents 15% and carries single-issuer risk.'],
    ])('preserves a named, verified direct-stock issuer explanation (%s)', (locale, text) => {
      expect(issuerValidator(holdings, locale).validate(text)).toBe(text);
    });

    test.each([
      ['unverified type', { type: null }],
      ['equity fund', { type: 'ETF', isEtf: true }],
      ['fund despite stock type', { isFund: true }],
    ])('does not infer a direct issuer from an equity classification alone: %s', (_, changes) => {
      const validator = issuerValidator([{ ...holdings[0], ...changes }, ...holdings.slice(1)]);
      const text = 'Il rischio è specifico di un solo emittente.';
      const result = validator.validate(text, { subject: 'Monitorare la componente azionaria.' });
      expect(result).not.toBe(text);
      expect(result).not.toMatch(/45%|look.?through|coverage/i);
      expect([...validator.rejected]).toEqual(['issuer_exposure']);
    });

    test.each([
      ['it', 'L’intero portafoglio è esposto a un solo emittente.'],
      ['en', 'The entire portfolio is exposed to a single issuer.'],
      ['it', 'Il portafoglio concentra il rischio su un solo emittente.'],
      ['en', 'Portfolio concentration is in a single issuer.'],
      ['it', 'Tutti gli investimenti sono esposti a un solo emittente.'],
      ['en', 'All investments are exposed to a single issuer.'],
      ['it', 'Tutte le posizioni dipendono da un solo emittente.'],
      ['en', 'All of the holdings are exposed to a single issuer.'],
      ['it', 'L’intero capitale è esposto a un solo emittente.'],
      ['en', 'The entire capital is exposed to a single issuer.'],
    ])('a named stock does not establish portfolio-wide issuer exposure (%s)', (locale, text) => {
      const validator = issuerValidator(holdings, locale);
      const result = validator.validate(text, { subject: 'Monitor Vodafone Group PLC.' });
      expect(result).toBe(
        locale === 'en'
          ? 'Assessing concentration in individual issuers requires information on the securities held.'
          : 'Per valutare la concentrazione sui singoli emittenti servono dati sui titoli detenuti.'
      );
      expect([...validator.rejected]).toEqual(['issuer_exposure']);
    });

    test.each([
      ['it', 'Il rischio è specifico di un solo emittente.'],
      ['en', 'It carries single-issuer risk.'],
    ])('keeps issuer risk scoped to the named direct stock (%s)', (locale, text) => {
      expect(issuerValidator(holdings, locale).validate(text, { subject: 'Monitor Vodafone Group PLC.' })).toBe(text);
    });

    test('does not exempt an unrelated fund or the wrong weight because a direct stock also exists', () => {
      const validator = issuerValidator();
      const text = 'Il rischio è specifico di un solo emittente.';
      expect(validator.validate(text, { subject: 'Monitorare il fondo nella posizione maggiore.' })).not.toBe(text);
      expect(
        validator.validate('Vodafone Group PLC pesa il 45% e concentra il rischio su un solo emittente.')
      ).not.toContain('45%');
    });

    test('requires an identified subject when there are multiple direct equity positions', () => {
      const validator = issuerValidator([
        ...holdings,
        { ...holdings[0], isin: 'OTHER', name: 'Other Corp', symbol: 'OTHER.US', weight: 0.1 },
      ]);
      const text = 'Il rischio è specifico di un solo emittente.';
      expect(validator.validate(text, { subject: 'Monitorare la componente azionaria.' })).not.toBe(text);
    });

    test.each([
      'La quota azionaria è quotata in USD e l’underlying currency lookthrough è assente, quindi movimenti del dollaro possono alterare il profilo di rischio-rendimento.',
      'The equity fund is listed in USD, so dollar movements can alter its risk-return profile.',
      'La quotazione in USD rende il fondo esposto al cambio USD/EUR.',
      'The fund is listed in USD and therefore carries USD currency risk.',
    ])('rejects the M25-03 deduction of economic FX risk from quote currency: %s', (text) => {
      const validator = issuerValidator();
      const result = validator.validate(text);
      expect(result).not.toBe(text);
      expect(result).not.toMatch(/look.?through|coverage/i);
      expect([...validator.rejected]).toEqual(['geography_inference']);
    });

    test.each([
      'La valuta di quotazione non misura l’esposizione economica sottostante e non vi sono evidenze di copertura esplicita.',
      'Listing currency does not measure underlying economic exposure.',
      'L’ETF è quotato in USD.',
    ])('keeps a correct limitation or neutral quotation fact: %s', (text) => {
      expect(issuerValidator().validate(text)).toBe(text);
    });

    test.each([
      'La copertura valutaria può ridurre il rischio di cambio, ma non elimina il rischio tassi.',
      'Monitorare i tassi e documentare la politica di copertura valutaria.',
      "L'esposizione giapponese è limitata ma potrebbe subire impatti dal mutamento di politica locale e dalle fluttuazioni valutarie; la copertura della valuta sottostante non è disponibile per quantificare l'effetto.",
      'Documentare formalmente l’esposizione valutaria effettiva e una policy di copertura prima di assumere posizioni in valute diverse dall’EUR; motivo: la copertura esplicita non è fornita e l’esposizione valutaria potrebbe amplificare l’impatto dei tassi.',
      'Currency hedging can reduce exchange-rate fluctuations without eliminating interest-rate risk.',
      'Obtain hedging cost data before assessing the effect on returns.',
      'Hedging costs can reduce returns.',
      'I costi della copertura valutaria non sono disponibili.',
      'Currency hedging does not protect bond prices from rising interest rates.',
      'La copertura valutaria non protegge i prezzi obbligazionari dal rialzo dei tassi.',
      'Currency hedging protects against exchange-rate fluctuations.',
      'Currency hedging protects against exchange rates moving adversely.',
      "Currency hedging doesn't protect bond prices from rising interest rates.",
      'Currency hedging cannot protect bond prices from rising interest rates.',
      'La copertura valutaria protegge dal rischio di cambio.',
      'La copertura valutaria non può proteggere i prezzi obbligazionari dal rialzo dei tassi.',
      'Currency hedging does not fully eliminate interest-rate risk.',
      'Currency hedging can reduce exchange-rate risk but does not eliminate interest-rate risk.',
      'La copertura valutaria può ridurre il rischio di cambio, ma non può eliminare il rischio tassi.',
    ])('does not replace a valid hedge observation or monitoring action with a cost disclaimer: %s', (text) => {
      const validator = createRateNarrativeValidator({ locale: 'it' });
      expect(validator.validate(text)).toBe(text);
      expect([...validator.rejected]).toEqual([]);
    });

    test.each(['La copertura valutaria elimina il rischio tassi.', 'Currency hedging removes interest-rate risk.'])(
      'retains the guard against confusing FX hedging with rate protection: %s',
      (text) => {
        const validator = createRateNarrativeValidator({ locale: 'en' });
        expect(validator.validate(text)).toContain('does not remove interest-rate risk');
        expect([...validator.rejected]).toEqual(['hedge_interest_rate']);
      }
    );

    test.each([
      ['en', 'Currency hedging fully protects bond prices from rising interest rates.'],
      ['en', 'Currency hedging shields bonds from rate increases.'],
      ['it', 'La copertura valutaria protegge i prezzi obbligazionari dal rialzo dei tassi.'],
      ['it', 'La copertura valutaria può proteggere dai tassi in aumento.'],
      ['en', 'Currency hedging does not remove all risks, but protects bonds from rising interest rates.'],
      ['en', 'Currency hedging does not eliminate liquidity risk, but eliminates interest-rate risk.'],
      ['it', 'La copertura valutaria non elimina il rischio di credito, ma elimina il rischio tassi.'],
      ['en', 'Currency hedging removes interest-rate risk but does not remove credit risk.'],
      ['it', 'La copertura valutaria elimina il rischio tassi, ma non elimina il rischio di credito.'],
      ['en', 'Currency hedging does not eliminate credit risk but eliminates interest-rate risk.'],
      ['en', 'Currency hedging does not remove credit risk; it removes interest-rate risk.'],
    ])('rejects alternate claims of FX protection against rates (%s)', (locale, text) => {
      const validator = createRateNarrativeValidator({ locale });
      expect(validator.validate(text)).toBe(
        locale === 'en'
          ? 'Currency hedging can reduce exchange-rate risk, but does not remove interest-rate risk.'
          : 'La copertura valutaria può ridurre il rischio di cambio, ma non elimina il rischio tassi.'
      );
      expect([...validator.rejected]).toEqual(['hedge_interest_rate']);
    });

    test('retains correct sentences around an unsupported hedge-cost claim and emits one compact caution', () => {
      const validator = createRateNarrativeValidator({ locale: 'en' });
      const first = 'Monitor the money-market allocation as policy rates change.';
      const last = 'Currency hedging does not remove interest-rate risk.';
      const result = validator.validate(`${first} Irish domicile makes hedging expensive. Hedging is costly. ${last}`);
      expect(result).toContain(first);
      expect(result).toContain(last);
      expect(result.match(/cost is unavailable/g)).toHaveLength(1);
      expect(result).not.toContain('expensive');
    });

    test.each([
      'Il costo della copertura valutaria non è noto, ma la copertura è costosa.',
      'Hedging cost is unknown; hedging is costly.',
      'Currency hedging reduces returns, but does not guarantee stability.',
    ])('an unrelated caution does not excuse an asserted hedge cost: %s', (text) => {
      const validator = createRateNarrativeValidator({ locale: 'en' });
      expect(validator.validate(text)).not.toBe(text);
      expect([...validator.rejected]).toEqual(['hedge_cost']);
    });
  });

  test('keeps negative nominal data and source dates exactly, without using them as real rates', () => {
    const evidence = buildRateEvidence(
      {
        provider: 'eodhd',
        referenceRates: [
          { code: 'SARON', rate: -0.047, currency: 'CHF', date: '2026-09-21', source: 'SNB' },
          { code: 'INVALID', rate: null, date: '2026-09-21' },
        ],
      },
      'CHF'
    );
    expect(evidence.nominalRates).toHaveLength(1);
    expect(evidence.realRates.available).toBe(false);
    expect(nominalRateSentence(evidence, 'en')).toBe(
      'Nominal reference rate SARON (CHF): -0.047% as of 2026-09-21, source SNB.'
    );
  });
});
