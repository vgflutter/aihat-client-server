const sentenceSegmenter = new Intl.Segmenter('it', { granularity: 'sentence' });

/** Share sentence boundaries between prose compaction and evidence validation. */
function splitNarrativeSentences(value) {
  if (typeof value !== 'string' || !value.trim()) return [];
  // Intl handles decimal points, but can split e.g. before an uppercase example.
  // Protect only these known abbreviations, leaving subsequent sentences intact.
  const protectedPoint = '\uE000';
  const protectedText = value.replace(/\b(?:p\.\s*es\.|es\.|e\.\s*g\.|i\.\s*e\.)/gi, (abbreviation) =>
    abbreviation.replaceAll('.', protectedPoint)
  );
  return Array.from(sentenceSegmenter.segment(protectedText), ({ segment }) =>
    segment.replaceAll(protectedPoint, '.').trim()
  ).filter(Boolean);
}

module.exports = { splitNarrativeSentences };
