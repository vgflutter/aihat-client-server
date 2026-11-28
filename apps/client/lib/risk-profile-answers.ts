import type { RiskProfileQuestionnaire } from "@/types/riskProfile";

type RiskAnswerValue = string | string[];
type RiskAnswerState = Record<string, RiskAnswerValue>;

function normalizedAnswer(
  value: RiskAnswerValue | undefined,
  type: "single_select" | "multi_select",
) {
  if (type === "multi_select") {
    return Array.isArray(value) ? [...new Set(value)].sort() : [];
  }

  return typeof value === "string" ? value : "";
}

export function haveSameRiskProfileAnswers(
  questionnaire: RiskProfileQuestionnaire,
  current: RiskAnswerState,
  saved: RiskAnswerState,
) {
  return questionnaire.sections.every((section) =>
    section.questions.every((question) => {
      const currentAnswer = normalizedAnswer(
        current[question.id],
        question.type,
      );
      const savedAnswer = normalizedAnswer(saved[question.id], question.type);

      if (Array.isArray(currentAnswer) && Array.isArray(savedAnswer)) {
        return (
          currentAnswer.length === savedAnswer.length &&
          currentAnswer.every((answerId, index) => answerId === savedAnswer[index])
        );
      }

      return currentAnswer === savedAnswer;
    }),
  );
}
