"use client";

import { useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle,
  ListChecks,
  Microphone,
  Waveform,
} from "@phosphor-icons/react";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import styles from "./OnboardingModeChoice.module.css";

type Props = {
  flow: "risk" | "portfolio";
  target: "investor" | "create";
  avatarEnabled: boolean;
  onQuestionnaire: () => void;
  resumeQuestionnaire?: boolean;
  continueWithAvatar?: boolean;
};

export function OnboardingModeChoice({
  flow,
  target,
  avatarEnabled,
  onQuestionnaire,
  resumeQuestionnaire = false,
  continueWithAvatar = false,
}: Props) {
  const copy = useUiCopy().onboardingChoice;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const pending = useRef(false);
  const continuing = continueWithAvatar && avatarEnabled;
  const heading =
    flow === "portfolio"
      ? copy.portfolio
      : target === "investor"
        ? copy.profile
        : copy.welcome;

  async function launch() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(false);
    try {
      const response = await fetch("/api/bff/onboarding/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ flow, target }),
      });
      const data = await response.json();
      if (!response.ok || typeof data.url !== "string" || !data.url) {
        throw new Error("Onboarding unavailable");
      }
      window.location.assign(data.url);
    } catch {
      setError(true);
      pending.current = false;
      setBusy(false);
    }
  }

  const questionnaireLabel = resumeQuestionnaire
    ? copy.resume
    : copy.questionnaire.action;

  return (
    <section className={styles.welcome} aria-labelledby="onboarding-title">
      {target === "create" && (
        <ol className={styles.journey} aria-label={copy.journeyLabel}>
          <li aria-current={flow === "risk" ? "step" : undefined}>
            <span
              className={
                flow === "portfolio" ? styles.completed : styles.stepNumber
              }
            >
              {flow === "portfolio" ? (
                <Check size={13} weight="bold" aria-label={copy.completed} />
              ) : (
                "01"
              )}
            </span>
            {copy.profileStep}
          </li>
          <li className={styles.connector} aria-hidden="true" />
          <li aria-current={flow === "portfolio" ? "step" : undefined}>
            <span className={styles.stepNumber}>02</span>
            {copy.portfolioStep}
          </li>
        </ol>
      )}

      <header className={styles.intro}>
        <p className={styles.eyebrow}>
          {continuing ? copy.profileComplete : copy.eyebrow}
        </p>
        <h1 id="onboarding-title">
          {heading.title} <span>{heading.accent}</span>
        </h1>
        <p className={styles.subtitle}>
          {avatarEnabled ? heading.description : copy.manualDescription}
        </p>
      </header>

      <div
        className={`${styles.choices} ${!avatarEnabled || continuing ? styles.singleChoice : ""}`}
      >
        {avatarEnabled && (
          <article className={`${styles.card} ${styles.voiceCard}`}>
            <div className={styles.modeLabel}>
              <Waveform size={16} aria-hidden="true" />
              {copy.avatar.label}
            </div>
            <div className={styles.voicePreview} aria-hidden="true">
              <div className={styles.orbit} />
              <div className={styles.orbitInner} />
              <div className={styles.avatarOrb}>
                <div className={styles.avatarEyes}>
                  <span />
                  <span />
                </div>
              </div>
              <div className={styles.voiceCaption}>
                <span className={styles.soundWave}>
                  {[8, 15, 22, 12, 28, 18, 10, 23, 16, 8].map(
                    (height, index) => (
                      <i key={index} style={{ height }} />
                    ),
                  )}
                </span>
                <span>{copy.avatar.preview}</span>
              </div>
              <span className={styles.micBadge}>
                <Microphone size={18} />
              </span>
            </div>
            <div className={styles.cardBody}>
              <h2>{copy.avatar.title}</h2>
              <p>{copy.avatar.description}</p>
              <button
                type="button"
                onClick={launch}
                disabled={busy}
                aria-busy={busy}
                className={styles.voiceButton}
              >
                <span>
                  {busy
                    ? copy.preparing
                    : continuing
                      ? copy.continueAvatar
                      : copy.avatar.action}
                </span>
                <ArrowRight size={20} aria-hidden="true" />
              </button>
              <span className={styles.cardNote}>{copy.avatar.note}</span>
            </div>
          </article>
        )}

        {!continuing && (
          <article className={`${styles.card} ${styles.formCard}`}>
            <div className={styles.modeLabel}>
              <ListChecks size={16} aria-hidden="true" />
              {copy.questionnaire.label}
            </div>
            <div className={styles.formPreview} aria-hidden="true">
              <div className={styles.paperBack} />
              <div className={styles.paper}>
                <div className={styles.paperHeading}>
                  <span>{copy.questionnaire.previewLabel}</span>
                  <span>01</span>
                </div>
                <p>{copy.questionnaire.previewQuestion}</p>
                <div className={styles.exampleAnswer}>
                  <span />
                  {copy.questionnaire.previewAnswer}
                </div>
                <div className={styles.examplePlaceholder}>
                  <span />
                  <i />
                </div>
                <div className={styles.paperProgress}>
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            </div>
            <div className={styles.cardBody}>
              <h2>{copy.questionnaire.title}</h2>
              <p>{copy.questionnaire.description}</p>
              <button
                type="button"
                onClick={onQuestionnaire}
                disabled={busy}
                className={styles.formButton}
              >
                <span>{questionnaireLabel}</span>
                <ArrowRight size={20} aria-hidden="true" />
              </button>
              <span className={styles.cardNote}>{copy.questionnaire.note}</span>
            </div>
          </article>
        )}
      </div>

      {error && (
        <p role="alert" className={styles.error}>
          {copy.unavailable}
        </p>
      )}
      {continuing && (
        <button
          type="button"
          onClick={onQuestionnaire}
          disabled={busy}
          className={styles.switchMode}
        >
          {copy.useQuestionnaire}
          <ArrowRight size={16} aria-hidden="true" />
        </button>
      )}
      <p className={styles.reassurance}>
        <CheckCircle size={16} aria-hidden="true" />
        {copy.reviewNote}
      </p>
    </section>
  );
}
