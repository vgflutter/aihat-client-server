const { splitNarrativeSentences } = require('./narrativeSentences');

describe('shared narrative sentence boundaries', () => {
  test.each(['es.', 'p.es.', 'p. es.', 'e.g.', 'i.e.'])(
    'keeps %s with a capitalized example and separates the following sentence',
    (abbreviation) => {
      const first = `Monitorare i settori (${abbreviation} Real Estate) e le condizioni di finanziamento.`;
      const second = 'I tassi reali sono attualmente elevati.';
      expect(splitNarrativeSentences(`${first} ${second}`)).toEqual([first, second]);
    }
  );

  test('keeps the complete captured recommendation, including the qualification after its abbreviation', () => {
    const captured =
      'Introdurre regole di revisione periodica (p.es. trimestrale) che includano controllo della liquidità e conferma dei dati di rischio degli strumenti, con attenzione alla linea a bassa liquidità e alla concentrazione del 65% nella principale posizione.';
    expect(splitNarrativeSentences(captured)).toEqual([captured]);
  });

  test('preserves decimal rates, a semicolon condition and a final sentence without punctuation', () => {
    expect(splitNarrativeSentences('SOFR: 3.85%; it is a nominal rate. Real yields are not supplied')).toEqual([
      'SOFR: 3.85%; it is a nominal rate.',
      'Real yields are not supplied',
    ]);
  });

  test.each([null, undefined, '', '   '])('returns no fragments for empty input %s', (input) => {
    expect(splitNarrativeSentences(input)).toEqual([]);
  });
});
