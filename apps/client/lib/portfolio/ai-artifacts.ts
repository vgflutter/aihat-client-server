type AiArtifactType = "diagnosis" | "rebalance" | "adaptation";

export type AiArtifact<T> = {
  type: AiArtifactType;
  portfolioFingerprint: string;
  createdAt: string;
  expiresAt: string;
  value: T;
};

export type AiArtifactStatus<T> = {
  artifact: AiArtifact<T> | null;
  isFresh: boolean;
  daysRemaining: number;
  nextAvailableAt: string | null;
};

export type RemoteAiArtifactStatus = {
  isFresh?: boolean;
  daysRemaining?: number;
  nextAvailableAt?: string | null;
  expiresAt?: string | null;
  createdAt?: string | null;
  portfolioFingerprint?: string | null;
};

export type RemoteAiArtifactAvailability = {
  isAvailable?: boolean;
  isRecommended?: boolean;
  recommendedAt?: string | null;
  daysUntilRecommended?: number;
};

export function aiArtifactStatusFromRemote<T>(
  type: AiArtifactType,
  remote: RemoteAiArtifactStatus | null | undefined,
): AiArtifactStatus<T> | null {
  if (!remote || remote.isFresh === false) return null;

  const portfolioFingerprint =
    typeof remote.portfolioFingerprint === "string"
      ? remote.portfolioFingerprint
      : "";
  const createdAt =
    typeof remote.createdAt === "string"
      ? remote.createdAt
      : new Date().toISOString();
  const expiresAt =
    typeof remote.expiresAt === "string"
      ? remote.expiresAt
      : typeof remote.nextAvailableAt === "string"
        ? remote.nextAvailableAt
        : null;
  const expiresAtMs = expiresAt ? Date.parse(expiresAt) : NaN;
  const isFresh = Number.isFinite(expiresAtMs) && expiresAtMs > Date.now();

  if (!isFresh || !expiresAt) return null;

  return {
    artifact: {
      type,
      portfolioFingerprint,
      createdAt,
      expiresAt,
      value: null as T,
    },
    isFresh: true,
    daysRemaining:
      typeof remote.daysRemaining === "number" && remote.daysRemaining > 0
        ? remote.daysRemaining
        : Math.max(1, Math.ceil((expiresAtMs - Date.now()) / 86_400_000)),
    nextAvailableAt: expiresAt,
  };
}
