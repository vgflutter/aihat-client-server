const PORTFOLIO_SCREENSHOT_MIME_TYPES = new Set(['image/jpeg', 'image/png']);
const PORTFOLIO_SCREENSHOT_EXTENSIONS = new Map([
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.png', 'image/png'],
]);

function fileNameOf(file) {
  return typeof file?.originalname === 'string' ? file.originalname.trim() : '';
}

function portfolioScreenshotMimeType(file) {
  const mimeType = typeof file?.mimetype === 'string' ? file.mimetype.trim().toLowerCase() : '';
  if (PORTFOLIO_SCREENSHOT_MIME_TYPES.has(mimeType)) return mimeType;

  const fileName = fileNameOf(file).toLowerCase();
  const extension = [...PORTFOLIO_SCREENSHOT_EXTENSIONS.keys()].find((candidate) => fileName.endsWith(candidate));
  return extension ? PORTFOLIO_SCREENSHOT_EXTENSIONS.get(extension) : null;
}

function isPortfolioScreenshot(file) {
  return portfolioScreenshotMimeType(file) !== null;
}

function isPdf(file) {
  const mimeType = typeof file?.mimetype === 'string' ? file.mimetype.toLowerCase() : '';
  return mimeType.includes('pdf') || fileNameOf(file).toLowerCase().endsWith('.pdf');
}

function visualInputForFile(file) {
  if (!Buffer.isBuffer(file?.buffer) || !file.buffer.length) {
    const error = new Error('The uploaded document is empty.');
    error.statusCode = 400;
    throw error;
  }

  if (isPdf(file)) {
    return {
      type: 'input_file',
      filename: fileNameOf(file) || 'portfolio.pdf',
      file_data: `data:application/pdf;base64,${file.buffer.toString('base64')}`,
      detail: 'high',
    };
  }

  const mimeType = portfolioScreenshotMimeType(file);
  if (!mimeType) {
    const error = new Error('Unsupported screenshot type. Upload PNG or JPG images.');
    error.statusCode = 415;
    throw error;
  }

  return {
    type: 'input_image',
    image_url: `data:${mimeType};base64,${file.buffer.toString('base64')}`,
    detail: 'high',
  };
}

function portfolioPositionSchema() {
  return {
    type: 'json_schema',
    name: 'portfolio_visual_positions',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['positions'],
      properties: {
        positions: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['section', 'name', 'isin', 'amount', 'currency'],
            properties: {
              section: { type: 'string' },
              name: { type: 'string' },
              isin: { type: 'string' },
              amount: { type: 'string' },
              currency: { type: 'string' },
            },
          },
        },
      },
    },
  };
}

function positionsToDelimitedText(positions) {
  const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const seenRows = new Set();
  const rows = [];

  (Array.isArray(positions) ? positions : []).forEach((position) => {
    const section = typeof position?.section === 'string' ? position.section.trim() : '';
    const name = typeof position?.name === 'string' ? position.name.trim() : '';
    const isin = typeof position?.isin === 'string' ? position.isin.trim().toUpperCase().replace(/\s+/g, '') : '';
    const amount = typeof position?.amount === 'string' ? position.amount.trim() : '';
    const currency = typeof position?.currency === 'string' ? position.currency.trim().toUpperCase() : '';
    if (!isin) return;

    const fingerprint = [isin, amount, currency].join('\u0000');
    if (seenRows.has(fingerprint)) return;
    seenRows.add(fingerprint);
    rows.push([section, name, isin, amount, currency].map(csvCell).join(';'));
  });

  return ['Tipologia;Nome;ISIN;Controvalore;Valuta', ...rows].join('\n');
}

async function extractPortfolioTextFromVisualFiles({
  files,
  openAiKey,
  timeoutMs,
  model = 'gpt-5.6-terra',
  extractResponseText,
}) {
  // Loaded only when visual extraction is used, so deterministic imports do not initialize the HTTP client.
  // eslint-disable-next-line global-require
  const axios = require('axios');
  const visualFiles = Array.isArray(files) ? files : [];
  if (!visualFiles.length) {
    const error = new Error('At least one PDF or screenshot is required.');
    error.statusCode = 400;
    throw error;
  }

  try {
    const response = await axios.post(
      'https://api.openai.com/v1/responses',
      {
        model,
        store: false,
        reasoning: { effort: 'low' },
        text: { format: portfolioPositionSchema() },
        input: [
          {
            role: 'user',
            content: [
              ...visualFiles.map(visualInputForFile),
              {
                type: 'input_text',
                text: [
                  'Estrai esclusivamente le posizioni finanziarie visibili nei documenti o negli screenshot.',
                  'Le immagini possono essere ruotate: orientale correttamente prima della lettura.',
                  'Più screenshot possono contenere righe sovrapposte: restituisci una sola volta le posizioni identiche.',
                  'Nei documenti bancari cerca soprattutto le pagine di dettaglio delle posizioni e leggi tutte le righe delle tabelle.',
                  'Per section usa l’intestazione della sezione presente nel documento.',
                  'Per amount usa il controvalore o importo della posizione, non prezzo, quantità o percentuale.',
                  'Trascrivi l’ISIN esattamente come visibile. Non correggere, completare o inferire dati illeggibili.',
                ].join(' '),
              },
            ],
          },
        ],
      },
      {
        timeout: timeoutMs,
        headers: {
          Authorization: `Bearer ${openAiKey}`,
          'Content-Type': 'application/json',
        },
      }
    );

    const text = extractResponseText(response.data);
    if (!text) throw new Error('Risposta OCR OpenAI senza testo utile');
    const parsed = JSON.parse(text);
    return positionsToDelimitedText(parsed?.positions);
  } catch (error) {
    if (error?.statusCode) throw error;

    const upstream = error.response?.data;
    const wrapped = new Error('Errore durante la lettura del documento importato');
    wrapped.provider = 'openai';
    wrapped.status = error.response?.status || null;
    wrapped.providerCode = upstream?.error?.code || null;
    wrapped.providerType = upstream?.error?.type || null;
    wrapped.providerMessage = upstream?.error?.message || error.message || null;
    wrapped.code = error.code || null;
    wrapped.isTimeout =
      error.code === 'ECONNABORTED' ||
      error.code === 'ETIMEDOUT' ||
      /timeout|timed out|aborted/i.test(String(error.message));
    wrapped.timeoutMs = timeoutMs;
    throw wrapped;
  }
}

module.exports = {
  extractPortfolioTextFromVisualFiles,
  isPortfolioScreenshot,
  portfolioScreenshotMimeType,
  positionsToDelimitedText,
};
