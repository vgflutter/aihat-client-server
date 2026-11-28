// Public Conclavia API contract. No runtime dependency on the onboarding service.
export type Field = {
  id: string; title: string; description?: string; required: boolean;
  type: 'single_select' | 'multi_select' | 'number' | 'text' | 'date' | 'month';
  options?: { id: string; label: string; description?: string }[];
  exclusiveOptions?: string[]; min?: number; max?: number; maxLength?: number;
  confirmSpoken?: boolean;
  when?: { field: string; values: string[] };
};
export type Flow = { id: string; version: string; title: string; locale: 'it' | 'en'; objective: string; introduction: string;
  questions: Field[]; sums?: { fields: string[]; total: number; when?: { field: string; values: string[] } }[] };
export type Answers = Record<string, string | number | string[]>;
export type OnboardingDraft = {
  riskAnswers?: Record<string, string | string[]>;
  portfolio?: import('../../types/portfolio').PortfolioSetup;
  portfolioType?: 'new' | 'import';
  allEquityRequested?: boolean;
};
