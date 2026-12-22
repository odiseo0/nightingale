import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowsClockwise,
  CircleNotch,
  Warning,
} from "@phosphor-icons/react";
import TimePicker, { parseTimeValue } from "../../../components/primitives/TimePicker";
import { getAccountView } from "../../../shared/api/account";
import { isSyncCycleComplete, syncNow } from "../../../shared/api/identity";
import { createRule } from "../../../shared/api/scheduling";
import {
  createService,
  listCatalog,
  offerService,
} from "../../../shared/api/services";
import { civilToday, mutationErrorMessage } from "../../appointments/presentation";
import {
  formatSelectedWeekdays,
  WEEKDAY_OPTIONS,
  type InitialSetupSummary,
} from "./types";

interface StepInitialSetupProps {
  timeZone: string;
  initialSyncOk: boolean;
  onComplete: (summary: InitialSetupSummary) => void;
  onSkipToSummary: () => void;
  onSkipToAgenda: () => Promise<void>;
}

const timeToMinutes = (raw: string): number | null => {
  const parsed = parseTimeValue(raw);
  return parsed ? parsed.hour * 60 + parsed.minute : null;
};

export default function StepInitialSetup({
  timeZone,
  initialSyncOk,
  onComplete,
  onSkipToSummary,
  onSkipToAgenda,
}: StepInitialSetupProps) {
  const baseId = useId();
  const [loading, setLoading] = useState(true);
  const [retryingSync, setRetryingSync] = useState(false);
  const [saving, setSaving] = useState(false);
  const [skippingAgenda, setSkippingAgenda] = useState(false);
  const [professionalId, setProfessionalId] = useState<string | null>(null);
  const [resolvedTimeZone, setResolvedTimeZone] = useState(timeZone || "America/Caracas");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [serviceName, setServiceName] = useState("Consulta general");
  const [durationMinutes, setDurationMinutes] = useState("30");
  const [selectedDays, setSelectedDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [partialLocked, setPartialLocked] = useState(false);

  const serviceNameRef = useRef<HTMLInputElement>(null);
  const durationRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);
  const savingRef = useRef(false);
  const createdServiceIdRef = useRef<string | null>(null);
  const offeredRef = useRef(false);
  const createdWeekdaysRef = useRef<Set<number>>(new Set());

  const loadContext = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    try {
      const [catalog, accountScreen] = await Promise.all([
        listCatalog().catch(() => null),
        getAccountView().catch(() => null),
      ]);
      if (!mountedRef.current) return false;
      if (accountScreen?.account?.timeZone) {
        setResolvedTimeZone(accountScreen.account.timeZone);
      }
      const activeProf = (catalog?.professionals ?? [])
        .filter((row) => row.accepted?.status !== "inactive")
        .map((row) => row.provisional ?? row.accepted ?? null)
        .find(
          (prof) =>
            prof !== null && (!("status" in prof) || prof.status === "active"),
        );
      setProfessionalId(activeProf?.professionalId ?? null);
      return Boolean(activeProf?.professionalId);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadContext();
    return () => {
      mountedRef.current = false;
    };
  }, [loadContext]);

  async function handleRetrySync() {
    if (retryingSync || skippingAgenda) return;
    setRetryingSync(true);
    setErrorMessage(null);
    try {
      const report = await syncNow();
      const found = await loadContext();
      if (!found && mountedRef.current) {
        setErrorMessage(
          isSyncCycleComplete(report)
            ? "La sincronización terminó, pero tu perfil profesional aún no aparece localmente. Puedes reintentar u omitir este paso."
            : "No se pudo conectar todavía para descargar tu perfil profesional. Puedes reintentar u omitir este paso.",
        );
      }
    } catch {
      if (mountedRef.current) {
        setErrorMessage(
          "No se pudo conectar todavía para descargar tu perfil profesional. Puedes reintentar u omitir este paso.",
        );
      }
    } finally {
      if (mountedRef.current) setRetryingSync(false);
    }
  }

  async function handleSkipToAgenda() {
    if (skippingAgenda || saving || retryingSync) return;
    setSkippingAgenda(true);
    try {
      await onSkipToAgenda();
    } finally {
      if (mountedRef.current) setSkippingAgenda(false);
    }
  }

  function toggleDay(iso: number) {
    setSelectedDays((prev) =>
      prev.includes(iso)
        ? prev.filter((day) => day !== iso)
        : [...prev, iso].sort((a, b) => a - b),
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current || !professionalId) return;

    const cleanName = serviceName.trim();
    const durationNum = Number(durationMinutes);
    if (!cleanName) {
      setErrorMessage("Escribe el nombre de tu primer servicio.");
      window.requestAnimationFrame(() => serviceNameRef.current?.focus());
      return;
    }
    if (!Number.isInteger(durationNum) || durationNum < 1 || durationNum > 1440) {
      setErrorMessage("La duración debe ser un número entero entre 1 y 1440 minutos.");
      window.requestAnimationFrame(() => durationRef.current?.focus());
      return;
    }
    if (selectedDays.length === 0) {
      setErrorMessage("Selecciona al menos un día de atención habitual.");
      return;
    }
    const startMinute = timeToMinutes(startTime);
    const endMinute = timeToMinutes(endTime);
    if (startMinute === null || endMinute === null) {
      setErrorMessage("Indica una hora válida de inicio y cierre.");
      return;
    }
    if (endMinute <= startMinute) {
      setErrorMessage("La hora de cierre debe ser posterior a la hora de inicio.");
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setErrorMessage(null);
    try {
      if (!createdServiceIdRef.current) {
        const created = await createService({
          professionalId,
          name: cleanName,
          defaultDurationMinutes: durationNum,
        });
        createdServiceIdRef.current = String(created.entityKey);
        if (mountedRef.current) setPartialLocked(true);
      }

      if (!offeredRef.current) {
        await offerService({
          professionalId,
          serviceId: createdServiceIdRef.current,
          durationMinutesOverride: null,
        });
        offeredRef.current = true;
      }

      const validFrom = civilToday(resolvedTimeZone);
      const orderedDays = [...selectedDays].sort((a, b) => a - b);
      for (const isoWeekday of orderedDays) {
        if (createdWeekdaysRef.current.has(isoWeekday)) continue;
        await createRule({
          professionalId,
          isoWeekday,
          localStartMinute: startMinute,
          localEndMinute: endMinute,
          validFrom,
        });
        createdWeekdaysRef.current.add(isoWeekday);
      }

      void syncNow().catch(() => null);

      onComplete({
        skipped: false,
        serviceName: cleanName,
        durationMinutes: durationNum,
        daysSummary: formatSelectedWeekdays(orderedDays),
        hoursSummary: `${startTime}–${endTime}`,
        rulesCount: orderedDays.length,
      });
    } catch (error: unknown) {
      if (mountedRef.current) {
        setErrorMessage(mutationErrorMessage(error));
      }
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }

  function handleSecondaryAction() {
    if (!partialLocked) {
      onSkipToSummary();
      return;
    }
    const createdDays = [...createdWeekdaysRef.current].sort((a, b) => a - b);
    const parsedDuration = Number(durationMinutes);
    const safeDuration =
      Number.isInteger(parsedDuration) && parsedDuration >= 1 && parsedDuration <= 1440
        ? parsedDuration
        : 30;
    onComplete({
      skipped: false,
      serviceName: serviceName.trim() || "Consulta general",
      durationMinutes: safeDuration,
      daysSummary:
        createdDays.length > 0
          ? formatSelectedWeekdays(createdDays)
          : "Horario pendiente en Configuración",
      hoursSummary: createdDays.length > 0 ? `${startTime}–${endTime}` : "",
      rulesCount: createdDays.length,
    });
  }

  if (loading) {
    return (
      <div className="auth-wizard-step">
        <div className="auth-card__head">
          <h1 id="registro-titulo" className="auth-card__title" tabIndex={-1}>
            Primer servicio y horario
          </h1>
          <p className="auth-card__subtitle">
            Preparando tu perfil profesional para configurar tu agenda inicial.
          </p>
        </div>
        <div className="state-block" role="status" aria-live="polite">
          <CircleNotch size={24} className="spin" aria-hidden="true" />
          <p className="muted">Cargando perfil profesional…</p>
        </div>
      </div>
    );
  }

  if (!professionalId) {
    return (
      <div className="auth-wizard-step">
        <div className="auth-card__head">
          <h1 id="registro-titulo" className="auth-card__title" tabIndex={-1}>
            Primer servicio y horario
          </h1>
          <p className="auth-card__subtitle">
            Este paso es opcional. Tu consulta ya está creada y lista para abrirse.
          </p>
        </div>

        <div className="notice" role="status">
          <Warning size={18} aria-hidden="true" />
          <p>
            {initialSyncOk
              ? "Tu perfil profesional todavía está terminando de descargarse. Reintenta la sincronización u omite este paso por ahora."
              : "La sincronización inicial no pudo completarse por un fallo temporal de red. Puedes reintentar ahora o configurar tu servicio y horario más tarde desde Configuración."}
          </p>
        </div>

        {errorMessage && (
          <div className="notice notice--danger" role="alert">
            <Warning size={18} aria-hidden="true" />
            <p>{errorMessage}</p>
          </div>
        )}

        <div className="auth-wizard__actions">
          <button
            type="button"
            className="btn"
            disabled={retryingSync || skippingAgenda}
            onClick={() => void handleRetrySync()}
          >
            {retryingSync ? (
              <CircleNotch size={16} className="spin" aria-hidden="true" />
            ) : (
              <ArrowsClockwise size={16} aria-hidden="true" />
            )}
            {retryingSync ? "Sincronizando…" : "Reintentar sincronización"}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={retryingSync || skippingAgenda}
            onClick={() => void handleSkipToAgenda()}
          >
            {skippingAgenda ? (
              <CircleNotch size={16} className="spin" aria-hidden="true" />
            ) : (
              <ArrowRight size={16} aria-hidden="true" />
            )}
            Omitir por ahora e ir a la agenda
          </button>
        </div>

        <div className="auth-wizard__secondary-links">
          <button
            type="button"
            className="btn btn--subtle"
            disabled={retryingSync || skippingAgenda}
            onClick={onSkipToSummary}
          >
            Ver resumen de mi consulta
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="auth-wizard-step"
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
    >
      <div className="auth-card__head">
        <h1 id="registro-titulo" className="auth-card__title" tabIndex={-1}>
          Primer servicio y horario
        </h1>
        <p className="auth-card__subtitle">
          Configura un servicio base y tu horario habitual para empezar a agendar citas. Puedes omitir este paso y ajustarlo después.
        </p>
      </div>

      {errorMessage && (
        <div className="notice notice--danger" role="alert">
          <Warning size={18} aria-hidden="true" />
          <p>{errorMessage}</p>
        </div>
      )}

      <fieldset className="settings-fieldset-root" disabled={saving}>
        <fieldset className="settings-fieldset">
          <legend className="settings-fieldset-legend">Primer servicio</legend>
          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${baseId}-service-name`}>Nombre del servicio</label>
              <input
                ref={serviceNameRef}
                id={`${baseId}-service-name`}
                name="serviceName"
                type="text"
                enterKeyHint="next"
                required
                disabled={saving || partialLocked}
                value={serviceName}
                onChange={(event) => setServiceName(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-duration`}>Duración (minutos)</label>
              <input
                ref={durationRef}
                id={`${baseId}-duration`}
                name="durationMinutes"
                type="text"
                inputMode="numeric"
                className="tabular"
                enterKeyHint="done"
                required
                disabled={saving || partialLocked}
                value={durationMinutes}
                onChange={(event) =>
                  setDurationMinutes(event.target.value.replace(/\D/g, "").slice(0, 4))
                }
              />
            </div>
          </div>
        </fieldset>

        <fieldset className="settings-fieldset">
          <legend className="settings-fieldset-legend">Horario habitual</legend>
          <fieldset className="auth-day-fieldset">
            <legend className="small muted">Días de atención</legend>
            <div className="auth-day-pills">
              {WEEKDAY_OPTIONS.map((day) => {
                const active = selectedDays.includes(day.iso);
                return (
                  <button
                    key={day.iso}
                    type="button"
                    className="auth-day-pill"
                    aria-pressed={active}
                    aria-label={day.full}
                    disabled={saving || partialLocked}
                    onClick={() => toggleDay(day.iso)}
                  >
                    {day.short}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${baseId}-start-time`}>Hora de inicio</label>
              <TimePicker
                id={`${baseId}-start-time`}
                name="startTime"
                value={startTime}
                onChange={setStartTime}
                disabled={saving || partialLocked}
                required
              />
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-end-time`}>Hora de cierre</label>
              <TimePicker
                id={`${baseId}-end-time`}
                name="endTime"
                value={endTime}
                onChange={setEndTime}
                disabled={saving || partialLocked}
                required
              />
            </div>
          </div>
          <p className="small muted tabular">
            Zona horaria aplicada: {resolvedTimeZone}.
          </p>
        </fieldset>
      </fieldset>

      <div className="auth-wizard__actions">
        <button
          type="button"
          className="btn"
          disabled={saving}
          onClick={handleSecondaryAction}
        >
          {partialLocked ? "Continuar al resumen" : "Omitir por ahora"}
        </button>
        <button
          type="submit"
          className="btn btn--primary"
          disabled={saving}
        >
          {saving ? (
            <CircleNotch size={16} className="spin" aria-hidden="true" />
          ) : (
            <ArrowRight size={16} aria-hidden="true" />
          )}
          {saving
            ? "Guardando configuración…"
            : partialLocked
              ? "Reintentar guardado"
              : "Guardar y continuar"}
        </button>
      </div>
    </form>
  );
}
