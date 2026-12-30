import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  CalendarBlank,
  CheckCircle,
  Compass,
  HardDrive,
  MagnifyingGlass,
  Package,
  ShieldCheck,
  Users,
} from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import { isOwnerManager } from "./catalog";
import { useOnboarding } from "./OnboardingContext";
import SetupChecklist from "./SetupChecklist";

export default function WelcomeWizardModal() {
  const {
    isEligible,
    wizardOpen,
    wizardSteps,
    capabilities,
    availableTours,
    onboardingState,
    busy,
    closeWizard,
    completeWizard,
    startTour,
    isTourAvailableHere,
  } = useOnboarding();

  const [stepIndex, setStepIndex] = useState(0);
  const [suppressRestoreFocus, setSuppressRestoreFocus] = useState(false);
  const primaryActionRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!wizardOpen) {
      setStepIndex(0);
      setSuppressRestoreFocus(false);
    }
  }, [wizardOpen]);

  if (!isEligible || wizardSteps.length === 0) {
    return null;
  }

  const safeIndex = Math.min(stepIndex, wizardSteps.length - 1);
  const currentStep = wizardSteps[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === wizardSteps.length - 1;
  const ownerManager = isOwnerManager(capabilities);
  const dismissLabel =
    onboardingState.welcomeStatus === "pending" && !isLast ? "Omitir por ahora" : "Cerrar";

  const handleClose = (markDismissed: boolean, preserveNextFocus = false) => {
    if (preserveNextFocus) {
      setSuppressRestoreFocus(true);
    }
    setStepIndex(0);
    void closeWizard(markDismissed);
  };

  const handleComplete = () => {
    setStepIndex(0);
    void completeWizard();
  };

  return (
    <Modal
      open={wizardOpen}
      onClose={() => handleClose(true)}
      title="Guía rápida de Nightingale"
      maxWidth={600}
      restoreFocus={!suppressRestoreFocus}
      initialFocusRef={primaryActionRef}
      footer={
        <div className="onboarding-wizard__footer">
          <button
            type="button"
            className="btn btn--subtle"
            disabled={busy}
            onClick={() => handleClose(true)}
          >
            {dismissLabel}
          </button>
          <div className="onboarding-wizard__footer-nav">
            {!isFirst && (
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => setStepIndex((idx) => Math.max(0, idx - 1))}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Anterior
              </button>
            )}
            {isLast ? (
              <button
                ref={primaryActionRef}
                type="button"
                className="btn btn--primary"
                disabled={busy}
                onClick={handleComplete}
              >
                <CheckCircle size={16} aria-hidden="true" />
                Listo, empezar a trabajar
              </button>
            ) : (
              <button
                ref={primaryActionRef}
                type="button"
                className="btn btn--primary"
                disabled={busy}
                onClick={() =>
                  setStepIndex((idx) => Math.min(wizardSteps.length - 1, idx + 1))
                }
              >
                Siguiente
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="onboarding-wizard">
        <div className="onboarding-progress" aria-label="Progreso de la guía">
          <div className="onboarding-progress__meta">
            <span className="tabular-nums">
              Paso {safeIndex + 1} de {wizardSteps.length}
            </span>
            <span>{ownerManager ? "Titular de consulta" : "Equipo de consulta"}</span>
          </div>
          <div className="onboarding-progress__track" aria-hidden="true">
            {wizardSteps.map((step, idx) => (
              <span
                key={step.id}
                className={`onboarding-progress__segment${idx <= safeIndex ? " is-active" : ""}`}
              />
            ))}
          </div>
        </div>

        <div className="onboarding-step-head">
          <h3 className="onboarding-title">{currentStep.title}</h3>
          <p className="onboarding-step-lead">{currentStep.subtitle}</p>
        </div>

        {currentStep.id === "welcome" && (
          <ul className="onboarding-points">
            <li className="onboarding-point">
              <CalendarBlank size={18} aria-hidden="true" className="onboarding-point__icon" />
              <div className="onboarding-point__copy">
                <p className="onboarding-point__title">Agenda y citas</p>
                <p className="onboarding-point__detail">
                  Vistas Día, Semana y Mes con acciones rápidas y registro directo sin perder contexto.
                </p>
              </div>
            </li>
            <li className="onboarding-point">
              <Users size={18} aria-hidden="true" className="onboarding-point__icon" />
              <div className="onboarding-point__copy">
                <p className="onboarding-point__title">Pacientes y fichas separadas</p>
                <p className="onboarding-point__detail">
                  Directorio administrativo aislado del registro clínico; cada usuario ve solo las secciones autorizadas.
                </p>
              </div>
            </li>
            {capabilities.canReadInventory && (
              <li className="onboarding-point">
                <Package size={18} aria-hidden="true" className="onboarding-point__icon" />
                <div className="onboarding-point__copy">
                  <p className="onboarding-point__title">Inventario del consultorio</p>
                  <p className="onboarding-point__detail">
                    Control de existencias, lotes FEFO, conteos rápidos y reposición desde el tablero.
                  </p>
                </div>
              </li>
            )}
            <li className="onboarding-point">
              <HardDrive size={18} aria-hidden="true" className="onboarding-point__icon" />
              <div className="onboarding-point__copy">
                <p className="onboarding-point__title">Local-first y sincronización silenciosa</p>
                <p className="onboarding-point__detail">
                  Trabaja incluso sin internet; solo verás «Por revisar» cuando un cambio requiera tu decisión.
                </p>
              </div>
            </li>
            <li className="onboarding-point">
              <MagnifyingGlass size={18} aria-hidden="true" className="onboarding-point__icon" />
              <div className="onboarding-point__copy">
                <p className="onboarding-point__title">Búsqueda y atajos con Ctrl+K</p>
                <p className="onboarding-point__detail">
                  Presiona Ctrl+K (Cmd+K en Mac) para abrir fichas o acciones rápidas al instante.
                </p>
              </div>
            </li>
          </ul>
        )}

        {currentStep.id === "tours" && (
          <>
            {wizardOpen && ownerManager && (
              <>
                <SetupChecklist onNavigate={() => handleClose(false, true)} />
                <div className="onboarding-point">
                  <ShieldCheck size={18} aria-hidden="true" className="onboarding-point__icon" />
                  <div className="onboarding-point__copy">
                    <p className="onboarding-point__title">Equipo y permisos</p>
                    <p className="onboarding-point__detail">
                      Invita asistentes por código y ajusta permisos en{" "}
                      <Link
                        to="/configuracion/permisos-clinicos"
                        onClick={() => handleClose(false, true)}
                      >
                        Equipo y permisos
                      </Link>
                      .
                    </p>
                  </div>
                </div>
              </>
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
                        onClick={() => {
                          setSuppressRestoreFocus(true);
                          setStepIndex(0);
                          startTour(tour.id);
                        }}
                      >
                        <Compass size={14} aria-hidden="true" />
                        {completed ? "Repetir" : "Recorrer"}
                      </button>
                    ) : tour.fallbackRoute ? (
                      <Link
                        to={tour.fallbackRoute}
                        className="btn small-button"
                        onClick={() => handleClose(false, true)}
                      >
                        <span>{tour.fallbackCtaLabel ?? "Ir"}</span>
                        <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}
