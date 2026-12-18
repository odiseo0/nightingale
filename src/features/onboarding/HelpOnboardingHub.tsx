import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowCounterClockwise,
  ArrowRight,
  CheckCircle,
  Compass,
  Play,
} from "@phosphor-icons/react";
import { useOnboarding } from "./OnboardingContext";

interface HelpOnboardingHubProps {
  onActionStart: () => void;
}

export default function HelpOnboardingHub({ onActionStart }: HelpOnboardingHubProps) {
  const {
    isEligible,
    availableTours,
    onboardingState,
    busy,
    openWizard,
    startTour,
    resetOnboarding,
    isTourAvailableHere,
  } = useOnboarding();
  const [resetFeedback, setResetFeedback] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  if (!isEligible) {
    return null;
  }

  const handleReset = async () => {
    setResetFeedback(null);
    const ok = await resetOnboarding();
    setResetFeedback(
      ok
        ? {
            tone: "ok",
            text: "Guías interactivas reiniciadas. La invitación volverá a mostrarse en Agenda.",
          }
        : {
            tone: "error",
            text: "No se pudieron reiniciar las guías en este momento.",
          },
    );
  };

  return (
    <section className="onboarding-help-hub" aria-label="Guías interactivas">
      <div className="onboarding-help-hub__head">
        <h3 className="onboarding-help-hub__title">Guías interactivas</h3>
        <div className="onboarding-popover__actions">
          <button
            type="button"
            className="btn small-button"
            disabled={busy}
            onClick={() => {
              setResetFeedback(null);
              onActionStart();
              openWizard();
            }}
          >
            <Compass size={14} aria-hidden="true" />
            Guía rápida
          </button>
          <button
            type="button"
            className="btn btn--subtle small-button"
            disabled={busy}
            onClick={() => void handleReset()}
          >
            <ArrowCounterClockwise size={14} aria-hidden="true" />
            Reiniciar
          </button>
        </div>
      </div>

      {resetFeedback && (
        <p
          role={resetFeedback.tone === "error" ? "alert" : "status"}
          aria-live={resetFeedback.tone === "error" ? "assertive" : "polite"}
          className={
            resetFeedback.tone === "error"
              ? "onboarding-hub-feedback onboarding-hub-feedback--error"
              : "onboarding-hub-feedback"
          }
        >
          {resetFeedback.text}
        </p>
      )}

      <ul className="onboarding-tour-grid">
        {availableTours.map((tour) => {
          const completed = onboardingState.tours[tour.id];
          const availableHere = isTourAvailableHere(tour);
          return (
            <li key={tour.id} className="onboarding-tour-row">
              <div className="onboarding-tour-row__info">
                <span className="onboarding-tour-row__title">
                  {completed && (
                    <CheckCircle
                      size={16}
                      aria-hidden="true"
                      className="onboarding-setup-item__icon--done"
                    />
                  )}
                  <span>{tour.title}</span>
                </span>
                <p className="onboarding-tour-row__summary">
                  {availableHere ? tour.summary : tour.unavailableHint ?? tour.summary}
                </p>
              </div>
              {availableHere ? (
                <button
                  type="button"
                  className="btn small-button"
                  disabled={busy}
                  onClick={() => {
                    setResetFeedback(null);
                    onActionStart();
                    startTour(tour.id);
                  }}
                >
                  <Play size={14} aria-hidden="true" />
                  {completed ? "Repetir" : "Recorrer"}
                </button>
              ) : tour.fallbackRoute ? (
                <Link
                  to={tour.fallbackRoute}
                  className="btn small-button"
                  onClick={() => {
                    setResetFeedback(null);
                    onActionStart();
                  }}
                >
                  <span>{tour.fallbackCtaLabel ?? "Ir"}</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
