import { FormEvent, useRef, useState } from "react";
import { CircleNotch, PencilSimple, Plus } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  getRemoteProfileHistory,
  setSexAtBirth,
  type ClinicalProfileState,
  type EntityView,
  type SexAtBirth,
  type SourceType,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import {
  baseOfClinical,
  formatClinicalAge,
  formatClinicalKnownDate,
  SEX_AT_BIRTH_LABELS,
  SOURCE_TYPE_LABELS,
} from "./record-helpers";

interface Props {
  patientId: string;
  patientName: string;
  identityLine: string;
  zone: string;
  writable: boolean;
  profile: ClinicalProfileState | null;
  profileView: EntityView<ClinicalProfileState> | null;
  error: string | null;
  onChanged: () => Promise<void>;
}

/** T21 · Perfil clínico (sexo al nacer, edad calculada, fuente e historial remoto). */
export default function ClinicalProfileSection({
  patientId,
  patientName,
  identityLine,
  zone,
  writable,
  profile,
  profileView,
  error,
  onChanged,
}: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [sex, setSex] = useState<string>("");
  const [source, setSource] = useState<SourceType>("unknown");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const busyRef = useRef(false);

  const [historyItems, setHistoryItems] = useState<Record<string, unknown>[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);
  const ageText = profile
    ? formatClinicalAge(profile.birthDate, profile.ageYears, todayIso)
    : "";
  const hasProfileRecord = Boolean(profile && (profile.sexAtBirth || profile.version > 0));

  function openEditModal() {
    setSex(profile?.sexAtBirth ?? "");
    setSource(profile?.sourceType ?? "unknown");
    setSaveError(null);
    setModalOpen(true);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!writable || busyRef.current) return;
    busyRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      await setSexAtBirth(
        {
          patientId,
          sex: (sex || null) as SexAtBirth | null,
          source,
          asOf: todayIso,
        },
        baseOfClinical(profileView),
      );
      setModalOpen(false);
      await onChanged();
    } catch (err: unknown) {
      setSaveError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  async function handleHistoryToggle(open: boolean) {
    if (!open || historyItems !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = (await getRemoteProfileHistory(patientId)) as
        | { items?: Record<string, unknown>[] }
        | Record<string, unknown>[];
      setHistoryItems(Array.isArray(response) ? response : response.items ?? []);
    } catch (err: unknown) {
      setHistoryError(clinicalErrorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }

  return (
    <section className="chart-section-panel card" aria-labelledby="clinical-section-title">
      <div className="clinical-history-head">
        <div className="group">
          <h2 id="clinical-section-title" tabIndex={-1}>
            Perfil clínico
          </h2>
          {profileView?.provisional && (
            <span className="badge" data-tone="amber">
              Guardado localmente
            </span>
          )}
        </div>
        {writable && (
          <button
            type="button"
            className="btn btn--primary small-button"
            onClick={openEditModal}
          >
            {hasProfileRecord ? (
              <PencilSimple size={14} aria-hidden="true" />
            ) : (
              <Plus size={14} aria-hidden="true" />
            )}
            {hasProfileRecord ? "Editar perfil clínico" : "Registrar perfil clínico"}
          </button>
        )}
      </div>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {profile ? (
        <article className="clinical-detail chart-section-detail">
          <dl className="clinical-entry-fields">
            <div>
              <dt>Sexo al nacer</dt>
              <dd>
                {profile.sexAtBirth
                  ? SEX_AT_BIRTH_LABELS[profile.sexAtBirth]
                  : "Sin registrar"}
              </dd>
            </div>
            <div>
              <dt>Edad</dt>
              <dd>{ageText || "Sin registrar"}</dd>
            </div>
            <div>
              <dt>Fecha de nacimiento</dt>
              <dd>
                {profile.birthDate
                  ? formatClinicalKnownDate(profile.birthDate, zone)
                  : "No registrada"}
              </dd>
            </div>
            {profile.sourceType && (
              <div>
                <dt>Fuente</dt>
                <dd>{SOURCE_TYPE_LABELS[profile.sourceType]}</dd>
              </div>
            )}
          </dl>

          <details
            className="clinical-version-history"
            onToggle={(e) => void handleHistoryToggle(e.currentTarget.open)}
          >
            <summary>Historial de versiones en línea</summary>
            <div className="clinical-version-content">
              {historyLoading && (
                <p className="small muted" role="status">
                  <CircleNotch size={14} aria-hidden="true" /> Consultando historial…
                </p>
              )}
              {historyError && (
                <p className="small muted" role="alert">
                  {historyError}
                </p>
              )}
              {historyItems && historyItems.length === 0 && (
                <p className="small muted">Sin cambios remotos registrados.</p>
              )}
              {historyItems && historyItems.length > 0 && (
                <ol>
                  {historyItems.map((entry, index) => (
                    <li key={index} className="small">
                      Versión {String(entry.version ?? index + 1)} ·{" "}
                      {entry.sexAtBirth
                        ? SEX_AT_BIRTH_LABELS[entry.sexAtBirth as SexAtBirth] ??
                          String(entry.sexAtBirth)
                        : "Sin registrar"}
                      {entry.sourceType
                        ? ` · ${SOURCE_TYPE_LABELS[entry.sourceType as SourceType] ?? String(entry.sourceType)}`
                        : ""}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </details>
        </article>
      ) : (
        <p className="clinical-empty muted">
          No hay datos clínicos descargados o guardados en esta sección.
        </p>
      )}

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={hasProfileRecord ? "Editar perfil clínico" : "Registrar perfil clínico"}
      >
        <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
          <div className="clinical-editor-visit">
            <strong>{patientName}</strong>
            {identityLine && <span className="small muted">{identityLine}</span>}
          </div>

          <label className="field">
            <span>Sexo al nacer</span>
            <select
              name="sexAtBirth"
              value={sex}
              onChange={(e) => setSex(e.target.value)}
            >
              <option value="">Sin registrar</option>
              {(Object.entries(SEX_AT_BIRTH_LABELS) as [SexAtBirth, string][]).map(
                ([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ),
              )}
            </select>
          </label>

          <label className="field">
            <span>Fuente</span>
            <select
              name="sourceType"
              value={source}
              onChange={(e) => setSource(e.target.value as SourceType)}
            >
              {(Object.entries(SOURCE_TYPE_LABELS) as [SourceType, string][]).map(
                ([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ),
              )}
            </select>
          </label>

          <p className="small muted">
            La ficha calcula la edad a partir de la fecha de nacimiento. Guardar confirma persistencia local, no aceptación remota.
          </p>

          {saveError && (
            <p className="field-error small" role="alert">
              {saveError}
            </p>
          )}

          <div className="form-actions">
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando…" : "Guardar registro"}
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
