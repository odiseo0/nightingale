import { FormEvent, useEffect, useId, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleNotch,
  IdentificationCard,
  PencilSimple,
  Plus,
} from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  getRemoteProfileHistory,
  listMeasurementViews,
  recordMeasurement,
  setPerinatalProfile,
  setSexAtBirth,
  visibleClinical,
  type BloodTypeRh,
  type ClinicalProfileState,
  type DeliveryMode,
  type EditBase,
  type EntityView,
  type MeasurementState,
  type SexAtBirth,
  type SourceType,
} from "../../shared/api/clinical";
import { civilToday } from "../appointments/presentation";
import { isAdultPatientOn } from "./consultation-helpers";
import { safeDay0MeasuredAtIso } from "./pediatric-helpers";
import {
  BIRTH_STEP_ERROR_KEYS,
  ClinicalPerinatalModalFields,
  NEONATAL_STEP_ERROR_KEYS,
  validatePerinatalDraft,
  validatePerinatalStep,
  type PerinatalDraftValues,
  type PerinatalFieldErrors,
} from "./ClinicalPerinatalModalFields";
import { clinicalErrorMessage } from "./presentation";
import {
  baseOfClinical,
  BLOOD_TYPE_RH_LABELS,
  DELIVERY_MODE_LABELS,
  formatClinicalAge,
  formatClinicalKnownDate,
  SEX_AT_BIRTH_LABELS,
  SOURCE_TYPE_LABELS,
} from "./record-helpers";

interface Props {
  patientId: string;
  patientName?: string;
  identityLine?: string;
  birthDate?: string | null;
  pediatricsModuleActive?: boolean;
  zone: string;
  writable: boolean;
  canWriteMeasurements?: boolean;
  profile: ClinicalProfileState | null;
  profileView: EntityView<ClinicalProfileState> | null;
  error: string | null;
  onChanged: () => Promise<void>;
  embedded?: boolean;
  sectionDomId?: string;
}

const PROFILE_WIZARD_STEPS = [
  { id: "base", label: "Datos base" },
  { id: "birth", label: "Nacimiento" },
  { id: "neonatal", label: "Neonatal" },
] as const;

const EMPTY_PERINATAL: PerinatalDraftValues = {
  gaWeeks: "",
  gaDays: "",
  birthWeightG: "",
  birthLengthCm: "",
  birthHeadCircumferenceCm: "",
  deliveryMode: "",
  apgar1min: "",
  apgar5min: "",
  bloodTypeRh: "",
  prenatalVisitsCount: "",
  nicuStayDays: "",
  neonatalJaundice: "",
  prenatalComplicationsNote: "",
  perinatalComplicationsNote: "",
};

function perinatalFromProfile(p: ClinicalProfileState | null): PerinatalDraftValues {
  if (!p) return { ...EMPTY_PERINATAL };
  return {
    gaWeeks: p.gestationalAgeWeeks != null ? String(p.gestationalAgeWeeks) : "",
    gaDays: p.gestationalAgeDays != null ? String(p.gestationalAgeDays) : "",
    birthWeightG: p.birthWeightG != null ? String(p.birthWeightG) : "",
    birthLengthCm: p.birthLengthCm ?? "",
    birthHeadCircumferenceCm: p.birthHeadCircumferenceCm ?? "",
    deliveryMode: (p.deliveryMode ?? "") as "" | DeliveryMode,
    apgar1min: p.apgar1min != null ? String(p.apgar1min) : "",
    apgar5min: p.apgar5min != null ? String(p.apgar5min) : "",
    bloodTypeRh: (p.bloodTypeRh ?? "") as "" | BloodTypeRh,
    prenatalVisitsCount: p.prenatalVisitsCount != null ? String(p.prenatalVisitsCount) : "",
    nicuStayDays: p.nicuStayDays != null ? String(p.nicuStayDays) : "",
    neonatalJaundice:
      p.neonatalJaundice === true ? "yes" : p.neonatalJaundice === false ? "no" : "",
    prenatalComplicationsNote: p.prenatalComplicationsNote ?? "",
    perinatalComplicationsNote: p.perinatalComplicationsNote ?? "",
  };
}

/** T21/T07 · Perfil clínico (sexo al nacer, historia perinatal completa y opt-in Día 0 sin duplicación). */
export default function ClinicalProfileSection({
  patientId,
  birthDate = null,
  pediatricsModuleActive = false,
  zone,
  writable,
  canWriteMeasurements = false,
  profile,
  profileView,
  error,
  onChanged,
  embedded = false,
  sectionDomId,
}: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [sex, setSex] = useState<string>("");
  const [perinatal, setPerinatal] = useState<PerinatalDraftValues>({ ...EMPTY_PERINATAL });
  const [source, setSource] = useState<SourceType>("professional");
  const [recordDay0Measurements, setRecordDay0Measurements] = useState(false);
  const [completedSteps, setCompletedSteps] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<PerinatalFieldErrors>({});
  const profileFormId = useId();
  const stepPanelRef = useRef<HTMLDivElement | null>(null);
  const busyRef = useRef(false);
  const activePatientIdRef = useRef(patientId);
  activePatientIdRef.current = patientId;
  const sexBaseRef = useRef<EditBase | undefined>(undefined);
  const historyGenRef = useRef(0);
  const weeksRef = useRef<HTMLInputElement | null>(null);
  const daysRef = useRef<HTMLInputElement | null>(null);
  const weightRef = useRef<HTMLInputElement | null>(null);

  const [historyItems, setHistoryItems] = useState<Record<string, unknown>[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    setModalOpen(false);
    setStepIndex(0);
    setHistoryItems(null);
    setHistoryLoading(false);
    setHistoryError(null);
    setSaveError(null);
    setFieldErrors({});
    setRecordDay0Measurements(false);
    sexBaseRef.current = undefined;
    setCompletedSteps(new Set());
  }, [patientId]);

  const todayIso = civilToday(zone);
  const effectiveBirthDate = profile?.birthDate || birthDate || null;
  const ageText = formatClinicalAge(
    effectiveBirthDate,
    profile?.ageYears ?? null,
    todayIso,
  );
  const hasExistingPerinatal = Boolean(
    profile &&
      (profile.gestationalAgeWeeks != null ||
        profile.gestationalAgeDays != null ||
        profile.birthWeightG != null ||
        profile.birthLengthCm != null ||
        profile.birthHeadCircumferenceCm != null ||
        profile.deliveryMode != null ||
        profile.apgar1min != null ||
        profile.apgar5min != null ||
        profile.bloodTypeRh != null ||
        profile.prenatalVisitsCount != null ||
        profile.nicuStayDays != null ||
        profile.neonatalJaundice != null ||
        profile.prenatalComplicationsNote ||
        profile.perinatalComplicationsNote),
  );
  const isAdult = isAdultPatientOn(effectiveBirthDate, todayIso);
  const showPerinatalSteps = Boolean(pediatricsModuleActive && (!isAdult || hasExistingPerinatal));

  useEffect(() => {
    if (!showPerinatalSteps && stepIndex !== 0) {
      setStepIndex(0);
    }
  }, [showPerinatalSteps, stepIndex]);
  const hasProfileRecord = Boolean(
    profile &&
      (profile.sexAtBirth ||
        profile.gestationalAgeWeeks != null ||
        profile.birthWeightG != null ||
        profile.deliveryMode != null ||
        profile.birthLengthCm != null ||
        profile.birthHeadCircumferenceCm != null ||
        profile.apgar1min != null ||
        profile.apgar5min != null ||
        profile.bloodTypeRh != null ||
        profile.version > 0),
  );

  function openEditModal() {
    sexBaseRef.current = undefined;
    setStepIndex(0);
    setSex(profile?.sexAtBirth ?? "");
    setPerinatal(perinatalFromProfile(profile));
    setSource(profile?.sourceType ?? "professional");
    setRecordDay0Measurements(false);
    setCompletedSteps(new Set());
    setSaveError(null);
    setFieldErrors({});
    setModalOpen(true);
  }

  function updatePerinatal(patch: Partial<PerinatalDraftValues>) {
    setPerinatal((prev) => ({ ...prev, ...patch }));
    if (Object.keys(fieldErrors).length > 0) setFieldErrors({});
  }

  const hasBirthAnthro = Boolean(
    perinatal.birthWeightG.trim() ||
      perinatal.birthLengthCm.trim() ||
      perinatal.birthHeadCircumferenceCm.trim(),
  );
  const showDay0OptIn = showPerinatalSteps && canWriteMeasurements && Boolean(profile?.birthDate) && hasBirthAnthro;

  function focusFirstPerinatalError(errors: PerinatalFieldErrors, defer = false) {
    const run = () => {
      if (errors.weeks) weeksRef.current?.focus();
      else if (errors.days) daysRef.current?.focus();
      else if (errors.weight) weightRef.current?.focus();
      else if (errors.birthLength) document.getElementById("perinatal-birth-length")?.focus();
      else if (errors.birthHc) document.getElementById("perinatal-birth-hc")?.focus();
      else if (errors.apgar1) document.getElementById("perinatal-apgar1")?.focus();
      else if (errors.apgar5) document.getElementById("perinatal-apgar5")?.focus();
      else if (errors.prenatalVisits) document.getElementById("perinatal-prenatal-visits")?.focus();
      else if (errors.nicuDays) document.getElementById("perinatal-nicu")?.focus();
    };
    if (defer) {
      requestAnimationFrame(run);
    } else {
      run();
    }
  }

  function validateCurrentStep(): boolean {
    if (stepIndex === 1) {
      const check = validatePerinatalStep(perinatal, "birth");
      if (!check.ok) {
        setFieldErrors(check.errors);
        focusFirstPerinatalError(check.errors);
        return false;
      }
    } else if (stepIndex === 2) {
      const check = validatePerinatalStep(perinatal, "neonatal");
      if (!check.ok) {
        setFieldErrors(check.errors);
        focusFirstPerinatalError(check.errors);
        return false;
      }
    }
    return true;
  }

  function goToStep(nextIndex: number) {
    if (saving || nextIndex === stepIndex) return;
    if (nextIndex > stepIndex && !validateCurrentStep()) return;
    setFieldErrors({});
    setSaveError(null);
    setStepIndex(nextIndex);
    requestAnimationFrame(() => {
      stepPanelRef.current?.focus({ preventScroll: true });
    });
  }

  function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    if (showPerinatalSteps && stepIndex < PROFILE_WIZARD_STEPS.length - 1) {
      goToStep(stepIndex + 1);
      return;
    }
    void submitProfile();
  }

  async function submitProfile() {
    if (!writable || busyRef.current) return;

    const validation = showPerinatalSteps ? validatePerinatalDraft(perinatal) : null;
    if (validation && !validation.ok) {
      setFieldErrors(validation.errors);
      const hasBirthError = BIRTH_STEP_ERROR_KEYS.some((k) => Boolean(validation.errors[k]));
      const hasNeonatalError = NEONATAL_STEP_ERROR_KEYS.some((k) => Boolean(validation.errors[k]));
      const targetStep = hasBirthError ? 1 : hasNeonatalError ? 2 : stepIndex;
      const switched = targetStep !== stepIndex;
      if (switched) setStepIndex(targetStep);
      focusFirstPerinatalError(validation.errors, switched);
      return;
    }
    setFieldErrors({});
    const parsedPerinatal = validation && validation.ok ? validation.parsed : null;

    const nextDone = new Set(completedSteps);
    busyRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      let currentBase = sexBaseRef.current ?? baseOfClinical(profileView);
      const nextSex = (sex || null) as SexAtBirth | null;
      const initialSource = profile?.sourceType ?? "professional";
      const sexChanged =
        (profile?.sexAtBirth ?? null) !== nextSex ||
        (nextSex !== null && initialSource !== source);

      if (sexChanged && !nextDone.has("sex")) {
        const res = await setSexAtBirth(
          { patientId, sex: nextSex, source, asOf: todayIso },
          currentBase,
        );
        nextDone.add("sex");
        setCompletedSteps(new Set(nextDone));
        if (typeof res === "object" && "saved" in res) {
          currentBase = { operationId: res.saved.operationId };
          sexBaseRef.current = currentBase;
        }
      }

      if (showPerinatalSteps && parsedPerinatal) {
        const {
          weeksVal,
          daysVal,
          weightVal,
          lengthStr,
          hcStr,
          apgar1Val,
          apgar5Val,
          prenatalVal,
          nicuVal,
          jaundiceVal,
        } = parsedPerinatal;
        const normNote = (v: string | null | undefined) => (v ?? "").trim() || null;
        const normDec = (v: string | null | undefined) => {
          const clean = (v ?? "").trim().replace(",", ".");
          if (!clean) return null;
          const n = Number(clean);
          return Number.isFinite(n) ? n : clean;
        };
        const hasAnyPerinatal =
          weeksVal !== null ||
          daysVal !== null ||
          weightVal !== null ||
          Boolean(perinatal.deliveryMode) ||
          apgar1Val !== null ||
          apgar5Val !== null ||
          lengthStr !== null ||
          hcStr !== null ||
          Boolean(perinatal.bloodTypeRh) ||
          prenatalVal !== null ||
          Boolean(normNote(perinatal.prenatalComplicationsNote)) ||
          Boolean(normNote(perinatal.perinatalComplicationsNote)) ||
          nicuVal !== null ||
          jaundiceVal !== null;
        const perinatalChanged =
          (profile?.gestationalAgeWeeks ?? null) !== weeksVal ||
          (profile?.gestationalAgeDays ?? null) !== daysVal ||
          (profile?.birthWeightG ?? null) !== weightVal ||
          (profile?.deliveryMode ?? null) !== (perinatal.deliveryMode || null) ||
          (profile?.apgar1min ?? null) !== apgar1Val ||
          (profile?.apgar5min ?? null) !== apgar5Val ||
          normDec(profile?.birthLengthCm) !== normDec(lengthStr) ||
          normDec(profile?.birthHeadCircumferenceCm) !== normDec(hcStr) ||
          (profile?.bloodTypeRh ?? null) !== (perinatal.bloodTypeRh || null) ||
          (profile?.prenatalVisitsCount ?? null) !== prenatalVal ||
          normNote(profile?.prenatalComplicationsNote) !== normNote(perinatal.prenatalComplicationsNote) ||
          normNote(profile?.perinatalComplicationsNote) !== normNote(perinatal.perinatalComplicationsNote) ||
          (profile?.nicuStayDays ?? null) !== nicuVal ||
          (profile?.neonatalJaundice ?? null) !== jaundiceVal ||
          (hasAnyPerinatal && (profile?.sourceType ?? "professional") !== source);

        if (perinatalChanged && !nextDone.has("perinatal")) {
          await setPerinatalProfile(
            {
              patientId,
              gestationalAgeWeeks: weeksVal,
              gestationalAgeDays: daysVal,
              birthWeightG: weightVal,
              deliveryMode: perinatal.deliveryMode || null,
              apgar1min: apgar1Val,
              apgar5min: apgar5Val,
              birthLengthCm: lengthStr,
              birthHeadCircumferenceCm: hcStr,
              bloodTypeRh: perinatal.bloodTypeRh || null,
              prenatalVisitsCount: prenatalVal,
              prenatalComplicationsNote: perinatal.prenatalComplicationsNote.trim() || null,
              perinatalComplicationsNote: perinatal.perinatalComplicationsNote.trim() || null,
              nicuStayDays: nicuVal,
              neonatalJaundice: jaundiceVal,
              source,
              asOf: todayIso,
            },
            currentBase,
          );
          nextDone.add("perinatal");
          setCompletedSteps(new Set(nextDone));
        }

        // Explicit Day-0 opt-in ONLY when user checks the box (never automatic).
        if (recordDay0Measurements && showDay0OptIn && profile?.birthDate) {
          const birthDay = profile.birthDate.slice(0, 10);
          const day0Iso = safeDay0MeasuredAtIso(birthDay);
          const captured = new Date().toISOString();
          const existingViews = (await listMeasurementViews(patientId)) as EntityView<MeasurementState>[];
          const existingDay0Kinds = new Set<string>();
          for (const view of existingViews) {
            const st = visibleClinical(view);
            if (st && st.recordStatus === "valid" && st.measuredAt.slice(0, 10) === birthDay) {
              existingDay0Kinds.add(st.kind);
            }
          }
          const day0Items: Array<{ stepKey: string; kind: "weight" | "length" | "head_circumference"; value: number; unit: string }> = [];
          if (weightVal !== null && !existingDay0Kinds.has("weight")) {
            day0Items.push({ stepKey: "day0:weight", kind: "weight", value: Number((weightVal / 1000).toFixed(3)), unit: "kg" });
          }
          if (lengthStr !== null && !existingDay0Kinds.has("length")) {
            day0Items.push({ stepKey: "day0:length", kind: "length", value: Number(lengthStr), unit: "cm" });
          }
          if (hcStr !== null && !existingDay0Kinds.has("head_circumference")) {
            day0Items.push({ stepKey: "day0:hc", kind: "head_circumference", value: Number(hcStr), unit: "cm" });
          }
          for (const item of day0Items) {
            if (nextDone.has(item.stepKey)) continue;
            await recordMeasurement({
              patientId,
              encounter: null,
              kind: item.kind,
              measuredAt: day0Iso,
              capturedAtLocal: captured,
              method: "Registro perinatal (Día 0)",
              bodySite: null,
              value: item.value,
              systolicValue: null,
              diastolicValue: null,
              unit: item.unit,
            });
            nextDone.add(item.stepKey);
            setCompletedSteps(new Set(nextDone));
          }
        }
      }

      sexBaseRef.current = undefined;
      setModalOpen(false);
      if (nextDone.size > 0) {
        await onChanged();
      }
    } catch (err: unknown) {
      if (nextDone.size > 0) void onChanged();
      setCompletedSteps(new Set(nextDone));
      const suffix =
        nextDone.size > 0
          ? ` Los pasos ya guardados (${nextDone.size}) se conservarán sin duplicar al reintentar.`
          : "";
      setSaveError(`${clinicalErrorMessage(err)}${suffix}`);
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
              <span>{showPerinatalSteps ? "Datos base y perinatales" : "Datos base"}</span>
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

      {profile || effectiveBirthDate ? (
        <article className="clinical-detail chart-section-detail">
          <dl className="clinical-entry-fields clinical-profile-fields">
            <div>
              <dt>Sexo</dt>
              <dd>{profile?.sexAtBirth ? SEX_AT_BIRTH_LABELS[profile.sexAtBirth] : "Sin registrar"}</dd>
            </div>
            <div>
              <dt>Edad</dt>
              <dd className="tabular-nums">{ageText || "Sin registrar"}</dd>
            </div>
            <div>
              <dt>Fecha de nacimiento</dt>
              <dd className="tabular-nums">
                {effectiveBirthDate ? formatClinicalKnownDate(effectiveBirthDate, zone) : "No registrada"}
              </dd>
            </div>
            {profile?.birthWeightG != null && (
              <div>
                <dt>Peso al nacer</dt>
                <dd className="tabular-nums">{profile.birthWeightG} g</dd>
              </div>
            )}
            {profile?.birthLengthCm != null && (
              <div>
                <dt>Longitud al nacer</dt>
                <dd className="tabular-nums">{profile.birthLengthCm} cm</dd>
              </div>
            )}
            {profile?.birthHeadCircumferenceCm != null && (
              <div>
                <dt>PC al nacer</dt>
                <dd className="tabular-nums">{profile.birthHeadCircumferenceCm} cm</dd>
              </div>
            )}
            {profile?.gestationalAgeWeeks != null && (
              <div>
                <dt>Edad gestacional</dt>
                <dd className="tabular-nums">
                  {profile.gestationalAgeWeeks}
                  {profile.gestationalAgeDays != null ? `+${profile.gestationalAgeDays}` : ""} semanas
                </dd>
              </div>
            )}
            {profile?.deliveryMode && (
              <div>
                <dt>Vía del parto</dt>
                <dd>{DELIVERY_MODE_LABELS[profile.deliveryMode]}</dd>
              </div>
            )}
            {(profile?.apgar1min != null || profile?.apgar5min != null) && (
              <div>
                <dt>APGAR (1 / 5 min)</dt>
                <dd className="tabular-nums">
                  {profile.apgar1min ?? "—"} / {profile.apgar5min ?? "—"}
                </dd>
              </div>
            )}
            {profile?.bloodTypeRh && (
              <div>
                <dt>Grupo y Rh</dt>
                <dd>{BLOOD_TYPE_RH_LABELS[profile.bloodTypeRh]}</dd>
              </div>
            )}
            {profile?.prenatalVisitsCount != null && (
              <div>
                <dt>Controles prenatales</dt>
                <dd className="tabular-nums">{profile.prenatalVisitsCount}</dd>
              </div>
            )}
            {profile?.nicuStayDays != null && (
              <div>
                <dt>Días en UCIN</dt>
                <dd className="tabular-nums">{profile.nicuStayDays}</dd>
              </div>
            )}
            {profile?.neonatalJaundice != null && (
              <div>
                <dt>Ictericia neonatal</dt>
                <dd>{profile.neonatalJaundice ? "Sí" : "No"}</dd>
              </div>
            )}
            {profile?.prenatalComplicationsNote && (
              <div>
                <dt>Complicaciones prenatales</dt>
                <dd>{profile.prenatalComplicationsNote}</dd>
              </div>
            )}
            {profile?.perinatalComplicationsNote && (
              <div>
                <dt>Complicaciones perinatales</dt>
                <dd>{profile.perinatalComplicationsNote}</dd>
              </div>
            )}
            {profile?.sourceType && (
              <div>
                <dt>Fuente</dt>
                <dd>{SOURCE_TYPE_LABELS[profile.sourceType]}</dd>
              </div>
            )}
          </dl>

          {profile && (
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
          )}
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
        maxWidth={600}
        closedBy={saving ? "none" : "any"}
        footer={
          <>
            {!showPerinatalSteps || stepIndex === 0 ? (
              <button
                type="button"
                className="btn"
                disabled={saving}
                onClick={() => setModalOpen(false)}
              >
                Cancelar
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                disabled={saving}
                onClick={() => goToStep(stepIndex - 1)}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Atrás
              </button>
            )}
            <div className="profile-wizard-footer-actions">
              {!showPerinatalSteps ? (
                <button
                  type="submit"
                  form={profileFormId}
                  className="btn btn--primary"
                  disabled={saving}
                >
                  {saving ? "Guardando…" : "Guardar"}
                </button>
              ) : stepIndex < PROFILE_WIZARD_STEPS.length - 1 ? (
                <>
                  <button
                    type="button"
                    className="btn"
                    disabled={saving}
                    onClick={() => void submitProfile()}
                  >
                    {saving ? "Guardando…" : "Guardar"}
                  </button>
                  <button
                    type="submit"
                    form={profileFormId}
                    className="btn btn--primary"
                    disabled={saving}
                  >
                    Siguiente
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </>
              ) : (
                <button
                  type="submit"
                  form={profileFormId}
                  className="btn btn--primary"
                  disabled={saving}
                >
                  {saving ? "Guardando…" : "Guardar registro"}
                </button>
              )}
            </div>
          </>
        }
      >
        <div className="patient-wizard-body">
          {showPerinatalSteps && (
            <ol className="patient-wizard-steps" aria-label="Pasos del perfil clínico">
              {PROFILE_WIZARD_STEPS.map((step, idx) => {
                const isCurrent = idx === stepIndex;
                const isDone = idx < stepIndex;
                return (
                  <li
                    key={step.id}
                    className={`patient-wizard-step${isCurrent ? " is-current" : ""}${isDone ? " is-done" : ""}`}
                    aria-current={isCurrent ? "step" : undefined}
                  >
                    <button
                      type="button"
                      className="patient-wizard-step-btn"
                      disabled={saving || isCurrent}
                      onClick={() => goToStep(idx)}
                    >
                      <span className="patient-wizard-step-num tabular" aria-hidden="true">
                        {isDone ? <Check size={14} /> : idx + 1}
                      </span>
                      <span>{step.label}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}

          <form id={profileFormId} className="fields" noValidate onSubmit={handleFormSubmit}>
            <div ref={stepPanelRef} className="profile-wizard-step-panel" tabIndex={-1}>
              {stepIndex === 0 && (
                <>
                  <fieldset className="profile-sex-fieldset">
                    <legend>Sexo</legend>
                    <div className="profile-sex-options">
                      <label className="profile-sex-option">
                        <input
                          type="radio"
                          name="sexAtBirth"
                          value="female"
                          checked={sex === "female"}
                          onChange={() => setSex("female")}
                        />
                        <span>Femenino</span>
                      </label>
                      <label className="profile-sex-option">
                        <input
                          type="radio"
                          name="sexAtBirth"
                          value="male"
                          checked={sex === "male"}
                          onChange={() => setSex("male")}
                        />
                        <span>Masculino</span>
                      </label>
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
                </>
              )}

              {showPerinatalSteps && stepIndex === 1 && (
                <ClinicalPerinatalModalFields
                  step="birth"
                  values={perinatal}
                  errors={fieldErrors}
                  onChange={updatePerinatal}
                  showDay0OptIn={showDay0OptIn}
                  recordDay0Measurements={recordDay0Measurements}
                  onToggleDay0={setRecordDay0Measurements}
                  weeksRef={weeksRef}
                  daysRef={daysRef}
                  weightRef={weightRef}
                />
              )}

              {showPerinatalSteps && stepIndex === 2 && (
                <ClinicalPerinatalModalFields
                  step="neonatal"
                  values={perinatal}
                  errors={fieldErrors}
                  onChange={updatePerinatal}
                  showDay0OptIn={showDay0OptIn}
                  recordDay0Measurements={recordDay0Measurements}
                  onToggleDay0={setRecordDay0Measurements}
                  weeksRef={weeksRef}
                  daysRef={daysRef}
                  weightRef={weightRef}
                />
              )}
            </div>

            {saveError && (
              <p className="field-error small" role="alert">
                {saveError}
              </p>
            )}
          </form>
        </div>
      </Modal>
    </section>
  );
}
