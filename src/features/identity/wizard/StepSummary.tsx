import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle, CircleNotch } from "@phosphor-icons/react";
import { getPreferences, setPreference } from "../../../shared/api/account";
import { DEFAULT_ONBOARDING_STATE } from "../../onboarding/catalog";
import type { InitialSetupSummary } from "./types";

interface StepSummaryProps {
  practiceName: string;
  professionalName: string;
  locationSummary: string;
  timeZone: string;
  specialtyLabels: string[];
  setupSummary: InitialSetupSummary;
  onFinish: () => Promise<void>;
}

export default function StepSummary({
  practiceName,
  professionalName,
  locationSummary,
  timeZone,
  specialtyLabels,
  setupSummary,
  onFinish,
}: StepSummaryProps) {
  const [finishing, setFinishing] = useState(false);
  const welcomeMarkedRef = useRef(false);
  const mountedRef = useRef(true);

  const markWelcomeCompleted = useCallback(async () => {
    if (welcomeMarkedRef.current) return;
    try {
      const prefs = await getPreferences().catch(() => null);
      await setPreference({
        key: "onboardingState",
        value: {
          ...(prefs?.onboardingState ?? DEFAULT_ONBOARDING_STATE),
          welcomeStatus: "completed",
        },
      });
      welcomeMarkedRef.current = true;
    } catch {
      // Mejor esfuerzo: no impide entrar a la agenda.
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void markWelcomeCompleted();
    return () => {
      mountedRef.current = false;
    };
  }, [markWelcomeCompleted]);

  async function handleFinish() {
    if (finishing) return;
    setFinishing(true);
    try {
      await markWelcomeCompleted();
      await onFinish();
    } finally {
      if (mountedRef.current) setFinishing(false);
    }
  }

  return (
    <div className="auth-wizard-step">
      <div className="auth-card__head">
        <div className="auth-summary-head">
          <CheckCircle size={24} aria-hidden="true" />
          <h1 id="registro-titulo" className="auth-card__title" tabIndex={-1}>
            Tu consulta está lista
          </h1>
        </div>
        <p className="auth-card__subtitle">
          Ya puedes empezar a usar Nightingale. Todos tus ajustes siguen disponibles en Configuración cuando quieras.
        </p>
      </div>

      <dl className="auth-summary-list">
        <div className="auth-summary-item">
          <dt>Consulta</dt>
          <dd>{practiceName || "—"}</dd>
        </div>
        <div className="auth-summary-item">
          <dt>Profesional</dt>
          <dd>{professionalName || "—"}</dd>
        </div>
        <div className="auth-summary-item">
          <dt>Ubicación y zona horaria</dt>
          <dd className="tabular">
            {locationSummary || "—"} · {timeZone || "—"}
          </dd>
        </div>
        <div className="auth-summary-item">
          <dt>Especialidades habilitadas</dt>
          <dd>
            {["Medicina general", ...specialtyLabels].join(", ")}
          </dd>
        </div>
        <div className="auth-summary-item">
          <dt>Primer servicio y horario</dt>
          <dd className="tabular">
            {setupSummary.skipped
              ? "Omitido por ahora (puedes crearlos desde Configuración)"
              : `${setupSummary.serviceName} · ${setupSummary.durationMinutes} min · ${setupSummary.daysSummary}${setupSummary.hoursSummary ? ` ${setupSummary.hoursSummary}` : ""}`}
          </dd>
        </div>
      </dl>

      <div className="auth-wizard__actions">
        <span className="small muted auth-wizard__actions-hint">
          Las guías interactivas siguen disponibles en Ayuda.
        </span>
        <button
          type="button"
          className="btn btn--primary"
          disabled={finishing}
          onClick={() => void handleFinish()}
        >
          {finishing ? (
            <CircleNotch size={16} className="spin" aria-hidden="true" />
          ) : (
            <ArrowRight size={16} aria-hidden="true" />
          )}
          {finishing ? "Abriendo agenda…" : "Ir a mi agenda"}
        </button>
      </div>
    </div>
  );
}
