const {
  MAX_PORTFOLIO_IMPORT_BYTES,
  extractTextFromPortfolioImportFiles,
  validatePortfolioImportFiles,
} = require('./portfolioImportUpload.service');

function uploadedFile(originalname, mimetype, contents = 'file') {
  const buffer = Buffer.from(contents);
  return { originalname, mimetype, buffer, size: buffer.length };
}

describe('portfolio import upload selection', () => {
  test('keeps a single CSV on the deterministic extraction path', async () => {
    const file = uploadedFile('portfolio.csv', 'text/csv');
    const extractTextFromImportFile = jest.fn().mockResolvedValue({ text: 'csv', format: 'csv' });
    const extractVisualFilesText = jest.fn();

    const extracted = await extractTextFromPortfolioImportFiles([file], {
      extractTextFromImportFile,
      extractScannedPdfText: jest.fn(),
      extractVisualFilesText,
    });

    expect(extracted).toEqual({ text: 'csv', format: 'csv' });
    expect(extractTextFromImportFile).toHaveBeenCalledWith(file, {
      extractScannedPdfText: expect.any(Function),
    });
    expect(extractVisualFilesText).not.toHaveBeenCalled();
  });

  test('sends two screenshots through one visual extraction', async () => {
    const files = [uploadedFile('screen-1.png', 'image/png'), uploadedFile('screen-2.jpg', 'image/jpeg')];
    const extractVisualFilesText = jest.fn().mockResolvedValue('vision');

    const extracted = await extractTextFromPortfolioImportFiles(files, {
      extractTextFromImportFile: jest.fn(),
      extractScannedPdfText: jest.fn(),
      extractVisualFilesText,
    });

    expect(extracted).toEqual({ text: 'vision', format: 'image_vision' });
    expect(extractVisualFilesText).toHaveBeenCalledWith(files);
  });

  test('rejects mixed documents and screenshots', () => {
    expect(() =>
      validatePortfolioImportFiles([
        uploadedFile('portfolio.pdf', 'application/pdf'),
        uploadedFile('screen.png', 'image/png'),
      ])
    ).toThrow('Upload one CSV, TXT or PDF, or up to 5 PNG/JPG screenshots.');
  });

  test('rejects more than five screenshots', () => {
    const files = Array.from({ length: 6 }, (_, index) => uploadedFile(`screen-${index}.png`, 'image/png'));
    expect(() => validatePortfolioImportFiles(files)).toThrow('Upload up to 5 screenshots.');
  });

  test('rejects selections over the combined size limit', () => {
    const file = uploadedFile('screen.png', 'image/png');
    file.size = MAX_PORTFOLIO_IMPORT_BYTES + 1;
    expect(() => validatePortfolioImportFiles([file])).toThrow(
      'Files too large. Upload files with a combined size under 8 MB.'
    );
  });
});
