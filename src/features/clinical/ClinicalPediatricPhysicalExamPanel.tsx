import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { CheckCircle, CircleNotch, PencilSimple, Plus, Stethoscope, Warning } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  invalidatePediatricPhysicalExam,
  listPediatricPhysicalExams,
  recordPediatricPhysicalExam,
  updatePediatricPhysicalExam,
  visibleClinical,
  type AnteriorFontanelleStatus,
  type EncounterState,
  type EntityView,
  type MeningealSignsStatus,
  type OrtolaniBarlowStatus,
  type PediatricPhysicalExamState,
  type PhysicalExamAgeStage,
  type PrimitiveReflexStatus,
  type SystemExamStatus,
} from "../../shared/api/clinical";
import { civilOfInstant, civilToday } from "../appointments/presentation";
import { clinicalErrorMessage } from "./presentation";
import { ageDaysOn } from "./pediatric-helpers";
import { baseOfClinical, formatClinicalKnownDate } from "./record-helpers";
import { fromLocalDateTimeInput, toLocalDateTimeInput } from "./visit-helpers";

interface Props {
  patientId: string;
  birthDate: string | null;
  zone: string;
  encounters: EntityView<EncounterState>[];
  canWriteEncounters: boolean;
  moduleInactive?: boolean;
  onChanged: () => Promise<void>;
}

const AGE_STAGE_LABELS: Record<PhysicalExamAgeStage, string> = {
  newborn_0_2m: "Recién nacido (0–2 m)",
  infant_2_24m: "Lactante (2–24 m)",
  preschool_2_5y: "Preescolar (2–5 a)",
  school_6_11y: "Escolar (6–11 a)",
  adolescent_12_18y: "Adolescente (12–18 a)",
};

const SYSTEM_STATUS_LABELS: Record<SystemExamStatus, string> = {
  not_examined: "No examinado",
  normal: "Normal",
  abnormal: "Anormal",
};

const SYSTEM_PILL_LABELS: Record<SystemExamStatus, string> = {
  not_examined: "No exam.",
  normal: "Normal",
  abnormal: "Anormal",
};

const FONTANELLE_LABELS: Record<AnteriorFontanelleStatus, string> = {
  not_examined: "No examinado",
  normotensive: "Normotensa",
  bulging: "Abombada",
  sunken: "Deprimida",
  closed: "Cerrada",
};

const ORTOLANI_LABELS: Record<OrtolaniBarlowStatus, string> = {
  not_examined: "No examinado",
  negative: "Negativo",
  positive_right: "Positivo derecho",
  positive_left: "Positivo izquierdo",
  positive_bilateral: "Positivo bilateral",
  not_applicable: "No aplica",
};

const MENINGEAL_LABELS: Record<MeningealSignsStatus, string> = {
  not_examined: "No examinado",
  absent: "Ausentes",
  present: "Presentes",
};

const REFLEX_LABELS: Record<PrimitiveReflexStatus, string> = {
  not_examined: "No examinado",
  present_symmetric: "Presente y simétrico",
  asymmetric: "Asimétrico",
  absent: "Ausente",
  not_applicable: "No aplica",
};

type SystemKey =
  | "generalAppearance"
  | "skin"
  | "headEnt"
  | "cardiopulmonary"
  | "abdomen"
  | "genitourinary"
  | "musculoskeletal"
  | "neurological";

const SYSTEM_FIELDS: Array<{ key: SystemKey; label: string }> = [
  { key: "generalAppearance", label: "Aspecto general" },
  { key: "skin", label: "Piel y faneras" },
  { key: "headEnt", label: "Cabeza, ojos, oídos, nariz y garganta" },
  { key: "cardiopulmonary", label: "Cardiopulmonar" },
  { key: "abdomen", label: "Abdomen" },
  { key: "genitourinary", label: "Genitourinario" },
  { key: "musculoskeletal", label: "Musculoesquelético" },
  { key: "neurological", label: "Neurológico" },
];

export function suggestPhysicalExamAgeStage(
  birthDate: string | null,
  asOfIso: string,
): PhysicalExamAgeStage {
  const days = ageDaysOn(birthDate, asOfIso.slice(0, 10));
  if (days === null || days < 0) return "infant_2_24m";
  if (days <= 27) return "newborn_0_2m";
  if (days <= 729) return "infant_2_24m";
  if (days <= 2189) return "preschool_2_5y";
  if (days <= 4382) return "school_6_11y";
  if (days <= 6574) return "adolescent_12_18y";
  return "adolescent_12_18y";
}

export function createEmptyPhysicalExamDraft(ageStage: PhysicalExamAgeStage) {
  return {
    ageStage,
    systems: {
      generalAppearance: { status: "not_examined" as SystemExamStatus, note: "" },
      skin: { status: "not_examined" as SystemExamStatus, note: "" },
      headEnt: { status: "not_examined" as SystemExamStatus, note: "" },
      cardiopulmonary: { status: "not_examined" as SystemExamStatus, note: "" },
      abdomen: { status: "not_examined" as SystemExamStatus, note: "" },
      genitourinary: { status: "not_examined" as SystemExamStatus, note: "" },
      musculoskeletal: { status: "not_examined" as SystemExamStatus, note: "" },
      neurological: { status: "not_examined" as SystemExamStatus, note: "" },
    },
    anteriorFontanelleStatus: "not_examined" as AnteriorFontanelleStatus,
    ortolaniBarlowStatus: "not_examined" as OrtolaniBarlowStatus,
    meningealSignsStatus: "not_examined" as MeningealSignsStatus,
    reflexRootingStatus: "not_examined" as PrimitiveReflexStatus,
    reflexSuckingStatus: "not_examined" as PrimitiveReflexStatus,
    reflexMoroStatus: "not_examined" as PrimitiveReflexStatus,
    reflexPalmarGraspStatus: "not_examined" as PrimitiveReflexStatus,
    summaryNotes: "",
  };
}

/** T07 · Examen físico pediátrico estructurado por etapa etaria con default explícito «No examinado» (R17). */
export default function ClinicalPediatricPhysicalExamPanel({
  patientId,
  birthDate,
  zone,
  encounters,
  canWriteEncounters,
  moduleInactive = false,
  onChanged,
}: Props) {
  const formId = useId();
  const [rows, setRows] = useState<EntityView<PediatricPhysicalExamState>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<EntityView<PediatricPhysicalExamState> | null>(null);
  const [viewingRow, setViewingRow] = useState<EntityView<PediatricPhysicalExamState> | null>(null);
  const [invalidateRow, setInvalidateRow] = useState<EntityView<PediatricPhysicalExamState> | null>(null);
  const [invalidateReason, setInvalidateReason] = useState("");

  const [examinedAt, setExaminedAt] = useState("");
  const [encounterId, setEncounterId] = useState("");
  const [draft, setDraft] = useState(() => createEmptyPhysicalExamDraft("infant_2_24m"));
  const [correctionReason, setCorrectionReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);
  const loadGenRef = useRef(0);
  const cancelInvalidateRef = useRef<HTMLButtonElement | null>(null);

  const loadExams = useCallback(async () => {
    const gen = ++loadGenRef.current;
    setLoading(true);
    setError(null);
    try {
      const list = await listPediatricPhysicalExams(patientId, false);
      if (gen !== loadGenRef.current) return;
      setRows(list);
    } catch (err: unknown) {
      if (gen !== loadGenRef.current) return;
      setError(clinicalErrorMessage(err));
    } finally {
      if (gen === loadGenRef.current) setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    setRows([]);
    setModalOpen(false);
    setEditingRow(null);
    setViewingRow(null);
    setInvalidateRow(null);
    setInvalidateReason("");
    setFormError(null);
    void loadExams();
    return () => {
      loadGenRef.current += 1;
    };
  }, [patientId, loadExams]);

  const activeExamEncounterIds = useMemo(() => {
    const ids = new Set<string>();
    for (const r of rows) {
      const st = visibleClinical(r);
      if (st && st.recordStatus === "valid" && st.encounterId) ids.add(st.encounterId);
    }
    return ids;
  }, [rows]);

  const validEncounters = useMemo(
    () =>
      encounters
        .map((r) => visibleClinical(r))
        .filter(
          (e): e is EncounterState =>
            e !== null &&
            e.recordStatus !== "entered-in-error" &&
            !e.isAdolescentConfidential,
        )
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    [encounters],
  );

  function openCreate() {
    const nowIso = new Date().toISOString();
    const todayIso = civilToday(zone);
    // D52: validEncounters already excludes isAdolescentConfidential encounters.
    const todayCandidate = validEncounters.find(
      (e) =>
        !activeExamEncounterIds.has(e.encounterId) &&
        civilOfInstant(zone, e.occurredAt) === todayIso,
    );
    setEditingRow(null);
    setExaminedAt(toLocalDateTimeInput(nowIso, zone));
    setEncounterId(todayCandidate?.encounterId ?? "");
    setDraft(createEmptyPhysicalExamDraft(suggestPhysicalExamAgeStage(birthDate, nowIso)));
    setCorrectionReason("");
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(row: EntityView<PediatricPhysicalExamState>) {
    const st = visibleClinical(row);
    if (!st) return;
    setEditingRow(row);
    setExaminedAt(toLocalDateTimeInput(st.examinedAt, zone));
    setEncounterId(st.encounterId ?? "");
    setDraft({
      ageStage: st.ageStage ?? suggestPhysicalExamAgeStage(birthDate, st.examinedAt),
      systems: {
        generalAppearance: { status: st.generalAppearanceStatus, note: st.generalAppearanceNote ?? "" },
        skin: { status: st.skinStatus, note: st.skinNote ?? "" },
        headEnt: { status: st.headEntStatus, note: st.headEntNote ?? "" },
        cardiopulmonary: { status: st.cardiopulmonaryStatus, note: st.cardiopulmonaryNote ?? "" },
        abdomen: { status: st.abdomenStatus, note: st.abdomenNote ?? "" },
        genitourinary: { status: st.genitourinaryStatus, note: st.genitourinaryNote ?? "" },
        musculoskeletal: { status: st.musculoskeletalStatus, note: st.musculoskeletalNote ?? "" },
        neurological: { status: st.neurologicalStatus, note: st.neurologicalNote ?? "" },
      },
      anteriorFontanelleStatus: st.anteriorFontanelleStatus,
      ortolaniBarlowStatus: st.ortolaniBarlowStatus,
      meningealSignsStatus: st.meningealSignsStatus,
      reflexRootingStatus: st.reflexRootingStatus,
      reflexSuckingStatus: st.reflexSuckingStatus,
      reflexMoroStatus: st.reflexMoroStatus,
      reflexPalmarGraspStatus: st.reflexPalmarGraspStatus,
      summaryNotes: st.summaryNotes ?? "",
    });
    setCorrectionReason("");
    setFormError(null);
    setModalOpen(true);
  }

  function updateSystem(key: SystemKey, nextStatus?: SystemExamStatus, nextNote?: string) {
    setDraft((prev) => {
      const curr = prev.systems[key];
      const status = nextStatus ?? curr.status;
      // R17 invariant: never preserve a note when status is "not_examined".
      const note = status === "not_examined" ? "" : nextNote !== undefined ? nextNote : curr.note;
      return { ...prev, systems: { ...prev.systems, [key]: { status, note } } };
    });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;
    const examinedIso = fromLocalDateTimeInput(examinedAt, zone);
    if (!examinedIso || Date.parse(examinedIso) > Date.now()) {
      setFormError("Indica una fecha y hora de examen válida (ya ocurrida).");
      return;
    }
    if (editingRow && !correctionReason.trim()) {
      setFormError("Escribe el motivo de la corrección.");
      return;
    }

    const noteOf = (key: SystemKey) =>
      draft.systems[key].status === "not_examined" ? null : draft.systems[key].note.trim() || null;

    const commonFields = {
      examinedAt: examinedIso,
      ageStage: draft.ageStage,
      generalAppearanceStatus: draft.systems.generalAppearance.status,
      generalAppearanceNote: noteOf("generalAppearance"),
      skinStatus: draft.systems.skin.status,
      skinNote: noteOf("skin"),
      headEntStatus: draft.systems.headEnt.status,
      headEntNote: noteOf("headEnt"),
      cardiopulmonaryStatus: draft.systems.cardiopulmonary.status,
      cardiopulmonaryNote: noteOf("cardiopulmonary"),
      abdomenStatus: draft.systems.abdomen.status,
      abdomenNote: noteOf("abdomen"),
      genitourinaryStatus: draft.systems.genitourinary.status,
      genitourinaryNote: noteOf("genitourinary"),
      musculoskeletalStatus: draft.systems.musculoskeletal.status,
      musculoskeletalNote: noteOf("musculoskeletal"),
      neurologicalStatus: draft.systems.neurological.status,
      neurologicalNote: noteOf("neurological"),
      anteriorFontanelleStatus: draft.anteriorFontanelleStatus,
      ortolaniBarlowStatus: draft.ortolaniBarlowStatus,
      meningealSignsStatus: draft.meningealSignsStatus,
      reflexRootingStatus: draft.reflexRootingStatus,
      reflexSuckingStatus: draft.reflexSuckingStatus,
      reflexMoroStatus: draft.reflexMoroStatus,
      reflexPalmarGraspStatus: draft.reflexPalmarGraspStatus,
      summaryNotes: draft.summaryNotes.trim() || null,
    };

    busyRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      if (editingRow) {
        const st = visibleClinical(editingRow);
        const base = baseOfClinical(editingRow);
        if (!st || !base) throw new Error("No se encontró la versión base del examen.");
        await updatePediatricPhysicalExam(st.examId, base, {
          ...commonFields,
          correctionReason: correctionReason.trim(),
        });
      } else {
        await recordPediatricPhysicalExam({
          patientId,
          encounterId: encounterId || null,
          capturedAtLocal: new Date().toISOString(),
          ...commonFields,
        });
      }
      setModalOpen(false);
      await loadExams();
      await onChanged();
    } catch (err: unknown) {
      setFormError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  async function handleInvalidate() {
    if (!invalidateRow || busyRef.current) return;
    const st = visibleClinical(invalidateRow);
    const base = baseOfClinical(invalidateRow);
    if (!st || !base) return;
    busyRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      await invalidatePediatricPhysicalExam(st.examId, base, invalidateReason.trim() || undefined);
      setInvalidateRow(null);
      setInvalidateReason("");
      await loadExams();
      await onChanged();
    } catch (err: unknown) {
      setFormError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  const isInfantStage = draft.ageStage === "newborn_0_2m" || draft.ageStage === "infant_2_24m";
  const canWrite = canWriteEncounters && !moduleInactive;

  return (
    <section className="pediatric-vitals" aria-labelledby="pediatric-exam-title">
      <div className="pediatric-growth-header">
        <div>
          <h3 id="pediatric-exam-title" tabIndex={-1}>
            <Stethoscope size={16} aria-hidden="true" /> Examen físico pediátrico estructurado
          </h3>
          <p className="muted">
            Cada sistema inicia en «No examinado». Nunca se prellenan hallazgos normales.
          </p>
        </div>
        {canWrite && (
          <button type="button" className="btn small-button" onClick={openCreate}>
            <Plus size={14} aria-hidden="true" />
            Registrar examen físico
          </button>
        )}
      </div>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <p className="muted" role="status">
          <CircleNotch size={14} className="spin" aria-hidden="true" /> Cargando exámenes físicos…
        </p>
      ) : rows.length === 0 ? (
        <p className="muted">Aún no hay exámenes físicos pediátricos registrados.</p>
      ) : (
        <ul className="chart-record-list">
          {rows.map((row) => {
            const st = visibleClinical(row);
            if (!st) return null;
            const systemPairs: Array<[string, SystemExamStatus]> = [
              ["Aspecto general", st.generalAppearanceStatus],
              ["Piel", st.skinStatus],
              ["Cabeza/ORL", st.headEntStatus],
              ["Cardiopulmonar", st.cardiopulmonaryStatus],
              ["Abdomen", st.abdomenStatus],
              ["Genitourinario", st.genitourinaryStatus],
              ["Musculoesquelético", st.musculoskeletalStatus],
              ["Neurológico", st.neurologicalStatus],
            ];
            const examinedCount = systemPairs.filter(([, s]) => s !== "not_examined").length;
            const abnormalLabels = systemPairs
              .filter(([, s]) => s === "abnormal")
              .map(([label]) => label);
            const abnormalCount = abnormalLabels.length;
            const focalItems: string[] = [];
            if (st.anteriorFontanelleStatus !== "not_examined") {
              focalItems.push(`Fontanela: ${FONTANELLE_LABELS[st.anteriorFontanelleStatus]}`);
            }
            if (st.ortolaniBarlowStatus !== "not_examined") {
              focalItems.push(`Ortolani/Barlow: ${ORTOLANI_LABELS[st.ortolaniBarlowStatus]}`);
            }
            if (st.meningealSignsStatus !== "not_examined") {
              focalItems.push(`Meníngeos: ${MENINGEAL_LABELS[st.meningealSignsStatus]}`);
            }
            return (
              <li key={st.examId} className="pediatric-vital-card">
                <div className="pediatric-vital-head">
                  <div>
                    <strong className="tabular-nums">
                      {formatClinicalKnownDate(st.examinedAt, zone)}
                    </strong>
                    {st.ageStage && (
                      <span className="small muted"> · {AGE_STAGE_LABELS[st.ageStage]}</span>
                    )}
                  </div>
                  <div className="group">
                    <span className="badge tabular-nums" data-tone={abnormalCount > 0 ? "amber" : "neutral"}>
                      {abnormalCount > 0 ? (
                        <Warning size={14} aria-hidden="true" />
                      ) : (
                        <CheckCircle size={14} aria-hidden="true" />
                      )}
                      {examinedCount}/8 examinados
                      {abnormalCount > 0 ? ` · ${abnormalCount} anormal(es)` : ""}
                    </span>
                    {!canWrite && (
                      <button
                        type="button"
                        className="btn btn--subtle small-button"
                        onClick={() => setViewingRow(row)}
                      >
                        Ver detalle
                      </button>
                    )}
                    {canWrite && (
                      <>
                        <button type="button" className="btn btn--subtle small-button" onClick={() => openEdit(row)}>
                          <PencilSimple size={14} aria-hidden="true" />
                          Editar
                        </button>
                        <button
                          type="button"
                          className="btn btn--danger small-button"
                          onClick={() => {
                            setInvalidateRow(row);
                            setInvalidateReason("");
                            setFormError(null);
                          }}
                        >
                          Anular
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {abnormalLabels.length > 0 && (
                  <p className="small">
                    <strong>Sistemas con hallazgo anormal:</strong> {abnormalLabels.join(", ")}
                  </p>
                )}
                {focalItems.length > 0 && (
                  <p className="small muted">{focalItems.join(" · ")}</p>
                )}
                {st.summaryNotes && <p className="small">{st.summaryNotes}</p>}
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={viewingRow !== null}
        title="Detalle de examen físico pediátrico"
        onClose={() => setViewingRow(null)}
        maxWidth={680}
      >
        {viewingRow && (() => {
          const st = visibleClinical(viewingRow);
          if (!st) return null;
          return (
            <div className="fields">
              <p className="small muted tabular-nums">
                Fecha: {formatClinicalKnownDate(st.examinedAt, zone)}
                {st.ageStage ? ` · ${AGE_STAGE_LABELS[st.ageStage]}` : ""}
              </p>
              <dl className="clinical-entry-fields">
                {SYSTEM_FIELDS.map(({ key, label }) => {
                  const statusVal = st[`${key}Status` as keyof PediatricPhysicalExamState] as SystemExamStatus;
                  const noteVal = st[`${key}Note` as keyof PediatricPhysicalExamState] as string | null;
                  return (
                    <div key={key}>
                      <dt>{label}</dt>
                      <dd>
                        {SYSTEM_STATUS_LABELS[statusVal] ?? statusVal}
                        {noteVal ? ` — ${noteVal}` : ""}
                      </dd>
                    </div>
                  );
                })}
                <div><dt>Fontanela anterior</dt><dd>{FONTANELLE_LABELS[st.anteriorFontanelleStatus]}</dd></div>
                <div><dt>Ortolani / Barlow</dt><dd>{ORTOLANI_LABELS[st.ortolaniBarlowStatus]}</dd></div>
                <div><dt>Signos meníngeos</dt><dd>{MENINGEAL_LABELS[st.meningealSignsStatus]}</dd></div>
                <div><dt>Reflejo búsqueda</dt><dd>{REFLEX_LABELS[st.reflexRootingStatus]}</dd></div>
                <div><dt>Reflejo succión</dt><dd>{REFLEX_LABELS[st.reflexSuckingStatus]}</dd></div>
                <div><dt>Reflejo Moro</dt><dd>{REFLEX_LABELS[st.reflexMoroStatus]}</dd></div>
                <div><dt>Prensión palmar</dt><dd>{REFLEX_LABELS[st.reflexPalmarGraspStatus]}</dd></div>
              </dl>
              {st.summaryNotes && <p className="small"><strong>Notas:</strong> {st.summaryNotes}</p>}
              <div className="dialog-actions">
                <button type="button" className="btn" onClick={() => setViewingRow(null)}>Cerrar</button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editingRow ? "Corregir examen físico pediátrico" : "Nuevo examen físico pediátrico"}
        maxWidth={760}
      >
        <form id={`${formId}-exam`} className="fields" onSubmit={(e) => void handleSubmit(e)} noValidate>
          <div className="clinical-editor-grid">
            <div className="field">
              <label htmlFor={`${formId}-at`}>Fecha y hora</label>
              <DatePicker
                id={`${formId}-at`}
                mode="datetime"
                timeZone={zone}
                value={examinedAt}
                onChange={setExaminedAt}
                required
              />
            </div>
            <label className="field">
              <span>Etapa etaria</span>
              <Select
                value={draft.ageStage}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    ageStage: e.target.value as PhysicalExamAgeStage,
                  }))
                }
              >
                {(Object.entries(AGE_STAGE_LABELS) as [PhysicalExamAgeStage, string][]).map(
                  ([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ),
                )}
              </Select>
            </label>
          </div>

          {editingRow && encounterId && (
            <p className="small muted">
              Atención vinculada:{" "}
              {(() => {
                const enc = validEncounters.find((e) => e.encounterId === encounterId);
                return enc
                  ? `${formatClinicalKnownDate(enc.occurredAt, zone)} · ${enc.reason || "Atención clínica"}`
                  : encounterId;
              })()}
            </p>
          )}

          {!editingRow && validEncounters.length > 0 && (
            <label className="field">
              <span>
                Atención vinculada <small>(opcional; máx. 1 examen activo por atención)</small>
              </span>
              <Select value={encounterId} onChange={(e) => setEncounterId(e.target.value)}>
                <option value="">Sin vincular</option>
                {validEncounters
                  .filter((e) => !activeExamEncounterIds.has(e.encounterId))
                  .map((e) => (
                    <option key={e.encounterId} value={e.encounterId}>
                      {formatClinicalKnownDate(e.occurredAt, zone)} · {e.reason || "Atención clínica"}
                    </option>
                  ))}
              </Select>
            </label>
          )}

          <fieldset className="clinical-editor-group">
            <legend>Evaluación por sistemas (por defecto: «No examinado»)</legend>
            {SYSTEM_FIELDS.map(({ key, label }) => {
              const entry = draft.systems[key];
              const isUnexamined = entry.status === "not_examined";
              return (
                <div key={key} className="field-pair">
                  <div className="field">
                    <span>{label}</span>
                    <div
                      className="clinical-filter"
                      role="group"
                      aria-label={`Estado de ${label}`}
                    >
                      {(Object.entries(SYSTEM_PILL_LABELS) as [SystemExamStatus, string][]).map(
                        ([k, text]) => (
                          <button
                            key={k}
                            type="button"
                            className="btn small-button"
                            aria-pressed={entry.status === k}
                            onClick={() => updateSystem(key, k)}
                          >
                            {text}
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                  {!isUnexamined && (
                    <label className="field">
                      <span>Hallazgos (opcional)</span>
                      <input
                        type="text"
                        maxLength={1000}
                        value={entry.note}
                        onChange={(e) => updateSystem(key, undefined, e.target.value)}
                        placeholder="Describe hallazgo objetivo"
                      />
                    </label>
                  )}
                </div>
              );
            })}
          </fieldset>

          <details className="care-disclosure" open={isInfantStage}>
            <summary>Signos focalizados del lactante / recién nacido y reflejos primitivos</summary>
            <div className="clinical-editor-grid">
              <label className="field">
                <span>Fontanela anterior</span>
                <Select
                  value={draft.anteriorFontanelleStatus}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      anteriorFontanelleStatus: e.target.value as AnteriorFontanelleStatus,
                    }))
                  }
                >
                  {(Object.entries(FONTANELLE_LABELS) as [AnteriorFontanelleStatus, string][]).map(
                    ([k, l]) => (
                      <option key={k} value={k}>{l}</option>
                    ),
                  )}
                </Select>
              </label>
              <label className="field">
                <span>Ortolani / Barlow</span>
                <Select
                  value={draft.ortolaniBarlowStatus}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      ortolaniBarlowStatus: e.target.value as OrtolaniBarlowStatus,
                    }))
                  }
                >
                  {(Object.entries(ORTOLANI_LABELS) as [OrtolaniBarlowStatus, string][]).map(
                    ([k, l]) => (
                      <option key={k} value={k}>{l}</option>
                    ),
                  )}
                </Select>
              </label>
              <label className="field">
                <span>Signos meníngeos</span>
                <Select
                  value={draft.meningealSignsStatus}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      meningealSignsStatus: e.target.value as MeningealSignsStatus,
                    }))
                  }
                >
                  {(Object.entries(MENINGEAL_LABELS) as [MeningealSignsStatus, string][]).map(
                    ([k, l]) => (
                      <option key={k} value={k}>{l}</option>
                    ),
                  )}
                </Select>
              </label>
              <label className="field">
                <span>Reflejo de búsqueda</span>
                <Select
                  value={draft.reflexRootingStatus}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      reflexRootingStatus: e.target.value as PrimitiveReflexStatus,
                    }))
                  }
                >
                  {(Object.entries(REFLEX_LABELS) as [PrimitiveReflexStatus, string][]).map(
                    ([k, l]) => (
                      <option key={k} value={k}>{l}</option>
                    ),
                  )}
                </Select>
              </label>
              <label className="field">
                <span>Reflejo de succión</span>
                <Select
                  value={draft.reflexSuckingStatus}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      reflexSuckingStatus: e.target.value as PrimitiveReflexStatus,
                    }))
                  }
                >
                  {(Object.entries(REFLEX_LABELS) as [PrimitiveReflexStatus, string][]).map(
                    ([k, l]) => (
                      <option key={k} value={k}>{l}</option>
                    ),
                  )}
                </Select>
              </label>
              <label className="field">
                <span>Reflejo de Moro</span>
                <Select
                  value={draft.reflexMoroStatus}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      reflexMoroStatus: e.target.value as PrimitiveReflexStatus,
                    }))
                  }
                >
                  {(Object.entries(REFLEX_LABELS) as [PrimitiveReflexStatus, string][]).map(
                    ([k, l]) => (
                      <option key={k} value={k}>{l}</option>
                    ),
                  )}
                </Select>
              </label>
              <label className="field">
                <span>Prensión palmar</span>
                <Select
                  value={draft.reflexPalmarGraspStatus}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      reflexPalmarGraspStatus: e.target.value as PrimitiveReflexStatus,
                    }))
                  }
                >
                  {(Object.entries(REFLEX_LABELS) as [PrimitiveReflexStatus, string][]).map(
                    ([k, l]) => (
                      <option key={k} value={k}>{l}</option>
                    ),
                  )}
                </Select>
              </label>
            </div>
          </details>

          <label className="field">
            <span>
              Notas de resumen <small>(opcional)</small>
            </span>
            <textarea
              rows={2}
              maxLength={2000}
              value={draft.summaryNotes}
              onChange={(e) => setDraft((p) => ({ ...p, summaryNotes: e.target.value }))}
            />
          </label>

          {editingRow && (
            <label className="field">
              <span>Motivo de la corrección</span>
              <input
                type="text"
                maxLength={240}
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                required
              />
            </label>
          )}

          {formError && (
            <p className="field-error small" role="alert">
              {formError}
            </p>
          )}

          <div className="dialog-actions">
            <button type="button" className="btn" disabled={saving} onClick={() => setModalOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando…" : editingRow ? "Guardar corrección" : "Guardar examen"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(invalidateRow)}
        onClose={() => {
          if (!saving) {
            setInvalidateRow(null);
            setFormError(null);
          }
        }}
        title="¿Anular este examen físico por error?"
        alert
        initialFocusRef={cancelInvalidateRef}
      >
        <div className="fields">
          <p className="muted">El examen quedará marcado como «Anulado por error» y no podrá editarse.</p>
          <label className="field">
            <span>
              Motivo de anulación <small>(opcional)</small>
            </span>
            <input
              type="text"
              maxLength={300}
              value={invalidateReason}
              onChange={(e) => setInvalidateReason(e.target.value)}
            />
          </label>
          {formError && (
            <p className="field-error small" role="alert">
              {formError}
            </p>
          )}
          <div className="dialog-actions">
            <button
              ref={cancelInvalidateRef}
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => {
                setInvalidateRow(null);
                setFormError(null);
              }}
            >
              Conservar examen
            </button>
            <button type="button" className="btn btn--danger" disabled={saving} onClick={() => void handleInvalidate()}>
              {saving ? "Anulando…" : "Anular por error"}
            </button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
