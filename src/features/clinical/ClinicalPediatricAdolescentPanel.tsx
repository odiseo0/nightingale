import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Lock, PencilSimple, Plus, Trash, Warning } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  invalidatePediatricAdolescentAssessment,
  listPediatricAdolescentAssessments,
  recordPediatricAdolescentAssessment,
  updatePediatricAdolescentAssessment,
  visibleClinical,
  type EncounterState,
  type EntityView,
  type PediatricAdolescentAssessmentState,
  type SexAtBirth,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, formatClinicalKnownDate } from "./record-helpers";
import { validatePediatricAdolescentDraft } from "./pediatric-helpers";

interface Props {
  patientId: string;
  zone: string;
  sexAtBirth?: SexAtBirth | null;
  encounters: EntityView<EncounterState>[];
  role: string;
  canReadEncounters: boolean;
  canWriteEncounters: boolean;
  adolescentModuleActive: boolean;
  onChanged?: () => Promise<void> | void;
}

const TANNER_OPTIONS = [
  { value: "", label: "Sin evaluar" },
  { value: "1", label: "Estadio I" },
  { value: "2", label: "Estadio II" },
  { value: "3", label: "Estadio III" },
  { value: "4", label: "Estadio IV" },
  { value: "5", label: "Estadio V" },
];

const ROMAN_TANNER: Record<number, string> = {
  1: "I",
  2: "II",
  3: "III",
  4: "IV",
  5: "V",
};

const HEADSSS_FIELDS: Array<{
  key:
    | "headsssHome"
    | "headsssEducation"
    | "headsssActivities"
    | "headsssDrugs"
    | "headsssSexuality"
    | "headsssSuicideMood"
    | "headsssSafety";
  label: string;
  placeholder: string;
}> = [
  { key: "headsssHome", label: "H — Hogar", placeholder: "Convivencia, red de apoyo familiar, dinámica en casa" },
  { key: "headsssEducation", label: "E — Educación / Empleo", placeholder: "Escolaridad, rendimiento, asistencia, proyecto" },
  { key: "headsssActivities", label: "A — Actividades / Pares", placeholder: "Deporte, ocio, amigos, uso de pantallas/redes" },
  { key: "headsssDrugs", label: "D — Drogas / Sustancias", placeholder: "Tabaco, vapeo, alcohol u otras sustancias" },
  { key: "headsssSexuality", label: "S — Sexualidad", placeholder: "Salud sexual y reproductiva, protección, dudas" },
  { key: "headsssSuicideMood", label: "S — Ánimo / Riesgo suicida", placeholder: "Estado de ánimo, sueño, ideación o autolesión" },
  { key: "headsssSafety", label: "S — Seguridad", placeholder: "Violencia, bullying, casco/cinturón, entorno seguro" },
];

const EMPTY_HEADSSS = {
  headsssHome: "",
  headsssEducation: "",
  headsssActivities: "",
  headsssDrugs: "",
  headsssSexuality: "",
  headsssSuicideMood: "",
  headsssSafety: "",
};

/** T10 · Medicina del Adolescente (Tanner I–V, hitos gineco-obstétricos, HEADSSS y confidencialidad LOPNNA). */
export default function ClinicalPediatricAdolescentPanel({
  patientId,
  zone,
  sexAtBirth = null,
  encounters,
  role,
  canReadEncounters,
  canWriteEncounters,
  adolescentModuleActive,
  onChanged,
}: Props) {
  const formId = useId();
  const isOwner = role === "owner";
  const [rows, setRows] = useState<EntityView<PediatricAdolescentAssessmentState>[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadGenRef = useRef(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] =
    useState<EntityView<PediatricAdolescentAssessmentState> | null>(null);
  const [viewingRow, setViewingRow] =
    useState<EntityView<PediatricAdolescentAssessmentState> | null>(null);
  const [invalidateRow, setInvalidateRow] =
    useState<EntityView<PediatricAdolescentAssessmentState> | null>(null);
  const [invalidateReason, setInvalidateReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);
  const cancelInvalidateRef = useRef<HTMLButtonElement | null>(null);

  const [encounterId, setEncounterId] = useState("");
  const [isConfidential, setIsConfidential] = useState(isOwner);
  const [tannerBreastGenital, setTannerBreastGenital] = useState("");
  const [tannerPubicHair, setTannerPubicHair] = useState("");
  const [tannerTesticularVolumeMl, setTannerTesticularVolumeMl] = useState("");
  const [thelarcheAgeYears, setThelarcheAgeYears] = useState("");
  const [pubarcheAgeYears, setPubarcheAgeYears] = useState("");
  const [menarcheAgeYears, setMenarcheAgeYears] = useState("");
  const [lastMenstrualPeriodDate, setLastMenstrualPeriodDate] = useState("");
  const [menstrualCycleNotes, setMenstrualCycleNotes] = useState("");
  const [headsss, setHeadsss] = useState({ ...EMPTY_HEADSSS });
  const [summaryNotes, setSummaryNotes] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");

  const activeEncounters = useMemo(
    () =>
      encounters.filter((row) => {
        const s = visibleClinical(row);
        return Boolean(
          s &&
            s.recordStatus !== "entered-in-error" &&
            (!s.isAdolescentConfidential || isConfidential),
        );
      }),
    [encounters, isConfidential],
  );

  const loadRows = useCallback(async () => {
    if (!canReadEncounters) {
      setRows([]);
      return;
    }
    const gen = ++loadGenRef.current;
    setLoading(true);
    setError(null);
    try {
      const list = await listPediatricAdolescentAssessments(patientId, false);
      if (gen !== loadGenRef.current) return;
      setRows(list);
    } catch (err: unknown) {
      if (gen !== loadGenRef.current) return;
      setError(clinicalErrorMessage(err));
    } finally {
      if (gen === loadGenRef.current) setLoading(false);
    }
  }, [patientId, canReadEncounters]);

  useEffect(() => {
    setRows([]);
    setModalOpen(false);
    setEditingRow(null);
    setViewingRow(null);
    setInvalidateRow(null);
    setInvalidateReason("");
    setFormError(null);
    void loadRows();
    return () => {
      loadGenRef.current += 1;
    };
  }, [patientId, loadRows]);

  if (!canReadEncounters) return null;
  if (!adolescentModuleActive && !loading && rows.length === 0 && !error) return null;

  const canCreate = adolescentModuleActive && canWriteEncounters;

  function openCreate() {
    setEditingRow(null);
    setEncounterId("");
    setIsConfidential(isOwner);
    setTannerBreastGenital("");
    setTannerPubicHair("");
    setTannerTesticularVolumeMl("");
    setThelarcheAgeYears("");
    setPubarcheAgeYears("");
    setMenarcheAgeYears("");
    setLastMenstrualPeriodDate("");
    setMenstrualCycleNotes("");
    setHeadsss({ ...EMPTY_HEADSSS });
    setSummaryNotes("");
    setCorrectionReason("");
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(row: EntityView<PediatricAdolescentAssessmentState>) {
    const s = visibleClinical(row);
    if (!s) return;
    setEditingRow(row);
    setEncounterId(s.encounterId ?? "");
    setIsConfidential(s.isConfidential);
    setTannerBreastGenital(s.tannerBreastGenital ? String(s.tannerBreastGenital) : "");
    setTannerPubicHair(s.tannerPubicHair ? String(s.tannerPubicHair) : "");
    setTannerTesticularVolumeMl(
      s.tannerTesticularVolumeMl ? String(s.tannerTesticularVolumeMl) : "",
    );
    setThelarcheAgeYears(s.thelarcheAgeYears !== null ? String(s.thelarcheAgeYears) : "");
    setPubarcheAgeYears(s.pubarcheAgeYears !== null ? String(s.pubarcheAgeYears) : "");
    setMenarcheAgeYears(s.menarcheAgeYears !== null ? String(s.menarcheAgeYears) : "");
    setLastMenstrualPeriodDate(s.lastMenstrualPeriodDate ?? "");
    setMenstrualCycleNotes(s.menstrualCycleNotes ?? "");
    setHeadsss({
      headsssHome: s.headsssHome ?? "",
      headsssEducation: s.headsssEducation ?? "",
      headsssActivities: s.headsssActivities ?? "",
      headsssDrugs: s.headsssDrugs ?? "",
      headsssSexuality: s.headsssSexuality ?? "",
      headsssSuicideMood: s.headsssSuicideMood ?? "",
      headsssSafety: s.headsssSafety ?? "",
    });
    setSummaryNotes(s.summaryNotes ?? "");
    setCorrectionReason("");
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (saving || busyRef.current) return;
    const hideFemaleFields = sexAtBirth === "male";
    const hideMaleFields = sexAtBirth === "female";
    const check = validatePediatricAdolescentDraft({
      tannerBreastGenital,
      tannerPubicHair,
      tannerTesticularVolumeMl: hideMaleFields ? "" : tannerTesticularVolumeMl,
      thelarcheAgeYears: hideFemaleFields ? "" : thelarcheAgeYears,
      pubarcheAgeYears,
      menarcheAgeYears: hideFemaleFields ? "" : menarcheAgeYears,
      lastMenstrualPeriodDate: hideFemaleFields ? "" : lastMenstrualPeriodDate,
    });
    if (!check.ok) {
      setFormError(check.error);
      return;
    }
    const cleanOpt = (v: string) => v.trim() || null;

    busyRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      const payloadBase = {
        isConfidential: isOwner ? isConfidential : false,
        tannerBreastGenital: check.value.tannerBreastGenital,
        tannerPubicHair: check.value.tannerPubicHair,
        tannerTesticularVolumeMl: hideMaleFields ? null : check.value.tannerTesticularVolumeMl,
        thelarcheAgeYears: hideFemaleFields ? null : check.value.thelarcheAgeYears,
        pubarcheAgeYears: check.value.pubarcheAgeYears,
        menarcheAgeYears: hideFemaleFields ? null : check.value.menarcheAgeYears,
        lastMenstrualPeriodDate: hideFemaleFields ? null : check.value.lastMenstrualPeriodDate,
        menstrualCycleNotes: hideFemaleFields ? null : cleanOpt(menstrualCycleNotes),
        headsssHome: cleanOpt(headsss.headsssHome),
        headsssEducation: cleanOpt(headsss.headsssEducation),
        headsssActivities: cleanOpt(headsss.headsssActivities),
        headsssDrugs: cleanOpt(headsss.headsssDrugs),
        headsssSexuality: cleanOpt(headsss.headsssSexuality),
        headsssSuicideMood: cleanOpt(headsss.headsssSuicideMood),
        headsssSafety: cleanOpt(headsss.headsssSafety),
        summaryNotes: cleanOpt(summaryNotes),
      };

      if (editingRow) {
        const current = visibleClinical(editingRow);
        const base = baseOfClinical(editingRow);
        if (!current || !base) throw new Error("Base de edición no disponible.");
        await updatePediatricAdolescentAssessment(current.assessmentId, base, {
          ...payloadBase,
          correctionReason: cleanOpt(correctionReason),
        });
      } else {
        const nowIso = new Date().toISOString();
        await recordPediatricAdolescentAssessment({
          patientId,
          encounterId: encounterId || null,
          assessedAt: nowIso,
          capturedAtLocal: nowIso,
          ...payloadBase,
        });
      }
      setModalOpen(false);
      await loadRows();
      await onChanged?.();
    } catch (err: unknown) {
      setFormError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  async function handleInvalidate(event: FormEvent) {
    event.preventDefault();
    if (!invalidateRow || saving || busyRef.current) return;
    const current = visibleClinical(invalidateRow);
    const base = baseOfClinical(invalidateRow);
    if (!current || !base) return;
    if (!invalidateReason.trim()) {
      setFormError("Indique el motivo de anulación.");
      return;
    }
    busyRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      await invalidatePediatricAdolescentAssessment(
        current.assessmentId,
        base,
        invalidateReason.trim(),
      );
      setInvalidateRow(null);
      setInvalidateReason("");
      await loadRows();
      await onChanged?.();
    } catch (err: unknown) {
      setFormError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <section
      className="pediatric-adolescent"
      aria-labelledby="pediatric-adolescent-title"
      aria-busy={loading}
    >
      <div className="pediatric-growth-header">
        <div>
          <h3 id="pediatric-adolescent-title" tabIndex={-1}>
            <Lock size={16} aria-hidden="true" /> Medicina del Adolescente (Tanner / HEADSSS)
          </h3>
          <p className="muted">
            Valoración puberal, hitos gineco-obstétricos y entrevista psicosocial HEADSSS con resguardo LOPNNA.
          </p>
        </div>
        {canCreate && (
          <button type="button" className="btn small-button" onClick={openCreate}>
            <Plus size={14} aria-hidden="true" />
            Registrar evaluación adolescente
          </button>
        )}
      </div>

      {!adolescentModuleActive && rows.length > 0 && (
        <p className="notice" role="status">
          El módulo de Medicina del Adolescente está desactivado en esta cuenta. Los registros históricos se conservan en solo lectura.
        </p>
      )}

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {rows.length === 0 ? (
        <p className="muted">
          Aún no hay evaluaciones de Medicina del Adolescente registradas.
        </p>
      ) : (
        <div className="od-stack">
          {rows.map((row) => {
            const item = visibleClinical(row);
            if (!item) return null;
            const headsssFilled = HEADSSS_FIELDS.filter((f) => Boolean(item[f.key]?.trim())).map(
              (f) => f.label.split(" — ")[1],
            );
            const tannerParts = [
              item.tannerBreastGenital
                ? `M/G ${ROMAN_TANNER[item.tannerBreastGenital] ?? item.tannerBreastGenital}`
                : null,
              item.tannerPubicHair
                ? `VP ${ROMAN_TANNER[item.tannerPubicHair] ?? item.tannerPubicHair}`
                : null,
              item.tannerTesticularVolumeMl ? `Vol. test.: ${item.tannerTesticularVolumeMl} ml` : null,
            ].filter(Boolean);
            const gynParts = [
              item.thelarcheAgeYears !== null ? `Telarquia ${item.thelarcheAgeYears} a` : null,
              item.pubarcheAgeYears !== null ? `Pubarquia ${item.pubarcheAgeYears} a` : null,
              item.menarcheAgeYears !== null ? `Menarquia ${item.menarcheAgeYears} a` : null,
              item.lastMenstrualPeriodDate ? `FUM ${item.lastMenstrualPeriodDate}` : null,
            ].filter(Boolean);

            return (
              <article key={item.assessmentId} className="pediatric-summary">
                <div className="pediatric-growth-header">
                  <div>
                    <strong className="tabular-nums">
                      {formatClinicalKnownDate(item.assessedAt, zone)}
                    </strong>
                    {item.isConfidential && (
                      <>
                        {" "}
                        <span className="badge" data-tone="amber">
                          <Lock size={14} aria-hidden="true" />
                          Confidencial (LOPNNA)
                        </span>
                      </>
                    )}
                  </div>
                  {(!item.isConfidential || isOwner) && (
                    <div className="group">
                      <button
                        type="button"
                        className="btn btn--subtle small-button"
                        onClick={() => setViewingRow(row)}
                      >
                        Ver detalle
                      </button>
                      {canCreate && (
                        <>
                          <button
                            type="button"
                            className="btn btn--subtle small-button"
                            onClick={() => openEdit(row)}
                          >
                            <PencilSimple size={14} aria-hidden="true" />
                            Editar
                          </button>
                          <button
                            type="button"
                            className="btn btn--subtle small-button"
                            onClick={() => {
                              setFormError(null);
                              setInvalidateReason("");
                              setInvalidateRow(row);
                            }}
                          >
                            <Trash size={14} aria-hidden="true" />
                            Anular
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
                {tannerParts.length > 0 && (
                  <p className="small tabular-nums">
                    <strong>Tanner:</strong> {tannerParts.join(" · ")}
                  </p>
                )}
                {gynParts.length > 0 && (
                  <p className="small tabular-nums">
                    <strong>Hitos puberales / gineco:</strong> {gynParts.join(" · ")}
                  </p>
                )}
                {headsssFilled.length > 0 && (
                  <p className="small">
                    <strong>HEADSSS registrado:</strong> {headsssFilled.join(", ")}
                  </p>
                )}
                {item.summaryNotes && <p className="small">{item.summaryNotes}</p>}
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={
          editingRow
            ? "Editar evaluación de adolescente"
            : "Nueva evaluación de Medicina del Adolescente"
        }
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        maxWidth={720}
      >
        <form className="clinical-editor-form" onSubmit={(e) => void handleSave(e)} noValidate>
          {formError && (
            <p className="notice small" role="alert">
              <Warning size={14} aria-hidden="true" /> {formError}
            </p>
          )}

          <div className="notice small" role="status">
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={isOwner ? isConfidential : false}
                disabled={!isOwner}
                onChange={(e) => {
                  const next = e.target.checked;
                  setIsConfidential(next);
                  if (
                    !next &&
                    encounterId &&
                    encounters.some((r) => {
                      const s = visibleClinical(r);
                      return s?.encounterId === encounterId && s.isAdolescentConfidential;
                    })
                  ) {
                    setEncounterId("");
                  }
                }}
              />
              <span>
                <Lock size={14} aria-hidden="true" /> Registro confidencial (LOPNNA) — visible solo para el titular
              </span>
            </label>
            {!isOwner && (
              <p className="small muted">
                Los registros confidenciales LOPNNA solo pueden ser creados y consultados por el profesional titular.
              </p>
            )}
          </div>

          {!editingRow && activeEncounters.length > 0 && (
            <div className="field">
              <label htmlFor={`${formId}-encounter`}>Atención vinculada (opcional)</label>
              <Select
                id={`${formId}-encounter`}
                value={encounterId}
                onChange={(e) => setEncounterId(e.target.value)}
              >
                <option value="">Sin atención asociada</option>
                {activeEncounters.map((row) => {
                  const s = visibleClinical(row);
                  if (!s) return null;
                  return (
                    <option key={s.encounterId} value={s.encounterId}>
                      {formatClinicalKnownDate(s.occurredAt, zone)} · {s.reason || "Atención"}
                    </option>
                  );
                })}
              </Select>
            </div>
          )}

          <fieldset className="specialty-modules-group">
            <legend>Estadios de Tanner (I–V)</legend>
            <div className="clinical-editor-grid">
              <div className="field">
                <label htmlFor={`${formId}-tbg`}>
                  {sexAtBirth === "female"
                    ? "Estadio mamario (Tanner M)"
                    : sexAtBirth === "male"
                      ? "Estadio genital (Tanner G)"
                      : "Mamario / Genital"}
                </label>
                <Select
                  id={`${formId}-tbg`}
                  value={tannerBreastGenital}
                  onChange={(e) => setTannerBreastGenital(e.target.value)}
                >
                  {TANNER_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="field">
                <label htmlFor={`${formId}-tph`}>Vello púbico</label>
                <Select
                  id={`${formId}-tph`}
                  value={tannerPubicHair}
                  onChange={(e) => setTannerPubicHair(e.target.value)}
                >
                  {TANNER_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </div>
              {sexAtBirth !== "female" && (
                <div className="field">
                  <label htmlFor={`${formId}-ttv`}>Vol. testicular (ml, 1–30)</label>
                  <input
                    id={`${formId}-ttv`}
                    type="number"
                    min={1}
                    max={30}
                    className="tabular-nums"
                    value={tannerTesticularVolumeMl}
                    onChange={(e) => setTannerTesticularVolumeMl(e.target.value)}
                  />
                </div>
              )}
            </div>
          </fieldset>

          <fieldset className="specialty-modules-group">
            <legend>
              {sexAtBirth === "male"
                ? "Hitos puberales"
                : "Hitos puberales y gineco-obstétricos"}
            </legend>
            <div className="clinical-editor-grid">
              {sexAtBirth !== "male" && (
                <div className="field">
                  <label htmlFor={`${formId}-thel`}>Telarquia (años)</label>
                  <input
                    id={`${formId}-thel`}
                    type="text"
                    inputMode="decimal"
                    className="tabular-nums"
                    value={thelarcheAgeYears}
                    onChange={(e) => setThelarcheAgeYears(e.target.value)}
                  />
                </div>
              )}
              <div className="field">
                <label htmlFor={`${formId}-pub`}>Pubarquia (años)</label>
                <input
                  id={`${formId}-pub`}
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={pubarcheAgeYears}
                  onChange={(e) => setPubarcheAgeYears(e.target.value)}
                />
              </div>
              {sexAtBirth !== "male" && (
                <>
                  <div className="field">
                    <label htmlFor={`${formId}-men`}>Menarquia (años)</label>
                    <input
                      id={`${formId}-men`}
                      type="text"
                      inputMode="decimal"
                      className="tabular-nums"
                      value={menarcheAgeYears}
                      onChange={(e) => setMenarcheAgeYears(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${formId}-lmp`}>Última menstruación (FUM)</label>
                    <DatePicker
                      id={`${formId}-lmp`}
                      value={lastMenstrualPeriodDate}
                      onChange={setLastMenstrualPeriodDate}
                      timeZone={zone}
                      placeholder="Seleccionar fecha (opcional)"
                      className="tabular-nums"
                    />
                  </div>
                </>
              )}
            </div>
            {sexAtBirth !== "male" && (
              <div className="field">
                <label htmlFor={`${formId}-cycles`}>Características del ciclo (opcional)</label>
                <input
                  id={`${formId}-cycles`}
                  type="text"
                  maxLength={2000}
                  value={menstrualCycleNotes}
                  onChange={(e) => setMenstrualCycleNotes(e.target.value)}
                />
              </div>
            )}
          </fieldset>

          <fieldset className="specialty-modules-group">
            <legend>Entrevista psicosocial HEADSSS</legend>
            {HEADSSS_FIELDS.map((field) => (
              <div key={field.key} className="field">
                <label htmlFor={`${formId}-${field.key}`}>{field.label}</label>
                <textarea
                  id={`${formId}-${field.key}`}
                  rows={2}
                  maxLength={2000}
                  value={headsss[field.key]}
                  placeholder={field.placeholder}
                  onChange={(e) =>
                    setHeadsss((prev) => ({ ...prev, [field.key]: e.target.value }))
                  }
                />
              </div>
            ))}
          </fieldset>

          <div className="field">
            <label htmlFor={`${formId}-summary`}>Resumen clínico / plan (opcional)</label>
            <textarea
              id={`${formId}-summary`}
              rows={2}
              maxLength={2000}
              value={summaryNotes}
              onChange={(e) => setSummaryNotes(e.target.value)}
            />
          </div>

          {editingRow && (
            <div className="field">
              <label htmlFor={`${formId}-corr`}>Motivo de corrección (opcional)</label>
              <input
                id={`${formId}-corr`}
                type="text"
                maxLength={500}
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
              />
            </div>
          )}

          <div className="dialog-actions">
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando…" : editingRow ? "Guardar cambios" : "Guardar evaluación"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={invalidateRow !== null}
        title="Anular evaluación adolescente"
        alert
        initialFocusRef={cancelInvalidateRef}
        onClose={() => {
          if (!saving) {
            setFormError(null);
            setInvalidateRow(null);
          }
        }}
        maxWidth={480}
      >
        <form className="clinical-editor-form" onSubmit={(e) => void handleInvalidate(e)} noValidate>
          {formError && (
            <p className="notice small" role="alert">
              <Warning size={14} aria-hidden="true" /> {formError}
            </p>
          )}
          <div className="field">
            <label htmlFor={`${formId}-inv-reason`}>Motivo de anulación</label>
            <textarea
              id={`${formId}-inv-reason`}
              rows={2}
              maxLength={500}
              required
              value={invalidateReason}
              onChange={(e) => setInvalidateReason(e.target.value)}
            />
          </div>
          <div className="dialog-actions">
            <button
              ref={cancelInvalidateRef}
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => {
                setFormError(null);
                setInvalidateRow(null);
              }}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--danger" disabled={saving}>
              {saving ? "Anulando…" : "Anular por error"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={viewingRow !== null}
        title="Detalle de evaluación adolescente"
        onClose={() => setViewingRow(null)}
        maxWidth={680}
      >
        {viewingRow && (() => {
          const s = visibleClinical(viewingRow);
          if (!s) return null;
          return (
            <div className="fields">
              <p className="small muted tabular-nums">
                Fecha: {formatClinicalKnownDate(s.assessedAt, zone)}
                {s.isConfidential ? " · Confidencial LOPNNA" : ""}
              </p>
              <dl className="clinical-entry-fields tabular-nums">
                {s.tannerBreastGenital != null && <div><dt>Tanner M/G</dt><dd>{ROMAN_TANNER[s.tannerBreastGenital] ?? s.tannerBreastGenital}</dd></div>}
                {s.tannerPubicHair != null && <div><dt>Vello púbico</dt><dd>{ROMAN_TANNER[s.tannerPubicHair] ?? s.tannerPubicHair}</dd></div>}
                {s.tannerTesticularVolumeMl != null && <div><dt>Vol. testicular</dt><dd>{s.tannerTesticularVolumeMl} ml</dd></div>}
                {s.thelarcheAgeYears != null && <div><dt>Telarquia</dt><dd>{s.thelarcheAgeYears} a</dd></div>}
                {s.pubarcheAgeYears != null && <div><dt>Pubarquia</dt><dd>{s.pubarcheAgeYears} a</dd></div>}
                {s.menarcheAgeYears != null && <div><dt>Menarquia</dt><dd>{s.menarcheAgeYears} a</dd></div>}
                {s.lastMenstrualPeriodDate && <div><dt>FUM</dt><dd>{s.lastMenstrualPeriodDate}</dd></div>}
                {s.menstrualCycleNotes && <div><dt>Ciclo menstrual</dt><dd>{s.menstrualCycleNotes}</dd></div>}
              </dl>
              <dl className="clinical-entry-fields">
                {HEADSSS_FIELDS.map((f) => {
                  const val = s[f.key];
                  return val ? <div key={f.key}><dt>{f.label}</dt><dd>{val}</dd></div> : null;
                })}
              </dl>
              {s.summaryNotes && <p className="small"><strong>Resumen:</strong> {s.summaryNotes}</p>}
              <div className="dialog-actions">
                <button type="button" className="btn" onClick={() => setViewingRow(null)}>Cerrar</button>
              </div>
            </div>
          );
        })()}
      </Modal>
    </section>
  );
}
