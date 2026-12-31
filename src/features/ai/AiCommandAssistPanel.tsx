import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  CalendarPlus,
  CircleNotch,
  Heartbeat,
  ShieldCheck,
  Sparkle,
} from "@phosphor-icons/react";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import { recordMeasurementsBatch, type MeasurementState } from "../../shared/api/clinical";
import {
  buildMeasurementBatchInputs,
  interpretAiCommand,
  normalizeMeasurementUcumUnit,
  parseAiError,
  privacyBadgeMeta,
  type AiCommandIntent,
} from "../../shared/api/ai";
import { listPatientsDirectory } from "../../shared/api/patients";
import { showToast } from "../../shared/ui/toast";
import { civilToday } from "../appointments/presentation";

interface Props {
  open: boolean;
  query: string;
  timeZone: string;
  onBack: () => void;
  onClosePalette: () => void;
}

/**
 * Natural-language command review panel rendered inline inside `CommandPalette` (`T30`).
 * Strictly Human-in-the-Loop: presents the interpreted intent, resolves matching patient,
 * and writes/navigates only on explicit user confirmation.
 */
export default function AiCommandAssistPanel({
  open,
  query,
  timeZone,
  onBack,
  onClosePalette,
}: Props) {
  const navigate = useNavigate();
  const session = useOptionalSessionAccess();
  const canWriteMeasurements =
    session?.clinicalAccess?.clinicalPermissions.measurements === "read_write";

  const [loading, setLoading] = useState(false);
  const [savingVitals, setSavingVitals] = useState(false);
  const [intent, setIntent] = useState<AiCommandIntent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [matchedPatients, setMatchedPatients] = useState<
    Array<{ patientId: string; fullName: string }>
  >([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !query.trim()) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setIntent(null);
    setMatchedPatients([]);
    setSelectedPatientId(null);
    void interpretAiCommand({ query, todayCivil: civilToday(timeZone) })
      .then((res) => {
        if (!cancelled) setIntent(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(parseAiError(err).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, query, timeZone]);

  useEffect(() => {
    const q = intent?.patientQuery?.trim();
    if (!open || !q) {
      setMatchedPatients([]);
      setSelectedPatientId(null);
      return;
    }
    let cancelled = false;
    void listPatientsDirectory({
      q,
      todayCivil: civilToday(timeZone),
      timeZone,
      shows: 5,
    })
      .then((page) => {
        if (cancelled) return;
        const mapped = page.items
          .map((item) => item.row.provisional?.state ?? item.row.accepted?.state ?? null)
          .filter((s): s is NonNullable<typeof s> => Boolean(s))
          .map((s) => ({ patientId: s.patientId, fullName: s.fullName ?? "Paciente" }));
        setMatchedPatients(mapped);
        setSelectedPatientId(mapped.length === 1 ? mapped[0].patientId : null);
      })
      .catch(() => {
        if (!cancelled) setMatchedPatients([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, intent?.patientQuery, timeZone]);

  function handleConfirmNavigation() {
    if (!intent) return;
    onClosePalette();
    if (intent.action === "book_appointment") {
      const params = new URLSearchParams();
      if (selectedPatientId) params.set("paciente", selectedPatientId);
      if (intent.date) params.set("fecha", intent.date);
      if (intent.time) params.set("desde", intent.time);
      if (intent.reason) params.set("motivo", intent.reason);
      navigate(`/cita/nueva?${params.toString()}`);
      return;
    }
    if (intent.action === "open_patient") {
      if (selectedPatientId) {
        navigate(`/paciente/${selectedPatientId}`);
      } else if (intent.patientQuery) {
        navigate(`/pacientes?q=${encodeURIComponent(intent.patientQuery)}`);
      }
      return;
    }
    if (intent.action === "record_vitals") {
      if (intent.patientQuery) {
        navigate(`/pacientes?q=${encodeURIComponent(intent.patientQuery)}`);
      } else {
        navigate("/pacientes");
      }
    }
  }

  async function handleSaveVitalsDirect() {
    if (!intent || !selectedPatientId || !canWriteMeasurements || savingVitals) return;
    const inputs = buildMeasurementBatchInputs<MeasurementState["kind"]>(
      selectedPatientId,
      null,
      intent.measurements,
    );
    if (inputs.length === 0) return;

    setSavingVitals(true);
    setError(null);
    try {
      await recordMeasurementsBatch(inputs);
      showToast("Signos vitales registrados.", { tone: "success" });
      onClosePalette();
      navigate(`/paciente/${selectedPatientId}/clinica?seccion=measurements`);
    } catch (err: unknown) {
      setError(parseAiError(err).message);
    } finally {
      setSavingVitals(false);
    }
  }

  return (
    <div className="ai-command-review">
      <div className="ai-command-review__head">
        <button type="button" className="btn btn--subtle small-button" onClick={onBack}>
          <ArrowLeft size={14} aria-hidden="true" />
          Volver a búsqueda
        </button>
        <span className="small muted">Asistente de comandos (IA)</span>
      </div>

      {loading && (
        <div className="state-block" role="status">
          <CircleNotch size={24} className="spin" aria-hidden="true" />
          <p className="muted">Interpretando instrucción…</p>
        </div>
      )}

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}

      {intent && (
        <div className="ai-command-review__body">
          <span
            className="badge"
            data-tone={privacyBadgeMeta(intent.privacyReport.privacyBadge).tone}
          >
            <ShieldCheck size={14} aria-hidden="true" />
            {privacyBadgeMeta(intent.privacyReport.privacyBadge).label}
          </span>
          <p>
            <strong>Propuesta:</strong> {intent.summary || query}
          </p>
          {intent.date && (
            <p className="small muted tabular">
              Fecha sugerida: {intent.date}
              {intent.time ? ` · ${intent.time}` : ""}
            </p>
          )}
          {intent.reason && (
            <p className="small muted">Motivo sugerido: {intent.reason}</p>
          )}
          {matchedPatients.length > 0 && (
            <fieldset className="ai-draft-section">
              <legend className="small muted">Paciente coincidente</legend>
              {matchedPatients.map((p) => (
                <label key={p.patientId} className="checkbox-row">
                  <input
                    type="radio"
                    name="ai-command-patient"
                    checked={selectedPatientId === p.patientId}
                    onChange={() => setSelectedPatientId(p.patientId)}
                  />
                  <span>{p.fullName}</span>
                </label>
              ))}
            </fieldset>
          )}
          {intent.measurements.length > 0 && (
            <ul className="ai-draft-list tabular">
              {intent.measurements.map((m, idx) => (
                <li key={`${m.kind}-${idx}`}>
                  {m.label}:{" "}
                  {m.kind === "blood_pressure"
                    ? `${m.systolicValue ?? "—"}/${m.diastolicValue ?? "—"}`
                    : (m.value ?? "—")}{" "}
                  {normalizeMeasurementUcumUnit(m.kind, m.unit)}
                </li>
              ))}
            </ul>
          )}
          {intent.action === "record_vitals" && selectedPatientId && !canWriteMeasurements && (
            <p className="notice small" role="status">
              No tienes permiso de escritura en mediciones para guardar directamente.
            </p>
          )}
          {intent.warnings.length > 0 && (
            <p className="notice small" role="status">
              {intent.warnings.join(" ")}
            </p>
          )}

          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onBack}>
              Cancelar
            </button>
            {intent.action === "book_appointment" && (
              <button type="button" className="btn btn--primary" onClick={handleConfirmNavigation}>
                <CalendarPlus size={14} aria-hidden="true" />
                Abrir formulario prellenado
              </button>
            )}
            {intent.action === "open_patient" && (
              <button type="button" className="btn btn--primary" onClick={handleConfirmNavigation}>
                <Sparkle size={14} aria-hidden="true" />
                {selectedPatientId ? "Abrir ficha" : "Buscar paciente"}
              </button>
            )}
            {intent.action === "record_vitals" &&
              (selectedPatientId && canWriteMeasurements && intent.measurements.length > 0 ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={savingVitals}
                  onClick={() => void handleSaveVitalsDirect()}
                >
                  {savingVitals ? (
                    <CircleNotch size={14} className="spin" aria-hidden="true" />
                  ) : (
                    <Heartbeat size={14} aria-hidden="true" />
                  )}
                  Registrar signos vitales
                </button>
              ) : (
                <button type="button" className="btn btn--primary" onClick={handleConfirmNavigation}>
                  <Heartbeat size={14} aria-hidden="true" />
                  Buscar paciente para registrar signos
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
