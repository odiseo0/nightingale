import { Compass, Play, X } from "@phosphor-icons/react";
import { isOwnerManager } from "./catalog";
import { useOnboarding } from "./OnboardingContext";

export default function OnboardingBanner() {
  const {
    showAgendaBanner,
    capabilities,
    onboardingState,
    busy,
    openWizard,
    startTour,
    dismissBanner,
  } = useOnboarding();

  if (!showAgendaBanner) {
    return null;
  }

  const ownerManager = isOwnerManager(capabilities);

  return (
    <aside
      className="onboarding-banner"
      aria-label="Guía de inicio"
    >
      <div className="onboarding-banner__copy">
        <span className="onboarding-banner__icon" aria-hidden="true">
          <Compass size={18} />
        </span>
        <div>
          <h2 className="onboarding-banner__title">
            {ownerManager
              ? "Primeros pasos para tu consulta"
              : "Recorrido rápido por Nightingale"}
          </h2>
          <p className="onboarding-banner__text">
            {ownerManager
              ? "Revisa la preparación básica de tu consulta o haz un tour corto por la Agenda sin interrumpir tu trabajo."
              : "Aprende a usar la agenda y los módulos autorizados para tu rol cuando lo necesites."}
          </p>
        </div>
      </div>

      <div className="onboarding-banner__actions">
        <button
          type="button"
          className="btn btn--primary small-button"
          disabled={busy}
          onClick={openWizard}
        >
          <Compass size={14} aria-hidden="true" />
          Abrir guía rápida
        </button>
        <button
          type="button"
          className="btn small-button"
          disabled={busy}
          onClick={() => startTour("agenda")}
        >
          <Play size={14} aria-hidden="true" />
          {onboardingState.tours.agenda ? "Repetir Agenda" : "Recorrer Agenda"}
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Ocultar guía de inicio"
          title="Ocultar aviso"
          disabled={busy}
          onClick={() => void dismissBanner()}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
