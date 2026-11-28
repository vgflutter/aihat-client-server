const { getRiskProfileQuestionnaire, scoreRiskProfileAnswers } = require('./investorRiskProfile.service');

// Workflow tests may override construction limits independently of questionnaire
// scoring. Keep their persisted-profile evidence complete and internally scored.
function withCalculatedProfileEvidence(record = {}) {
  const requestedCode = record.result?.profile?.code || 'balanced';
  const { sections } = getRiskProfileQuestionnaire();
  let scored;
  for (let capacity = 0; capacity < 6 && !scored; capacity += 1) {
    for (let knowledge = 0; knowledge < 6 && !scored; knowledge += 1) {
      for (let tolerance = 0; tolerance < 6 && !scored; tolerance += 1) {
        const indexes = [capacity, knowledge, tolerance];
        const answers = Object.fromEntries(
          sections.flatMap((section, sectionIndex) =>
            section.questions.map((question) => {
              const answerId = question.answers[Math.min(indexes[sectionIndex] || 0, question.answers.length - 1)].id;
              return [question.id, question.type === 'multi_select' ? [answerId] : answerId];
            })
          )
        );
        const candidate = scoreRiskProfileAnswers(answers);
        if (candidate.deterministicResult.profile.code === requestedCode) scored = candidate;
      }
    }
  }
  if (!scored) throw new Error(`No questionnaire fixture for ${requestedCode}`);
  const fixture = JSON.parse(JSON.stringify(scored));
  const result = record.result || {};
  return {
    ...record,
    answers: fixture.answers,
    scores: fixture.scores,
    result: {
      ...result,
      profile: { ...fixture.deterministicResult.profile, ...result.profile },
      constructionPolicy: {
        ...result.constructionPolicy,
        limits: { maxEquityPct: 100, ...result.constructionPolicy?.limits },
      },
    },
  };
}

module.exports = { withCalculatedProfileEvidence };
