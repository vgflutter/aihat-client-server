type RiskProfileQuestionType = "single_select" | "multi_select";

export type RiskProfileAnswer = {
  answerId: string;
  id?: string;
  label: string;
  description?: string;
  message?: string;
};

export type RiskProfileQuestion = {
  id: string;
  type: RiskProfileQuestionType;
  required: boolean;
  title: string;
  description?: string;
  answers: RiskProfileAnswer[];
};

export type RiskProfileSection = {
  id: string;
  title: string;
  questions: RiskProfileQuestion[];
};

export type RiskProfileQuestionnaire = {
  sections: RiskProfileSection[];
};

export type RiskProfileAnswersPayload = Record<string, string | string[]>;

export type StoredRiskProfileAnswers = Record<string, unknown>;

export type RiskProfileScores = {
  capacityScore: number;
  knowledgeScore: number;
  toleranceScore: number;
  finalScore: number;
};

export type InvestorProfile = {
  code: string;
  level: number;
  label: string;
  score: number;
  scoringVersion: number;
};

export type ConstructionPolicy = {
  version: number;
  guardrail: { code: string; lossTolerance: string };
  limits: Record<string, number>;
  budgets: Record<string, number>;
};

export type RiskProfileResult = {
  profile: InvestorProfile;
  constructionPolicy: ConstructionPolicy;
  description_en: string;
  profileSummary?: string;
  portfolioPromptText?: string;
  error?: unknown;
};

export type RiskProfile = RiskProfileResult;

export type StartRiskProfileResponse = {
  answers?: Record<string, unknown>;
  scores?: RiskProfileScores;
  result: RiskProfileResult;
};
