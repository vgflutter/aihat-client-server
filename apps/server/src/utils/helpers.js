const logger = require('../config/logger');

function extractFirstJsonObject(input) {
  if (typeof input !== 'string') return null;

  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (start === -1) {
      if (ch === '{') {
        start = i;
        depth = 1;
      }
      continue;
    }

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      depth += 1;
      continue;
    }

    if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return input.slice(start, i + 1);
      }
    }
  }

  return null;
}

function normalizeJsonLikeString(input) {
  if (typeof input !== 'string') return '';

  return input
    .replace(/^\uFEFF/, '')
    .replace(/^json\s*\n/i, '')
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .replace(/[\u200B-\u200D\u2060]/g, '')
    .replace(/,\s*([}\]])/g, '$1')
    .trim();
}

function safeJsonParse(response) {
  try {
    return JSON.parse(response);
  } catch (error) {
    logger.error('Errore di parsing JSON iniziale: %s', error?.message || String(error));

    // Rimuove Markdown, caratteri invisibili e trailing commas tipici degli LLM
    const sanitizedResponse = normalizeJsonLikeString(response);

    try {
      return JSON.parse(sanitizedResponse);
    } catch (sanitizedError) {
      const extractedJson = extractFirstJsonObject(sanitizedResponse);
      if (extractedJson) {
        try {
          return JSON.parse(normalizeJsonLikeString(extractedJson));
        } catch (extractedError) {
          logger.error(
            'Errore di parsing JSON dopo estrazione oggetto: extracted=%s error=%s',
            extractedJson,
            extractedError?.message || String(extractedError)
          );
        }
      }

      logger.error(
        'Errore di parsing JSON dopo la pulizia: sanitized=%s error=%s',
        sanitizedResponse,
        sanitizedError?.message || String(sanitizedError)
      );
      throw new Error('La risposta di OpenAI non è un JSON valido.');
    }
  }
}

function removeConflictingISINs(data) {
  if (!data || typeof data !== 'object') return data;

  return Object.entries(data).reduce((acc, [category, categoryValue]) => {
    if (categoryValue && typeof categoryValue === 'object' && !Array.isArray(categoryValue)) {
      const seenISINs = new Set();

      acc[category] = Object.fromEntries(
        Object.entries(categoryValue).map(([subcategory, isins]) => [
          subcategory,
          Array.isArray(isins)
            ? isins.filter((isin) => {
                if (seenISINs.has(isin)) {
                  return false;
                }
                seenISINs.add(isin);
                return true;
              })
            : isins,
        ])
      );
    } else {
      acc[category] = categoryValue;
    }

    return acc;
  }, {});
}

function calculatePercentages(data, portfolio) {
  const result = {};

  const totalAmount = portfolio.reduce((sum, asset) => sum + asset.importo, 0);

  const dataSelf = removeConflictingISINs(data);

  Object.entries(dataSelf || {}).forEach(([category, isins]) => {
    if (Array.isArray(isins) && isins.length > 0) {
      const categoryAmount = isins.reduce((sum, isin) => {
        const asset = portfolio.find((a) => a.isin === isin);
        return asset ? sum + asset.importo : sum;
      }, 0);

      const percentage = totalAmount > 0 ? (categoryAmount / totalAmount) * 100 : 0;
      result[category] = parseFloat(percentage.toFixed(6)); // Precisione maggiore per ridurre errori di arrotondamento
    }
  });

  // Ora calcoliamo totalSum solo dopo che result è stato popolato
  const validCategories = Object.keys(result);
  const totalSum = validCategories.reduce((sum, category) => sum + result[category], 0);

  // Normalizzazione per ottenere esattamente 100%
  const diff = 100 - totalSum;

  if (Math.abs(diff) > 0.01 && validCategories.length > 0) {
    const numCategories = validCategories.length;
    const correctionPerCategory = diff / numCategories;

    // Distribuisci l'errore uniformemente su tutte le categorie
    validCategories.forEach((category) => {
      result[category] = parseFloat((result[category] + correctionPerCategory).toFixed(2));
    });

    // Ultimo controllo per evitare errori residui
    const finalSum = Object.values(result).reduce((sum, value) => sum + value, 0);
    if (finalSum !== 100) {
      const maxKey = validCategories.reduce((a, b) => (result[a] > result[b] ? a : b));
      result[maxKey] = parseFloat((result[maxKey] + (100 - finalSum)).toFixed(2));
    }
  }

  return result;
}

function removeEmptyArrays(obj) {
  if (Array.isArray(obj)) {
    return obj.length ? obj : undefined; // Se l'array è vuoto, rimuovilo
  }
  if (typeof obj === 'object' && obj !== null) {
    const cleanedObj = {};
    Object.entries(obj).forEach(([key, value]) => {
      const cleanedValue = removeEmptyArrays(value);
      if (cleanedValue !== undefined) {
        cleanedObj[key] = cleanedValue;
      }
    });
    return Object.keys(cleanedObj).length ? cleanedObj : undefined; // Se l'oggetto è vuoto, rimuovilo
  }
  return obj;
}

function sumPercentages(category) {
  const values = Object.values(category);

  if (values.length === 0) {
    return 0;
  }

  return values.reduce((acc, val) => acc + val, 0);
}

function filterAssetClassImpact(responseJson) {
  if (!responseJson || !responseJson.interest_rate_analysis || !responseJson.interest_rate_analysis.asset_class_impact) {
    return responseJson;
  }

  const filteredImpact = Object.entries(responseJson.interest_rate_analysis.asset_class_impact)
    .filter(([, data]) => data.impact_level !== 'NA')
    .reduce((acc, [key, value]) => {
      acc[key] = value;
      return acc;
    }, {});

  return {
    ...responseJson,
    interest_rate_analysis: {
      ...responseJson.interest_rate_analysis,
      asset_class_impact: filteredImpact,
    },
  };
}

module.exports = {
  safeJsonParse,
  calculatePercentages,
  removeEmptyArrays,
  sumPercentages,
  filterAssetClassImpact,
};
