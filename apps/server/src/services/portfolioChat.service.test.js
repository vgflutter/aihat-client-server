const { isBasicPortfolioLearningQuestion } = require('./portfolioChat.service');

describe('portfolio chat Academy classification', () => {
  test.each(["cos'è un ETF?", 'cos’è un ETF?', "cos'e un ETF?", 'cos’e un ETF?'])(
    'redirects a general ETF definition with supported Italian spelling: %s',
    (question) => {
      expect(isBasicPortfolioLearningQuestion(question)).toBe(true);
    }
  );

  test.each(["cos'è un ETF nel mio portafoglio?", 'cos’è questa proposta ETF?'])(
    'keeps a definition about the saved portfolio in chat: %s',
    (question) => {
      expect(isBasicPortfolioLearningQuestion(question)).toBe(false);
    }
  );
});
