const { buildConstructionPolicy } = require('./portfolioConstructionPolicy.service');

const PROFILE_ORDER = ['very_conservative', 'conservative', 'balanced', 'dynamic', 'aggressive'];

const PROFILE_DEFINITIONS = {
  very_conservative: {
    code: 'very_conservative',
    level: 1,
    label: 'Molto prudente',
    minScore: 0,
    maxScore: 31,
  },
  conservative: {
    code: 'conservative',
    level: 2,
    label: 'Prudente',
    minScore: 32,
    maxScore: 41,
  },
  balanced: {
    code: 'balanced',
    level: 3,
    label: 'Bilanciato',
    minScore: 42,
    maxScore: 53,
  },
  dynamic: {
    code: 'dynamic',
    level: 4,
    label: 'Dinamico',
    minScore: 54,
    maxScore: 64,
  },
  aggressive: {
    code: 'aggressive',
    level: 5,
    label: 'Aggressivo',
    minScore: 65,
    maxScore: 100,
  },
};

const QUESTIONNAIRE_SECTIONS = [
  {
    id: 'capacity',
    title: 'Capacità finanziaria',
    questions: [
      {
        id: 'incomeStability',
        type: 'single_select',
        required: true,
        title: 'Quanto è stabile il tuo reddito?',
        description:
          'Serve a capire se un calo temporaneo degli investimenti potrebbe pesare sulla tua situazione finanziaria.',
        answers: [
          { id: 'stable', label: 'Stabile', score: 25 },
          { id: 'mostly_stable', label: 'Abbastanza stabile', score: 18 },
          { id: 'variable', label: 'Variabile', score: 10 },
          { id: 'unstable', label: 'Instabile o incerto', score: 0 },
        ],
      },
      {
        id: 'emergencyReserve',
        type: 'single_select',
        required: true,
        title: 'Hai liquidità di emergenza fuori dagli investimenti?',
        description: 'Considera solo liquidità disponibile per spese impreviste, separata dal capitale che vuoi investire.',
        answers: [
          { id: 'over_12_months', label: 'Oltre 12 mesi di spese', score: 25 },
          { id: 'six_to_twelve_months', label: '6-12 mesi di spese', score: 18 },
          { id: 'three_to_six_months', label: '3-6 mesi di spese', score: 10 },
          { id: 'under_three_months', label: 'Meno di 3 mesi di spese', score: 3 },
          { id: 'none', label: 'Nessuna riserva', score: 0 },
        ],
      },
      {
        id: 'financialCommitments',
        type: 'single_select',
        required: true,
        title: 'Quanto pesano debiti, mutuo o impegni ricorrenti?',
        description: 'Serve a capire quanto margine hai prima che una perdita o un imprevisto diventino un problema.',
        answers: [
          { id: 'low', label: 'Poco', score: 25 },
          { id: 'manageable', label: 'Gestibili', score: 18 },
          { id: 'significant', label: 'Rilevanti', score: 8 },
          { id: 'high', label: 'Elevati', score: 0 },
        ],
      },
      {
        id: 'lossImpact',
        type: 'single_select',
        required: true,
        title: 'Se una parte degli investimenti perdesse valore, quanto impatterebbe sulla tua vita?',
        description: 'Non parliamo del fastidio emotivo, ma dell’impatto concreto su spese, serenità e progetti.',
        answers: [
          { id: 'limited', label: 'Impatto limitato', score: 25 },
          { id: 'moderate', label: 'Impatto moderato', score: 16 },
          { id: 'relevant', label: 'Impatto rilevante', score: 8 },
          { id: 'severe', label: 'Impatto forte', score: 0 },
        ],
      },
      {
        id: 'forcedSaleRisk',
        type: 'single_select',
        required: true,
        title: 'In caso di imprevisto, potresti essere costretto a vendere investimenti?',
        description: 'Serve a capire se rischieresti di vendere nel momento sbagliato.',
        answers: [
          { id: 'unlikely', label: 'No, improbabile', score: 25 },
          { id: 'possible_small_part', label: 'Forse, una piccola parte', score: 16 },
          { id: 'possible_relevant_part', label: 'Sì, una parte rilevante', score: 7 },
          { id: 'likely', label: 'Sì, probabilmente', score: 0 },
        ],
      },
    ],
  },
  {
    id: 'knowledge',
    title: 'Conoscenza ed esperienza',
    questions: [
      {
        id: 'investmentExperienceYears',
        type: 'single_select',
        required: true,
        title: 'Da quanto tempo investi o segui strumenti finanziari?',
        description: 'Considera investimenti reali o decisioni consapevoli, non solo conto corrente.',
        answers: [
          { id: 'none', label: 'Nessuna esperienza', score: 0 },
          { id: 'under_one_year', label: 'Meno di 1 anno', score: 6 },
          { id: 'one_to_three_years', label: '1-3 anni', score: 12 },
          { id: 'three_to_seven_years', label: '3-7 anni', score: 18 },
          { id: 'over_seven_years', label: 'Oltre 7 anni', score: 25 },
        ],
      },
      {
        id: 'instrumentExperience',
        type: 'multi_select',
        required: true,
        title: 'Con quali strumenti hai già esperienza?',
        description: 'Seleziona gli strumenti che conosci o hai già usato consapevolmente.',
        answers: [
          { id: 'none', label: 'Nessuno', knowledgeScore: 0, complexityRank: 0 },
          {
            id: 'money_market',
            label: 'Strumenti monetari / ETF money market',
            knowledgeScore: 4,
            complexityRank: 1,
          },
          { id: 'broad_etfs', label: 'ETF diversificati', knowledgeScore: 8, complexityRank: 2 },
          { id: 'bond_etfs', label: 'ETF obbligazionari', knowledgeScore: 11, complexityRank: 3 },
          { id: 'equity_etfs', label: 'ETF azionari', knowledgeScore: 14, complexityRank: 4 },
          { id: 'single_stocks', label: 'Azioni singole', knowledgeScore: 17, complexityRank: 5 },
          { id: 'commodities_etc', label: 'Commodity / ETC', knowledgeScore: 20, complexityRank: 6 },
          {
            id: 'complex_high_risk_products',
            label: 'Prodotti complessi o ad alta volatilità',
            description:
              'Esempi futuri o disponibili se presenti: strumenti a leva, crypto ETP, prodotti strutturati, derivati o strumenti simili.',
            knowledgeScore: 25,
            complexityRank: 7,
          },
        ],
      },
      {
        id: 'decisionFrequency',
        type: 'single_select',
        required: true,
        title: 'Quante decisioni di investimento hai preso negli ultimi 24 mesi?',
        description: 'Esempi: acquisti, vendite, switch o ribilanciamenti.',
        answers: [
          { id: 'none', label: 'Nessuna', score: 0 },
          { id: 'one_to_three', label: '1-3 decisioni', score: 8 },
          { id: 'four_to_ten', label: '4-10 decisioni', score: 16 },
          { id: 'over_ten', label: 'Oltre 10 decisioni', score: 25 },
        ],
      },
      {
        id: 'marketRiskUnderstanding',
        type: 'single_select',
        required: true,
        title: 'Quale frase descrive meglio un investimento azionario diversificato?',
        description: 'Serve a verificare la comprensione del rischio di mercato.',
        answers: [
          {
            id: 'can_fluctuate_no_guarantee',
            label: 'Può oscillare molto e il capitale non è garantito',
            score: 25,
          },
          {
            id: 'long_term_always_positive',
            label: 'Nel lungo periodo garantisce sempre un rendimento positivo',
            score: 0,
            warning: true,
          },
          {
            id: 'loss_only_if_sell',
            label: 'Si perde solo se si vende',
            score: 0,
            warning: true,
          },
          { id: 'dont_know', label: 'Non lo so', score: 0, warning: true },
        ],
      },
    ],
  },
  {
    id: 'tolerance',
    title: 'Tolleranza al rischio',
    questions: [
      {
        id: 'maxTemporaryLoss',
        type: 'single_select',
        required: true,
        title: 'Qual è il calo temporaneo massimo che pensi di poter sopportare?',
        description: 'Scegli cosa riusciresti davvero a tollerare senza cambiare piano.',
        answers: [
          { id: 'loss_5', label: '-5%', score: 0 },
          { id: 'loss_10', label: '-10%', score: 6 },
          { id: 'loss_20', label: '-20%', score: 14 },
          { id: 'loss_30', label: '-30%', score: 21 },
          { id: 'loss_40', label: '-40%', score: 25 },
        ],
      },
      {
        id: 'reactionToLoss',
        type: 'single_select',
        required: true,
        title: 'Se il portafoglio perdesse il 15% in un anno, cosa faresti?',
        description: 'Serve a capire la tua reazione nei momenti difficili.',
        answers: [
          { id: 'sell_all', label: 'Venderei tutto', score: 0 },
          { id: 'sell_part', label: 'Venderei una parte', score: 7 },
          { id: 'hold', label: 'Aspetterei', score: 18 },
          { id: 'buy_more', label: 'Valuterei di comprare ancora', score: 25 },
        ],
      },
      {
        id: 'volatilityComfort',
        type: 'single_select',
        required: true,
        title: 'Quanto ti dà fastidio vedere il portafoglio oscillare?',
        description: 'Misura la tolleranza emotiva alle oscillazioni.',
        answers: [
          { id: 'very_low', label: 'Molto', score: 0 },
          { id: 'low', label: 'Abbastanza', score: 8 },
          { id: 'medium', label: 'Moderatamente', score: 16 },
          { id: 'high', label: 'Poco', score: 25 },
        ],
      },
      {
        id: 'downturnPatience',
        type: 'single_select',
        required: true,
        title: 'Quanto tempo riusciresti ad aspettare durante una fase negativa?',
        description: 'I mercati possono restare sotto i massimi anche per periodi lunghi.',
        answers: [
          { id: 'under_one_year', label: 'Meno di 1 anno', score: 0 },
          { id: 'one_to_two_years', label: '1-2 anni', score: 8 },
          { id: 'three_to_five_years', label: '3-5 anni', score: 18 },
          { id: 'over_five_years', label: 'Oltre 5 anni', score: 25 },
        ],
      },
    ],
  },
  {
    id: 'client_defaults',
    title: 'Default cliente',
    questions: [
      {
        id: 'financialBaseCurrency',
        type: 'single_select',
        required: true,
        title: 'Qual è la tua valuta finanziaria principale?',
        description: 'È la valuta in cui ragioni di solito per spese, patrimonio e obiettivi.',
        answers: [
          { id: 'CHF', label: 'CHF' },
          { id: 'EUR', label: 'EUR' },
          { id: 'USD', label: 'USD' },
          { id: 'GBP', label: 'GBP' },
          { id: 'OTHER', label: 'Altro' },
        ],
      },
    ],
  },
];

const QUESTION_BY_ID = new Map();
const ANSWERS_BY_QUESTION_ID = new Map();

QUESTIONNAIRE_SECTIONS.forEach((section) => {
  section.questions.forEach((question) => {
    QUESTION_BY_ID.set(question.id, question);
    ANSWERS_BY_QUESTION_ID.set(question.id, new Map(question.answers.map((answer) => [answer.id, answer])));
  });
});

class RiskProfileValidationError extends Error {
  constructor(message, details = []) {
    super(message);
    this.name = 'RiskProfileValidationError';
    this.code = 'INVALID_RISK_PROFILE_ANSWERS';
    this.statusCode = 400;
    this.details = details;
  }
}

function getRiskProfileQuestionnaire() {
  return {
    sections: QUESTIONNAIRE_SECTIONS.map((section) => ({
      id: section.id,
      title: section.title,
      questions: section.questions.map((question) => ({
        id: question.id,
        type: question.type,
        required: question.required,
        title: question.title,
        description: question.description,
        answers: question.answers.map((answer) => ({
          id: answer.id,
          label: answer.label,
          description: answer.description || '',
          message: answer.message || '',
        })),
      })),
    })),
  };
}

function getAnswer(questionId, answerId) {
  return ANSWERS_BY_QUESTION_ID.get(questionId)?.get(answerId) || null;
}

function addValidationError(errors, field, message) {
  errors.push({ field, message });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateRiskProfileAnswers(rawAnswers) {
  const errors = [];

  if (!isPlainObject(rawAnswers)) {
    throw new RiskProfileValidationError('Invalid risk profile answers.', [
      { field: 'answers', message: 'answers must be an object.' },
    ]);
  }

  const normalized = {};

  QUESTIONNAIRE_SECTIONS.forEach((section) => {
    section.questions.forEach((question) => {
      const hasAnswer = Object.prototype.hasOwnProperty.call(rawAnswers, question.id);
      const field = `answers.${question.id}`;

      if (!hasAnswer) {
        addValidationError(errors, field, 'Required answer is missing.');
        return;
      }

      const answerValue = rawAnswers[question.id];
      const answerMap = ANSWERS_BY_QUESTION_ID.get(question.id);

      if (question.type === 'single_select') {
        if (typeof answerValue !== 'string' || !answerValue.trim()) {
          addValidationError(errors, field, 'Answer must be a non-empty answerId string.');
          return;
        }

        const answerId = answerValue.trim();
        if (!answerMap.has(answerId)) {
          addValidationError(errors, field, `Invalid answerId "${answerId}".`);
          return;
        }

        normalized[question.id] = answerId;
        return;
      }

      if (question.type === 'multi_select') {
        if (!Array.isArray(answerValue) || answerValue.length === 0) {
          addValidationError(errors, field, 'Answer must be a non-empty answerId array.');
          return;
        }

        const answerIds = [];
        answerValue.forEach((item, index) => {
          if (typeof item !== 'string' || !item.trim()) {
            addValidationError(errors, `${field}.${index}`, 'AnswerId must be a non-empty string.');
            return;
          }

          const answerId = item.trim();
          if (!answerMap.has(answerId)) {
            addValidationError(errors, `${field}.${index}`, `Invalid answerId "${answerId}".`);
            return;
          }

          answerIds.push(answerId);
        });

        const uniqueAnswerIds = Array.from(new Set(answerIds));
        if (uniqueAnswerIds.length !== answerIds.length) {
          addValidationError(errors, field, 'Duplicate answerIds are not allowed.');
          return;
        }

        if (uniqueAnswerIds.includes('none') && uniqueAnswerIds.length > 1) {
          addValidationError(errors, field, 'AnswerId "none" cannot be combined with other answers.');
          return;
        }

        normalized[question.id] = uniqueAnswerIds;
      }
    });
  });

  if (errors.length > 0) {
    throw new RiskProfileValidationError('Invalid risk profile answers.', errors);
  }

  return normalized;
}

function normalizeScoredSingleAnswer(questionId, answerId) {
  const answer = getAnswer(questionId, answerId);
  const normalized = {
    answerId,
    label: answer.label,
  };

  if (typeof answer.score === 'number') {
    normalized.score = answer.score;
  }

  return normalized;
}

function normalizeInstrumentExperience(answerIds) {
  const selectedAnswers = answerIds.map((answerId) => getAnswer('instrumentExperience', answerId));
  const score = selectedAnswers.reduce((max, answer) => Math.max(max, answer.knowledgeScore), 0);
  const maxComplexityRank = selectedAnswers.reduce((max, answer) => Math.max(max, answer.complexityRank), 0);

  return {
    answerIds,
    labels: selectedAnswers.map((answer) => answer.label),
    score,
    maxComplexityRank,
  };
}

function buildStoredAnswers(normalizedAnswers) {
  return Object.fromEntries(
    Array.from(QUESTION_BY_ID.keys()).map((questionId) => {
      if (questionId === 'instrumentExperience') {
        return [questionId, normalizeInstrumentExperience(normalizedAnswers[questionId])];
      }

      return [questionId, normalizeScoredSingleAnswer(questionId, normalizedAnswers[questionId])];
    })
  );
}

function scoreSingleAnswer(questionId, normalizedAnswers) {
  const answer = getAnswer(questionId, normalizedAnswers[questionId]);
  return typeof answer?.score === 'number' ? answer.score : 0;
}

function scoreInstrumentExperience(normalizedAnswers) {
  return normalizeInstrumentExperience(normalizedAnswers.instrumentExperience).score;
}

function profileCodeFromScore(score) {
  return PROFILE_ORDER.find((profileCode) => {
    const definition = PROFILE_DEFINITIONS[profileCode];
    return score >= definition.minScore && score <= definition.maxScore;
  });
}

function scoreRiskProfileAnswers(rawAnswers) {
  const normalizedAnswers = validateRiskProfileAnswers(rawAnswers);

  const capacityRawScore =
    scoreSingleAnswer('incomeStability', normalizedAnswers) +
    scoreSingleAnswer('emergencyReserve', normalizedAnswers) +
    scoreSingleAnswer('financialCommitments', normalizedAnswers) +
    scoreSingleAnswer('lossImpact', normalizedAnswers) +
    scoreSingleAnswer('forcedSaleRisk', normalizedAnswers);
  const knowledgeRawScore =
    scoreSingleAnswer('investmentExperienceYears', normalizedAnswers) +
    scoreInstrumentExperience(normalizedAnswers) +
    scoreSingleAnswer('decisionFrequency', normalizedAnswers) +
    scoreSingleAnswer('marketRiskUnderstanding', normalizedAnswers);
  const toleranceRawScore =
    scoreSingleAnswer('maxTemporaryLoss', normalizedAnswers) +
    scoreSingleAnswer('reactionToLoss', normalizedAnswers) +
    scoreSingleAnswer('volatilityComfort', normalizedAnswers) +
    scoreSingleAnswer('downturnPatience', normalizedAnswers);

  const capacityScore = Math.round((capacityRawScore / 125) * 100);
  const knowledgeScore = Math.round((knowledgeRawScore / 100) * 100);
  const toleranceScore = Math.round((toleranceRawScore / 100) * 100);
  const finalScore = Math.round(capacityScore * 0.35 + knowledgeScore * 0.2 + toleranceScore * 0.45);
  const profileCode = profileCodeFromScore(finalScore);
  const profileDefinition = PROFILE_DEFINITIONS[profileCode];
  const constructionPolicy = buildConstructionPolicy(profileCode, normalizedAnswers.maxTemporaryLoss);

  return {
    normalizedInput: normalizedAnswers,
    answers: buildStoredAnswers(normalizedAnswers),
    scores: {
      capacityScore,
      knowledgeScore,
      toleranceScore,
      finalScore,
    },
    deterministicResult: {
      profile: {
        code: profileDefinition.code,
        level: profileDefinition.level,
        label: profileDefinition.label,
        score: finalScore,
        scoringVersion: 2,
      },
      constructionPolicy,
      error: null,
    },
  };
}

module.exports = {
  RiskProfileValidationError,
  getRiskProfileQuestionnaire,
  scoreRiskProfileAnswers,
};
