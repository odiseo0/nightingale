import { FormEvent, useEffect, useRef, useState } from "react";
import { CircleNotch, IdentificationCard, PencilSimple, Plus } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  getRemoteProfileHistory,
  setPerinatalProfile,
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
  localTodayIso,
  SEX_AT_BIRTH_LABELS,
  SOURCE_TYPE_LABELS,
} from "./record-helpers";
import Select from "../../components/primitives/Select";

interface Props {
  patientId: string;
  patientName?: string;
  identityLine?: string;
  zone: string;
  writable: boolean;
  profile: ClinicalProfileState | null;
  profileView: EntityView<ClinicalProfileState> | null;
  error: string | null;
  onChanged: () => Promise<void>;
  embedded?: boolean;
  sectionDomId?: string;
}

/** T21 · Perfil clínico (sexo al nacer, edad calculada, fuente e historial remoto). */
export default function ClinicalProfileSection({
  patientId,
  zone,
  writable,
  profile,
  profileView,
  error,
  onChanged,
  embedded = false,
  sectionDomId,
}: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [sex, setSex] = useState<string>("");
  const [gaWeeks, setGaWeeks] = useState<string>("");
  const [gaDays, setGaDays] = useState<string>("");
  const [birthWeightG, setBirthWeightG] = useState<string>("");
  const [source, setSource] = useState<SourceType>("unknown");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    weeks?: string;
    days?: string;
    weight?: string;
  }>({});
  const busyRef = useRef(false);
  const activePatientIdRef = useRef(patientId);
  activePatientIdRef.current = patientId;
  const historyGenRef = useRef(0);
  const weeksRef = useRef<HTMLInputElement | null>(null);
  const daysRef = useRef<HTMLInputElement | null>(null);
  const weightRef = useRef<HTMLInputElement | null>(null);

  const [historyItems, setHistoryItems] = useState<Record<string, unknown>[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    setModalOpen(false);
    setHistoryItems(null);
    setHistoryLoading(false);
    setHistoryError(null);
    setSaveError(null);
    setFieldErrors({});
  }, [patientId]);

  const todayIso = localTodayIso();
  const ageText = profile
    ? formatClinicalAge(profile.birthDate, profile.ageYears, todayIso)
    : "";
  const hasProfileRecord = Boolean(
    profile &&
      (profile.sexAtBirth ||
        profile.gestationalAgeWeeks != null ||
        profile.birthWeightG != null ||
        profile.version > 0),
  );

  function openEditModal() {
    setSex(profile?.sexAtBirth ?? "");
    setGaWeeks(
      profile?.gestationalAgeWeeks != null ? String(profile.gestationalAgeWeeks) : "",
    );
    setGaDays(
      profile?.gestationalAgeDays != null ? String(profile.gestationalAgeDays) : "",
    );
    setBirthWeightG(profile?.birthWeightG != null ? String(profile.birthWeightG) : "");
    setSource(profile?.sourceType ?? "unknown");
    setSaveError(null);
    setFieldErrors({});
    setModalOpen(true);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!writable || busyRef.current) return;

    const weeksVal = gaWeeks.trim() ? Number(gaWeeks.trim()) : null;
    const daysVal = gaDays.trim() ? Number(gaDays.trim()) : null;
    const weightVal = birthWeightG.trim() ? Number(birthWeightG.trim()) : null;

    const nextFieldErrors: { weeks?: string; days?: string; weight?: string } = {};
    if (
      weeksVal !== null &&
      (!Number.isInteger(weeksVal) || weeksVal < 22 || weeksVal > 44)
    ) {
      nextFieldErrors.weeks = "Las semanas de gestación deben ser un entero entre 22 y 44.";
    }
    if (daysVal !== null && (!Number.isInteger(daysVal) || daysVal < 0 || daysVal > 6)) {
      nextFieldErrors.days = "Los días de gestación deben ser un entero entre 0 y 6.";
    } else if (daysVal !== null && weeksVal === null) {
      nextFieldErrors.days = "Los días de edad gestacional requieren indicar semanas.";
    }
    if (
      weightVal !== null &&
      (!Number.isInteger(weightVal) || weightVal < 200 || weightVal > 7000)
    ) {
      nextFieldErrors.weight = "El peso al nacer debe estar entre 200 y 7000 g.";
    }

    if (nextFieldErrors.weeks || nextFieldErrors.days || nextFieldErrors.weight) {
      setFieldErrors(nextFieldErrors);
      if (nextFieldErrors.weeks) weeksRef.current?.focus();
      else if (nextFieldErrors.days) daysRef.current?.focus();
      else if (nextFieldErrors.weight) weightRef.current?.focus();
      return;
    }
    setFieldErrors({});

    let sexSaved = false;
    busyRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      let currentBase = baseOfClinical(profileView);
      const nextSex = (sex || null) as SexAtBirth | null;
      const sexChanged =
        (profile?.sexAtBirth ?? null) !== nextSex ||
        (nextSex !== null && (profile?.sourceType ?? "unknown") !== source);

      if (sexChanged) {
        const res = await setSexAtBirth(
          {
            patientId,
            sex: nextSex,
            source,
            asOf: todayIso,
          },
          currentBase,
        );
        sexSaved = true;
        if (typeof res === "object" && "saved" in res) {
          currentBase = { operationId: res.saved.operationId };
        }
      }

      const hasPerinatalValues =
        weeksVal !== null ||
        daysVal !== null ||
        weightVal !== null ||
        profile?.gestationalAgeWeeks != null ||
        profile?.gestationalAgeDays != null ||
        profile?.birthWeightG != null;
      const perinatalChanged =
        (profile?.gestationalAgeWeeks ?? null) !== weeksVal ||
        (profile?.gestationalAgeDays ?? null) !== daysVal ||
        (profile?.birthWeightG ?? null) !== weightVal ||
        (hasPerinatalValues && (profile?.sourceType ?? "unknown") !== source);

      if (perinatalChanged) {
        await setPerinatalProfile(
          {
            patientId,
            gestationalAgeWeeks: weeksVal,
            gestationalAgeDays: daysVal,
            birthWeightG: weightVal,
            source,
            asOf: todayIso,
          },
          currentBase,
        );
      }

      setModalOpen(false);
      await onChanged();
    } catch (err: unknown) {
      if (sexSaved) {
        void onChanged();
      }
      setSaveError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  async function handleHistoryToggle(open: boolean) {
    if (!open || historyItems !== null || historyLoading) return;
    const targetPatient = patientId;
    const gen = ++historyGenRef.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = (await getRemoteProfileHistory(targetPatient)) as
        | { items?: Record<string, unknown>[] }
        | Record<string, unknown>[];
      if (gen !== historyGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setHistoryItems(Array.isArray(response) ? response : response.items ?? []);
    } catch (err: unknown) {
      if (gen !== historyGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setHistoryError(clinicalErrorMessage(err));
    } finally {
      if (gen === historyGenRef.current && activePatientIdRef.current === targetPatient) {
        setHistoryLoading(false);
      }
    }
  }

  const headingId = embedded
    ? sectionDomId
      ? `${sectionDomId}-title`
      : "clinical-profile-block-title"
    : "clinical-section-title";

  return (
    <section
      id={sectionDomId}
      className={embedded ? "clinical-hub-block" : "chart-section-panel card"}
      aria-labelledby={headingId}
    >
      <div className="clinical-history-head">
        <div className="group">
          {embedded ? (
            <h3 id={headingId} tabIndex={-1} className="clinical-hub-block__heading">
              <IdentificationCard size={16} aria-hidden="true" />
              <span>Datos base y perinatales</span>
            </h3>
          ) : (
            <h2 id={headingId} tabIndex={-1}>
              Perfil clínico
            </h2>
          )}
        </div>
        {writable && (
          <button
            type="button"
            className={embedded ? "btn small-button" : "btn btn--primary small-button"}
            onClick={openEditModal}
          >
            {hasProfileRecord ? (
              <PencilSimple size={14} aria-hidden="true" />
            ) : (
              <Plus size={14} aria-hidden="true" />
            )}
            {embedded
              ? hasProfileRecord
                ? "Editar datos"
                : "Registrar datos"
              : hasProfileRecord
                ? "Editar perfil clínico"
                : "Registrar perfil clínico"}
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
          <dl className="clinical-entry-fields clinical-profile-fields">
            <div>
              <dt>Sexo</dt>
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
            {profile.birthWeightG != null && (
              <div>
                <dt>Peso al nacer</dt>
                <dd>{profile.birthWeightG} g</dd>
              </div>
            )}
            {profile.gestationalAgeWeeks != null && (
              <div>
                <dt>Edad gestacional</dt>
                <dd>
                  {profile.gestationalAgeWeeks}
                  {profile.gestationalAgeDays != null
                    ? `+${profile.gestationalAgeDays}`
                    : ""}{" "}
                  semanas
                </dd>
              </div>
            )}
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
                  <CircleNotch size={14} className="spin" aria-hidden="true" /> Consultando historial…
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
        <p className={embedded ? "clinical-hub-empty" : "clinical-empty muted"}>
          {embedded
            ? "Sin datos base registrados."
            : "No hay datos clínicos descargados o guardados en esta sección."}
        </p>
      )}

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={hasProfileRecord ? "Editar perfil clínico" : "Registrar perfil clínico"}
        maxWidth={540}
      >
        <form className="fields" noValidate onSubmit={(e) => void handleSubmit(e)}>
          <label className="field">
            <span>Sexo</span>
            <Select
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
            </Select>
          </label>

          <fieldset className="perinatal-fieldset" aria-describedby="perinatal-hint">
            <legend>Datos perinatales (opcional)</legend>
            <p id="perinatal-hint" className="small muted perinatal-hint">
              Opcional. Rango: 22–44 semanas, 0–6 días y 200–7000 g. En prematuros (&lt; 37 semanas) permite calcular la edad corregida.
            </p>
            <div className="perinatal-grid">
              <div className="field">
                <label htmlFor="perinatal-ga-weeks">Semanas de gestación</label>
                <input
                  ref={weeksRef}
                  id="perinatal-ga-weeks"
                  type="number"
                  inputMode="numeric"
                  name="gestationalAgeWeeks"
                  min={22}
                  max={44}
                  step={1}
                  value={gaWeeks}
                  aria-invalid={Boolean(fieldErrors.weeks)}
                  aria-describedby={
                    fieldErrors.weeks ? "perinatal-hint perinatal-ga-weeks-error" : "perinatal-hint"
                  }
                  onChange={(e) => {
                    setGaWeeks(e.target.value);
                    if (fieldErrors.weeks || fieldErrors.days) {
                      setFieldErrors((prev) => ({ ...prev, weeks: undefined, days: undefined }));
                    }
                  }}
                  placeholder="Ej. 38"
                />
                {fieldErrors.weeks && (
                  <p id="perinatal-ga-weeks-error" className="field-error small" role="alert">
                    {fieldErrors.weeks}
                  </p>
                )}
              </div>
              <div className="field">
                <label htmlFor="perinatal-ga-days">Días</label>
                <input
                  ref={daysRef}
                  id="perinatal-ga-days"
                  type="number"
                  inputMode="numeric"
                  name="gestationalAgeDays"
                  min={0}
                  max={6}
                  step={1}
                  value={gaDays}
                  aria-invalid={Boolean(fieldErrors.days)}
                  aria-describedby={
                    fieldErrors.days ? "perinatal-hint perinatal-ga-days-error" : "perinatal-hint"
                  }
                  onChange={(e) => {
                    setGaDays(e.target.value);
                    if (fieldErrors.days) {
                      setFieldErrors((prev) => ({ ...prev, days: undefined }));
                    }
                  }}
                  placeholder="0–6"
                />
                {fieldErrors.days && (
                  <p id="perinatal-ga-days-error" className="field-error small" role="alert">
                    {fieldErrors.days}
                  </p>
                )}
              </div>
            </div>

            <div className="field">
              <label htmlFor="perinatal-birth-weight">Peso al nacer (g)</label>
              <input
                ref={weightRef}
                id="perinatal-birth-weight"
                type="number"
                inputMode="numeric"
                name="birthWeightG"
                min={200}
                max={7000}
                step={1}
                value={birthWeightG}
                aria-invalid={Boolean(fieldErrors.weight)}
                aria-describedby={
                  fieldErrors.weight ? "perinatal-hint perinatal-birth-weight-error" : "perinatal-hint"
                }
                onChange={(e) => {
                  setBirthWeightG(e.target.value);
                  if (fieldErrors.weight) {
                    setFieldErrors((prev) => ({ ...prev, weight: undefined }));
                  }
                }}
                placeholder="Ej. 3250"
              />
              {fieldErrors.weight && (
                <p id="perinatal-birth-weight-error" className="field-error small" role="alert">
                  {fieldErrors.weight}
                </p>
              )}
            </div>
          </fieldset>

          <label className="field">
            <span>Fuente</span>
            <Select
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
            </Select>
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
