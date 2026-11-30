import type {
  RiskProfileAnswer,
  RiskProfileAnswersPayload,
  RiskProfileQuestion,
  RiskProfileQuestionnaire,
  RiskProfileSection,
  StartRiskProfileResponse,
} from "@/types/riskProfile";

type RawRiskProfileAnswer = Partial<RiskProfileAnswer> & {
  id?: unknown;
  answerId?: unknown;
  label?: unknown;
  description?: unknown;
  message?: unknown;
};

type RawRiskProfileQuestion = Partial<RiskProfileQuestion> & {
  id?: unknown;
  type?: unknown;
  required?: unknown;
  title?: unknown;
  description?: unknown;
  answers?: unknown;
};

type RawRiskProfileSection = Partial<RiskProfileSection> & {
  id?: unknown;
  title?: unknown;
  questions?: unknown;
};

function normalizeAnswer(raw: RawRiskProfileAnswer): RiskProfileAnswer | null {
  const answerId =
    typeof raw.answerId === "string"
      ? raw.answerId
      : typeof raw.id === "string"
        ? raw.id
        : "";
  const label = typeof raw.label === "string" ? raw.label : "";

  if (!answerId || !label) return null;

  return {
    ...raw,
    answerId,
    id: typeof raw.id === "string" ? raw.id : answerId,
    label,
    description:
      typeof raw.description === "string" ? raw.description : undefined,
    message: typeof raw.message === "string" ? raw.message : undefined,
  };
}

function normalizeQuestion(
  raw: RawRiskProfileQuestion,
): RiskProfileQuestion | null {
  const id = typeof raw.id === "string" ? raw.id : "";
  const title = typeof raw.title === "string" ? raw.title : "";
  const type = raw.type === "multi_select" ? "multi_select" : "single_select";
  const answers = Array.isArray(raw.answers)
    ? raw.answers
        .map((answer) => normalizeAnswer(answer as RawRiskProfileAnswer))
        .filter((answer): answer is RiskProfileAnswer => Boolean(answer))
    : [];

  if (!id || !title) return null;

  return {
    id,
    type,
    required: raw.required !== false,
    title,
    description:
      typeof raw.description === "string" ? raw.description : undefined,
    answers,
  };
}

function normalizeQuestionnaire(raw: unknown): RiskProfileQuestionnaire {
  const sectionsRaw =
    raw &&
    typeof raw === "object" &&
    "sections" in raw &&
    Array.isArray((raw as { sections?: unknown }).sections)
      ? (raw as { sections: unknown[] }).sections
      : [];

  return {
    sections: sectionsRaw
      .map((section) => {
        const rawSection = section as RawRiskProfileSection;
        const id = typeof rawSection.id === "string" ? rawSection.id : "";
        const title =
          typeof rawSection.title === "string" ? rawSection.title : "";
        const questions = Array.isArray(rawSection.questions)
          ? rawSection.questions
              .map((question) =>
                normalizeQuestion(question as RawRiskProfileQuestion),
              )
              .filter((question): question is RiskProfileQuestion =>
                Boolean(question),
              )
          : [];

        if (!id || !title) return null;

        return { id, title, questions };
      })
      .filter((section): section is RiskProfileSection => Boolean(section)),
  };
}

export async function getRiskProfileQuestionnaire() {
  const res = await fetch("/api/bff/investor/risk-profile/questionnaire", {
    method: "GET",
    credentials: "include",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      text || `Get risk profile questionnaire failed (${res.status})`,
    );
  }

  return normalizeQuestionnaire(await res.json());
}

export class RiskProfileRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "RiskProfileRequestError";
  }
}

export function riskProfileErrorMessage(
  error: unknown,
  fallback: string,
): string {
  return error instanceof RiskProfileRequestError ? error.message : fallback;
}

export async function startRiskProfile(payload: {
  answers: RiskProfileAnswersPayload;
}) {
  const res = await fetch("/api/bff/investor/risk-profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message =
      typeof body?.message === "string" && body.message.trim()
        ? body.message.slice(0, 1000)
        : "Non è stato possibile salvare il profilo. Riprova; se il problema continua, controlla Importazioni e API.";
    throw new RiskProfileRequestError(
      message,
      res.status,
      typeof body?.error === "string" ? body.error : undefined,
    );
  }

  return (await res.json()) as StartRiskProfileResponse;
}
