jest.mock('axios', () => ({
  post: jest.fn(),
}));

const axios = require('axios');
const { extractPortfolioTextFromVisualFiles, positionsToDelimitedText } = require('./portfolioImportVision.service');

describe('portfolio import vision extraction', () => {
  beforeEach(() => {
    axios.post.mockReset();
  });

  test('sends multiple screenshots in one request', async () => {
    axios.post.mockResolvedValue({
      data: {
        output_text: JSON.stringify({
          positions: [
            {
              section: 'Azioni',
              name: 'Holding',
              isin: 'IE00 B5ZW 6Z28',
              amount: '10.000,00',
              currency: 'eur',
            },
          ],
        }),
      },
    });

    const result = await extractPortfolioTextFromVisualFiles({
      files: [
        { originalname: 'screen-1.png', mimetype: 'image/png', buffer: Buffer.from('one') },
        { originalname: 'screen-2.jpg', mimetype: 'image/jpeg', buffer: Buffer.from('two') },
      ],
      openAiKey: 'test-key',
      timeoutMs: 5_000,
      extractResponseText: (payload) => payload.output_text,
    });

    expect(result).toContain('"IE00B5ZW6Z28";"10.000,00";"EUR"');
    expect(axios.post).toHaveBeenCalledWith(
      'https://api.openai.com/v1/responses',
      expect.objectContaining({
        store: false,
        input: [
          expect.objectContaining({
            content: expect.arrayContaining([
              expect.objectContaining({
                type: 'input_image',
                image_url: expect.stringMatching(/^data:image\/png;base64,/),
                detail: 'high',
              }),
              expect.objectContaining({
                type: 'input_image',
                image_url: expect.stringMatching(/^data:image\/jpeg;base64,/),
                detail: 'high',
              }),
            ]),
          }),
        ],
      }),
      expect.any(Object)
    );
  });

  test('removes a repeated position from overlapping screenshots', () => {
    const position = {
      section: 'ETF',
      name: 'Holding',
      isin: 'IE00B5ZW6Z28',
      amount: '10.000,00',
      currency: 'EUR',
    };

    const text = positionsToDelimitedText([position, { ...position, section: 'Azioni', name: 'Lettura alternativa' }]);
    expect(text.split('\n')).toHaveLength(2);
  });
});
