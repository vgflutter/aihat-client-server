const sentenceSegmenter = new Intl.Segmenter("it", { granularity: "sentence" });

type CompactTextOptions = {
  // A layout target, not a hard cut: a complete qualifying sentence takes priority.
  maxChars?: number;
  maxSentences?: number;
};

export function compactNarrativeText(
  value: string,
  { maxSentences = 2 }: CompactTextOptions = {},
) {
  const compact = value.replace(/\s+/g, " ").trim();
  if (!compact) return "—";

  // Intl preserves decimals and trailing text without punctuation, but may
  // split abbreviations before an uppercase example in either language.
  let protectedPoint = "\uE000";
  while (compact.includes(protectedPoint)) protectedPoint += "\uE000";
  const protectedText = compact.replace(
    /\b(?:p\.\s*es\.|es\.|e\.\s*g\.|i\.\s*e\.)/gi,
    (abbreviation) => abbreviation.replaceAll(".", protectedPoint),
  );
  const sentences = Array.from(sentenceSegmenter.segment(protectedText), ({ segment }) =>
    segment.replaceAll(protectedPoint, ".").trim(),
  ).filter(Boolean);

  // Never shorten a sentence at a word, decimal point, abbreviation or semicolon:
  // its final clause (or the next sentence) can qualify the preceding statement.
  return sentences.slice(0, maxSentences).join(" ");
}
