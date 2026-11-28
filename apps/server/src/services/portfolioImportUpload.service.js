const MAX_PORTFOLIO_IMPORT_FILES = 5;
const MAX_PORTFOLIO_IMPORT_BYTES = 8 * 1024 * 1024;

const { isPortfolioScreenshot } = require('./portfolioImportVision.service');

function importFileSize(file) {
  if (Number.isFinite(file?.size)) return Number(file.size);
  return Buffer.isBuffer(file?.buffer) ? file.buffer.length : 0;
}

function validatePortfolioImportFiles(files) {
  if (!files.length) {
    const error = new Error('Missing portfolio file.');
    error.statusCode = 400;
    throw error;
  }

  if (files.length > MAX_PORTFOLIO_IMPORT_FILES) {
    const error = new Error(`Upload up to ${MAX_PORTFOLIO_IMPORT_FILES} screenshots.`);
    error.statusCode = 400;
    throw error;
  }

  const totalSize = files.reduce((sum, file) => sum + importFileSize(file), 0);
  if (totalSize > MAX_PORTFOLIO_IMPORT_BYTES) {
    const error = new Error('Files too large. Upload files with a combined size under 8 MB.');
    error.statusCode = 413;
    throw error;
  }

  if (files.length > 1 && !files.every(isPortfolioScreenshot)) {
    const error = new Error('Upload one CSV, TXT or PDF, or up to 5 PNG/JPG screenshots.');
    error.statusCode = 415;
    throw error;
  }

  return totalSize;
}

async function extractTextFromPortfolioImportFiles(
  files,
  { extractTextFromImportFile, extractScannedPdfText, extractVisualFilesText }
) {
  const importFiles = Array.isArray(files) ? files.filter(Boolean) : [];
  validatePortfolioImportFiles(importFiles);

  if (importFiles.every(isPortfolioScreenshot)) {
    return {
      text: await extractVisualFilesText(importFiles),
      format: 'image_vision',
    };
  }

  return extractTextFromImportFile(importFiles[0], { extractScannedPdfText });
}

function portfolioImportSource(files, parser) {
  const fileNames = files.map((file) => file.originalname).filter(Boolean);
  return {
    fileName: fileNames.join(', '),
    fileNames,
    fileSize: files.reduce((sum, file) => sum + importFileSize(file), 0),
    parser,
  };
}

module.exports = {
  MAX_PORTFOLIO_IMPORT_BYTES,
  MAX_PORTFOLIO_IMPORT_FILES,
  extractTextFromPortfolioImportFiles,
  portfolioImportSource,
  validatePortfolioImportFiles,
};
