/**
 * Normalizza un ISIN mantenendo la semantica storica dei flussi portfolio:
 * uppercase e rimozione di tutti gli spazi, compresi quelli interni.
 */
function normalizePortfolioIsin(raw) {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/\s+/g, '').trim();
}

/**
 * Verifica solo la shape sintattica ISIN senza calcolare il check digit.
 */
function hasValidPortfolioIsinShape(isin) {
  return /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(String(isin || '').trim());
}

/**
 * Verifica il check digit ISIN usando l'algoritmo Luhn previsto dal formato.
 */
function hasValidPortfolioIsinCheckDigit(isin) {
  const code = String(isin || '')
    .trim()
    .toUpperCase();
  if (!hasValidPortfolioIsinShape(code)) return false;

  const body = code.slice(0, 11);
  const checkDigit = Number(code.slice(11));
  const expanded = body
    .split('')
    .map((ch) => {
      if (/[A-Z]/.test(ch)) return String(ch.charCodeAt(0) - 55);
      return ch;
    })
    .join('');

  let sum = 0;
  let shouldDouble = true;

  for (let i = expanded.length - 1; i >= 0; i -= 1) {
    let digit = Number(expanded[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit = Math.floor(digit / 10) + (digit % 10);
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }

  const computed = (10 - (sum % 10)) % 10;
  return computed === checkDigit;
}

module.exports = {
  hasValidPortfolioIsinCheckDigit,
  hasValidPortfolioIsinShape,
  normalizePortfolioIsin,
};
