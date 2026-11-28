// Central export dei prompt portfolio componibili.

const { portfolioGeneratePrompt } = require('./portfolioGenerate.prompt');
const { portfolioImportPrompt } = require('./portfolioImport.prompt');
const { portfolioConstrainedRebalancePrompt } = require('./portfolioConstrainedRebalance.prompt');
const { portfolioRebalancePrompt } = require('./portfolioRebalance.prompt');
const { buildPortfolioChatPrompt } = require('./portfolioChat.prompt');
const { buildWholeShareRetryPrompt } = require('./wholeShareRetry.prompt');

module.exports = {
  buildPortfolioChatPrompt,
  buildWholeShareRetryPrompt,
  portfolioGeneratePrompt,
  portfolioImportPrompt,
  portfolioConstrainedRebalancePrompt,
  portfolioRebalancePrompt,
};
