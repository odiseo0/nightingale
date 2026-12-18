import { FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CircleNotch, Plus, Trash } from "@phosphor-icons/react";
import { avatarToneFor, initialsFor } from "../../app/navigation";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import { getAccountView } from "../../shared/api/account";
import {
  getBookingContext,
  listAppointments,
  type AppointmentState,
  type BookingContext,
  type EntityRow as AppointmentRow,
} from "../../shared/api/appointments";
import * as api from "../../shared/api/clinical";
import {
  getPatient,
  listPatientIdentifiers,
  visibleOf as visiblePatientOf,
  type IdentifierState,
  type ProfileState,
} from "../../shared/api/patients";
import {
  formatMedicationInstructionsSummary,
  parseEncounterIndications,
  serializeEncounterIndications,
  type MedicationInstructionEntry,
} from "./care-helpers";
import { clinicalErrorMessage, sectionLabels, type ClinicalSectionKey } from "./presentation";
import {
  activeAllergiesOf,
  activeConditionsOf,
  ALLERGY_VERIFICATION_STATUS_LABELS,
  baseOfClinical,
  canReadChartSection,
  canWriteChartSection,
  clinicalIdentityLine,
  CONDITION_VERIFICATION_STATUS_LABELS,
  formatClinicalKnownDate,
  SOURCE_TYPE_LABELS,
} from "./record-helpers";
import {
  buildCorrectionDiff,
  eligibleAppointmentsForEncounter,
  encounterLinkFromRow,
  formatMeasurementReading,
  fromLocalDateTimeInput,
  MEASUREMENT_DEFINITIONS,
  toLocalDateTimeInput,
  validateMeasurementDraft,
  type CorrectionDiffItem,
  type MeasurementKind,
} from "./visit-helpers";
import Select from "../../components/primitives/Select";

interface DraftMeasurement {
  kind: MeasurementKind;
  unit: string;
  value: number | null;
  systolicValue: number | null;
  diastolicValue: number | null;
  measuredAtIso: string;
}

/** T22 · Editor clínico Open Design (atenciones, notas, mediciones en borrador, revisión de correcciones y contexto lateral). */
export default function ClinicalEditorPage() {
  const { patientId = "", section = "encounters", entityId } = useParams();
  const key = section as ClinicalSectionKey;
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialRow = (location.state as { row?: api.EntityView<Record<string, unknown>> } | null)?.row ?? null;

  const [zone, setZone] = useState("UTC");
  const editorBaseId = useId();
  const [patientProfile, setPatientProfile] = useState<ProfileState | null>(null);
  const [identifiers, setIdentifiers] = useState<IdentifierState[]>([]);
  const [permissions, setPermissions] = useState<api.ClinicalPermissions | null>(null);
  const [bookingContext, setBookingContext] = useState<BookingContext | null>(null);
  const [appointments, setAppointments] = useState<AppointmentRow<AppointmentState>[]>([]);
  const [encounters, setEncounters] = useState<api.EntityView<api.EncounterState>[]>([]);
  const [allergies, setAllergies] = useState<api.EntityView<api.AllergyState>[]>([]);
  const [conditions, setConditions] = useState<api.EntityView<api.ConditionState>[]>([]);
  const [measurementsSummary, setMeasurementsSummary] = useState<api.MeasurementState[]>([]);

  const [loadedRow, setLoadedRow] = useState<api.EntityView<Record<string, unknown>> | null>(initialRow);
  const [values, setValues] = useState<Record<string, string>>({});
  const [draftMeasurements, setDraftMeasurements] = useState<DraftMeasurement[]>([]);
  const [medicationInstructions, setMedicationInstructions] = useState<MedicationInstructionEntry[]>([]);
  const [instructionModalOpen, setInstructionModalOpen] = useState(false);
  const [instructionEditIndex, setInstructionEditIndex] = useState<number | null>(null);
  const [instructionDrugName, setInstructionDrugName] = useState("");
  const [instructionBody, setInstructionBody] = useState("");
  const [instructionError, setInstructionError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);

  const [measureModalOpen, setMeasureModalOpen] = useState(false);
  const [measureKind, setMeasureKind] = useState<MeasurementKind>("weight");
  const [measureValue, setMeasureValue] = useState("");
  const [measureSystolic, setMeasureSystolic] = useState("");
  const [measureDiastolic, setMeasureDiastolic] = useState("");
  const [measureLocalTime, setMeasureLocalTime] = useState("");
  const [measureError, setMeasureError] = useState<string | null>(null);

  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [correctionDiff, setCorrectionDiff] = useState<CorrectionDiffItem[]>([]);
  const [pendingPatch, setPendingPatch] = useState<Record<string, unknown> | null>(null);

  const busyRef = useRef(false);
  const discardCancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const createdEncounterOpIdRef = useRef<string | null>(null);
  const createdEncounterLinkRef = useRef<api.EncounterLinkInput | null>(null);
  const savedMeasurementCountRef = useRef(0);

  const blocker = useBlocker(dirty && status !== "saving" && status !== "saved");

  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (dirty && status !== "saving" && status !== "saved") event.preventDefault();
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [dirty, status]);

  useEffect(() => {
    let cancelled = false;
    if (!patientId) return;
    createdEncounterOpIdRef.current = null;
    createdEncounterLinkRef.current = null;
    savedMeasurementCountRef.current = 0;
    setLoading(true);

    Promise.all([
      getAccountView().catch(() => null),
      getPatient(patientId).catch(() => null),
      listPatientIdentifiers(patientId).catch(() => []),
      api.getClinicalAccess().catch(() => null),
      getBookingContext().catch(() => null),
      listAppointments({
        from: "2000-01-01T00:00:00Z",
        until: "2100-01-01T00:00:00Z",
        patientId,
        page: 1,
        shows: 50,
      }).catch(() => ({ items: [] })),
    ]).then(async ([accountRes, patientRes, idsRes, accessRes, bookingRes, apptsRes]) => {
      if (cancelled) return;
      const activeZone = accountRes?.account?.timeZone ?? "UTC";
      setZone(activeZone);
      if (patientRes) setPatientProfile(visiblePatientOf(patientRes));
      setIdentifiers(
        idsRes
          .map((r) => visiblePatientOf(r))
          .filter((d): d is IdentifierState => d !== null && d.verificationStatus !== "invalidated"),
      );
      const perms = accessRes?.clinicalPermissions ?? null;
      setPermissions(perms);
      setBookingContext(bookingRes);
      setAppointments(apptsRes.items);

      if (perms) {
        const tasks: Promise<void>[] = [];
        if (canReadChartSection(perms, "encounters")) {
          tasks.push(
            api.listEncounters(patientId).then((r) => {
              if (!cancelled) setEncounters(r as api.EntityView<api.EncounterState>[]);
            }).catch(() => undefined),
          );
        }
        if (canReadChartSection(perms, "allergies")) {
          tasks.push(
            api.listAllergies(patientId).then((r) => {
              if (!cancelled) setAllergies(r as api.EntityView<api.AllergyState>[]);
            }).catch(() => undefined),
          );
        }
        if (canReadChartSection(perms, "conditions")) {
          tasks.push(
            api.listConditions(patientId).then((r) => {
              if (!cancelled) setConditions(r as api.EntityView<api.ConditionState>[]);
            }).catch(() => undefined),
          );
        }
        if (canReadChartSection(perms, "measurements")) {
          tasks.push(
            api.getMeasurementSummary(patientId).then((r) => {
              if (!cancelled) setMeasurementsSummary(r as api.MeasurementState[]);
            }).catch(() => undefined),
          );
        }
        if (entityId && !initialRow) {
          const getter = key === "notes" ? api.getNote : key === "encounters" ? api.getEncounter : null;
          if (getter) {
            tasks.push(
              getter(patientId, entityId).then((r) => {
                if (!cancelled) setLoadedRow(r as api.EntityView<Record<string, unknown>>);
              }).catch(() => undefined),
            );
          }
        }
        await Promise.all(tasks);
      }

      if (!cancelled) {
        const citaId = searchParams.get("cita");
        if (citaId && !entityId) {
          setValues((prev) => ({ ...prev, appointmentId: prev.appointmentId ?? citaId }));
        }
      }
    })
      .catch((loadErr: unknown) => {
        if (!cancelled) {
          setStatus("error");
          setError(clinicalErrorMessage(loadErr));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [patientId, key, entityId, initialRow, searchParams]);

  const activeRow = loadedRow;
  const current = activeRow ? api.visibleClinical(activeRow) : null;
  const isEditing = Boolean(entityId && current);
  const base = activeRow ? baseOfClinical(activeRow) : undefined;

  useEffect(() => {
    if (key !== "encounters" || !current) return;
    const parsed = parseEncounterIndications(
      typeof current.indications === "string" ? current.indications : null,
    );
    setMedicationInstructions(parsed.medicationInstructions);
    setValues((prev) =>
      prev.indications !== undefined
        ? prev
        : { ...prev, indications: parsed.generalIndications },
    );
  }, [key, current?.encounterId, current?.version]);

  const activeProfessionals = useMemo(() => {
    if (!bookingContext) return [];
    return bookingContext.professionals
      .map((row) => row.accepted)
      .filter((p): p is NonNullable<typeof p> => p !== null && p.status === "active");
  }, [bookingContext]);

  useEffect(() => {
    if (!isEditing && activeProfessionals.length === 1 && !values.attendingProfessionalId) {
      setValues((prev) => ({
        ...prev,
        attendingProfessionalId: activeProfessionals[0].professionalId,
      }));
    }
  }, [isEditing, activeProfessionals, values.attendingProfessionalId]);

  const eligibleVisits = useMemo(
    () => eligibleAppointmentsForEncounter(appointments),
    [appointments],
  );

  const set = (name: string, nextValue: string) => {
    setValues((previous) => ({ ...previous, [name]: nextValue }));
    setDirty(true);
    setStatus("idle");
  };

  const value = (name: string, fallback = "") =>
    values[name] ?? (current?.[name] !== null && current?.[name] !== undefined ? String(current[name]) : fallback);

  const patientName = patientProfile?.fullName?.trim() || "Paciente";
  const identityLine = clinicalIdentityLine(patientProfile, identifiers);

  const defaultOccurredLocal = useMemo(() => {
    if (current?.occurredAt) return toLocalDateTimeInput(String(current.occurredAt), zone);
    const citaId = values.appointmentId ?? searchParams.get("cita");
    const matched = eligibleVisits.find((v) => v.appointmentId === citaId);
    if (matched) return toLocalDateTimeInput(matched.startsAt, zone);
    return toLocalDateTimeInput(new Date().toISOString(), zone);
  }, [current, values.appointmentId, searchParams, eligibleVisits, zone]);

  function openInstructionModal(editIndex: number | null) {
    setInstructionEditIndex(editIndex);
    if (editIndex !== null && medicationInstructions[editIndex]) {
      setInstructionDrugName(medicationInstructions[editIndex].name);
      setInstructionBody(medicationInstructions[editIndex].instructions);
    } else {
      setInstructionDrugName("");
      setInstructionBody("");
    }
    setInstructionError(null);
    setInstructionModalOpen(true);
  }

  function saveDraftInstruction(event: FormEvent) {
    event.preventDefault();
    const cleanName = instructionDrugName.trim();
    const cleanBody = instructionBody.trim();
    if (!cleanName) {
      setInstructionError("Escribe el nombre del medicamento.");
      return;
    }
    if (!cleanBody) {
      setInstructionError("Escribe la indicación.");
      return;
    }
    const profId = value("attendingProfessionalId");
    const profName =
      activeProfessionals.find((p) => p.professionalId === profId)?.publicName ??
      activeProfessionals[0]?.publicName ??
      "Profesional";
    const nextEntry: MedicationInstructionEntry = {
      name: cleanName,
      instructions: cleanBody,
      author: profName,
      recordedAt: new Date().toISOString(),
    };
    setMedicationInstructions((prev) =>
      instructionEditIndex !== null
        ? prev.map((item, idx) => (idx === instructionEditIndex ? nextEntry : item))
        : [...prev, nextEntry],
    );
    setDirty(true);
    setStatus("idle");
    setInstructionModalOpen(false);
  }

  function openMeasurementModal() {
    setMeasureKind("weight");
    setMeasureValue("");
    setMeasureSystolic("");
    setMeasureDiastolic("");
    setMeasureLocalTime(value("occurredAtLocal", defaultOccurredLocal));
    setMeasureError(null);
    setMeasureModalOpen(true);
  }

  function addDraftMeasurement(event: FormEvent) {
    event.preventDefault();
    const validation = validateMeasurementDraft({
      kind: measureKind,
      valueText: measureValue,
      systolicText: measureSystolic,
      diastolicText: measureDiastolic,
    });
    if (!validation.ok) {
      setMeasureError(validation.error);
      return;
    }
    const iso = fromLocalDateTimeInput(measureLocalTime, zone);
    if (!iso || Date.parse(iso) > Date.now()) {
      setMeasureError("Indica una fecha y hora de toma ya ocurrida.");
      return;
    }
    setDraftMeasurements((prev) => [
      ...prev,
      {
        ...validation.values,
        measuredAtIso: iso,
      },
    ]);
    setDirty(true);
    setMeasureModalOpen(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!patientId || busyRef.current) return;
    setError("");

    if (key === "encounters") {
      const occurredLocal = value("occurredAtLocal", defaultOccurredLocal);
      const occurredIso = fromLocalDateTimeInput(occurredLocal, zone);
      if (!occurredIso || Date.parse(occurredIso) > Date.now()) {
        setStatus("error");
        setError("Indica una fecha y hora de atención ya ocurrida.");
        return;
      }
      const endedLocal = value("endedAtLocal", current?.endedAt ? toLocalDateTimeInput(String(current.endedAt), zone) : "");
      const endedIso = endedLocal ? fromLocalDateTimeInput(endedLocal, zone) : null;
      if (endedLocal && (!endedIso || Date.parse(endedIso) < Date.parse(occurredIso) || Date.parse(endedIso) > Date.now())) {
        setStatus("error");
        setError("Indica un fin ya ocurrido, igual o posterior al inicio.");
        return;
      }

      if (isEditing && current) {
        const correctionReason = value("correctionReason").trim();
        if (!correctionReason) {
          setStatus("error");
          setError("Escribe el motivo de la corrección.");
          return;
        }
        const source = value("reasonSourceType", String(current.reasonSourceType ?? "unknown"));
        const parsedOrig = parseEncounterIndications(
          current.indications ? String(current.indications) : null,
        );
        const generalIndicationsNext = value("indications", parsedOrig.generalIndications).trim();
        const combinedIndicationsNext =
          serializeEncounterIndications(generalIndicationsNext, medicationInstructions) ?? "";
        const origCombinedIndications = current.indications ? String(current.indications) : "";

        const nextMap: Record<string, string> = {
          occurredAt: occurredIso,
          endedAt: endedIso ?? "",
          reason: value("reason").trim(),
          reasonSourceType: source,
          historyPresentIllness: value("historyPresentIllness").trim(),
          findings: value("findings").trim(),
          assessment: value("assessment").trim(),
          generalIndications: generalIndicationsNext,
          medicationInstructions: formatMedicationInstructionsSummary(medicationInstructions),
        };
        const origMap: Record<string, string> = {
          occurredAt: String(current.occurredAt ?? ""),
          endedAt: current.endedAt ? String(current.endedAt) : "",
          reason: current.reason ? String(current.reason) : "",
          reasonSourceType: String(current.reasonSourceType ?? "unknown"),
          historyPresentIllness: current.historyPresentIllness ? String(current.historyPresentIllness) : "",
          findings: current.findings ? String(current.findings) : "",
          assessment: current.assessment ? String(current.assessment) : "",
          generalIndications: parsedOrig.generalIndications,
          medicationInstructions: formatMedicationInstructionsSummary(
            parsedOrig.medicationInstructions,
          ),
        };
        const diff = buildCorrectionDiff(origMap, nextMap, [
          { key: "occurredAt", label: "Fecha y hora", format: (v) => formatClinicalKnownDate(v, zone) },
          { key: "endedAt", label: "Fin de la atención", format: (v) => formatClinicalKnownDate(v, zone) },
          { key: "reason", label: "Motivo" },
          { key: "reasonSourceType", label: "Fuente del motivo", format: (v) => SOURCE_TYPE_LABELS[v as api.SourceType] ?? v },
          { key: "historyPresentIllness", label: "Historia actual" },
          { key: "findings", label: "Hallazgos" },
          { key: "assessment", label: "Valoración" },
          { key: "generalIndications", label: "Indicaciones" },
          { key: "medicationInstructions", label: "Indicaciones de medicación" },
        ]);
        if (diff.length === 0) {
          setStatus("error");
          setError("Cambia al menos un dato del registro antes de continuar.");
          return;
        }
        const patch: Record<string, unknown> = { correctionReason };
        for (const item of diff) {
          if (item.key === "generalIndications" || item.key === "medicationInstructions") continue;
          patch[item.key] = nextMap[item.key] || null;
        }
        if (combinedIndicationsNext !== origCombinedIndications) {
          patch.indications = combinedIndicationsNext || null;
        }
        setCorrectionDiff(diff);
        setPendingPatch(patch);
        setReviewModalOpen(true);
        return;
      }

      const profId = value("attendingProfessionalId");
      if (!profId) {
        setStatus("error");
        setError("Selecciona el profesional que atiende.");
        return;
      }

      busyRef.current = true;
      setStatus("saving");
      setError("");
      try {
        let opId = createdEncounterOpIdRef.current;
        if (!opId) {
          const outcome = await api.createEncounter({
            patientId,
            appointmentId: value("appointmentId") || null,
            attendingProfessionalId: profId,
            assistantUserId: null,
            occurredAt: occurredIso,
            endedAt: endedIso,
            capturedAtLocal: new Date().toISOString(),
            reason: value("reason").trim() || null,
            reasonSourceType: (value("reasonSourceType", "professional") || "professional") as api.SourceType,
            historyPresentIllness: value("historyPresentIllness").trim() || null,
            findings: value("findings").trim() || null,
            assessment: value("assessment").trim() || null,
            indications: serializeEncounterIndications(value("indications"), medicationInstructions),
          });
          if (outcome !== "noChanges" && "saved" in outcome) {
            opId = outcome.saved.operationId;
            createdEncounterOpIdRef.current = opId;
          }
        }

        let link = createdEncounterLinkRef.current;
        if (!link && draftMeasurements.length > 0 && opId) {
          const allEnc = (await api.listEncounters(patientId)) as api.EntityView<api.EncounterState>[];
          const match = allEnc.find((r) => r.provisional?.operationId === opId);
          link = encounterLinkFromRow(match);
          if (link) createdEncounterLinkRef.current = link;
        }
        const createdEncounterId = link?.encounterId ?? null;
        if (link && draftMeasurements.length > 0) {
          for (let i = savedMeasurementCountRef.current; i < draftMeasurements.length; i += 1) {
            const m = draftMeasurements[i];
            await api.recordMeasurement({
              patientId,
              encounter: link,
              kind: m.kind,
              measuredAt: m.measuredAtIso,
              capturedAtLocal: new Date().toISOString(),
              method: null,
              bodySite: null,
              value: m.value,
              systolicValue: m.systolicValue,
              diastolicValue: m.diastolicValue,
              unit: m.unit,
            });
            savedMeasurementCountRef.current = i + 1;
          }
        }
        setStatus("saved");
        setDirty(false);
        navigate(
          createdEncounterId
            ? `/paciente/${patientId}/clinica?seccion=encounters&registro=${createdEncounterId}`
            : `/paciente/${patientId}/clinica?seccion=encounters`,
        );
      } catch (reason: unknown) {
        setStatus("error");
        setError(clinicalErrorMessage(reason));
      } finally {
        busyRef.current = false;
      }
      return;
    }

    if (key === "notes") {
      const noteBody = value("body").trim();
      if (!noteBody) {
        setStatus("error");
        setError("Escribe el contenido de la nota.");
        return;
      }
      if (isEditing && current) {
        const correctionReason = value("correctionReason").trim();
        if (!correctionReason) {
          setStatus("error");
          setError("Escribe el motivo de la corrección.");
          return;
        }
        const origBody = String(current.body ?? "");
        const diff = buildCorrectionDiff(
          { body: origBody },
          { body: noteBody },
          [{ key: "body", label: "Nota clínica" }],
        );
        if (diff.length === 0) {
          setStatus("error");
          setError("Cambia al menos un dato del registro antes de continuar.");
          return;
        }
        setCorrectionDiff(diff);
        setPendingPatch({ body: noteBody, correctionReason });
        setReviewModalOpen(true);
        return;
      }

      busyRef.current = true;
      setStatus("saving");
      try {
        const encId = value("encounterId");
        const matchedEnc = encId
          ? encounters.find((r) => api.visibleClinical(r)?.encounterId === encId)
          : null;
        await api.createNote({
          patientId,
          body: noteBody,
          encounter: encounterLinkFromRow(matchedEnc),
          capturedAtLocal: new Date().toISOString(),
        });
        setStatus("saved");
        setDirty(false);
        navigate(`/paciente/${patientId}/clinica?seccion=notes`);
      } catch (reason: unknown) {
        setStatus("error");
        setError(clinicalErrorMessage(reason));
      } finally {
        busyRef.current = false;
      }
      return;
    }

    busyRef.current = true;
    setStatus("saving");
    try {
      if (key === "clinicalProfile") {
        await api.setSexAtBirth(
          {
            patientId,
            sex: value("sexAtBirth") || null,
            source: value("sourceType") || null,
            asOf: new Date().toISOString().slice(0, 10),
          },
          base,
        );
      } else if (!current) {
        await createLegacy(key, patientId, value);
      } else if (entityId && base) {
        await updateLegacy(key, entityId, base, value);
      }
      setStatus("saved");
      setDirty(false);
      navigate(`/paciente/${patientId}/clinica`);
    } catch (reason: unknown) {
      setStatus("error");
      setError(clinicalErrorMessage(reason));
    } finally {
      busyRef.current = false;
    }
  }

  async function commitCorrection() {
    if (!entityId || !base || !pendingPatch || busyRef.current) return;
    busyRef.current = true;
    setStatus("saving");
    setError("");
    try {
      if (key === "notes") {
        await api.updateNote(entityId, base, pendingPatch);
      } else if (key === "encounters") {
        await api.updateEncounter(entityId, base, pendingPatch);
      }
      setReviewModalOpen(false);
      setStatus("saved");
      setDirty(false);
      navigate(`/paciente/${patientId}/clinica?seccion=${key}&registro=${entityId}`);
    } catch (reason: unknown) {
      setReviewModalOpen(false);
      setStatus("error");
      setError(clinicalErrorMessage(reason));
    } finally {
      busyRef.current = false;
    }
  }

  const activeAllergies = canReadChartSection(permissions, "allergies")
    ? activeAllergiesOf(allergies)
    : [];
  const activeConditions = canReadChartSection(permissions, "conditions")
    ? activeConditionsOf(conditions)
    : [];
  const latestEncounter = canReadChartSection(permissions, "encounters")
    ? encounters
        .map((r) => api.visibleClinical(r))
        .filter((e): e is api.EncounterState => e !== null && e.recordStatus !== "entered-in-error")
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0] ?? null
    : null;

  const canWriteMeasurements = canWriteChartSection(permissions, "measurements");

  return (
    <article className="patient-profile" aria-labelledby="clinical-editor-title">
      <div className="clinical-patient-bar">
        <header className="profile-header">
          <div className="profile-identity">
            <span
              className={`avatar avatar--tone-${avatarToneFor(patientId)}`}
              aria-hidden="true"
            >
              {initialsFor(patientName)}
            </span>
            <div>
              <h1 id="page-title" tabIndex={-1}>
                {patientName}
              </h1>
              {identityLine && <p className="clinical-identity-meta">{identityLine}</p>}
            </div>
          </div>

          <Link className="btn" to={`/paciente/${patientId}/clinica?seccion=${key}`}>
            Cancelar
          </Link>
        </header>
      </div>

      {loading ? (
        <div className="state-block" role="status">
          <CircleNotch size={24} aria-hidden="true" />
          <p>Cargando editor clínico…</p>
        </div>
      ) : (
        <div className="clinical-layout clinical-editor-layout">
          <section
            className="clinical-editor card"
            aria-labelledby="clinical-editor-title"
          >
            <div className="clinical-history-head">
              <div>
                <h2 id="clinical-editor-title" tabIndex={-1}>
                  {isEditing
                    ? key === "notes"
                      ? "Corregir nota clínica"
                      : key === "encounters"
                        ? "Corregir atención clínica"
                        : `Editar · ${sectionLabels[key]}`
                    : key === "notes"
                      ? "Nueva nota clínica"
                      : key === "encounters"
                        ? "Registrar atención clínica"
                        : `Añadir · ${sectionLabels[key]}`}
                </h2>
                <p className="small muted">
                  Guardar confirma persistencia local, no aceptación remota.
                </p>
              </div>
            </div>

            <form id="clinical-editor-form" onSubmit={(e) => void submit(e)}>
              {isEditing && current && (
                <div className="clinical-editor-visit">
                  <strong>
                    Registro vigente · Versión {String(current.version ?? 1)}
                  </strong>
                  <span>
                    {key === "notes"
                      ? "Nota clínica"
                      : String(current.reason ?? "Atención clínica")}{" "}
                    ·{" "}
                    {formatClinicalKnownDate(
                      String(current.occurredAt ?? current.capturedAtLocal ?? ""),
                      zone,
                    )}
                  </span>
                </div>
              )}

              {key === "encounters" ? (
                <>
                  <fieldset className="clinical-editor-group">
                    <legend>Datos de la atención</legend>
                    {!isEditing && (
                      <>
                        <label className="field">
                          <span>Profesional que atiende</span>
                          <Select
                            name="attendingProfessionalId"
                            value={value("attendingProfessionalId")}
                            onChange={(e) => set("attendingProfessionalId", e.target.value)}
                            required
                          >
                            {activeProfessionals.length !== 1 && (
                              <option value="">Selecciona un profesional</option>
                            )}
                            {activeProfessionals.map((prof) => (
                              <option key={prof.professionalId} value={prof.professionalId}>
                                {prof.publicName}
                              </option>
                            ))}
                          </Select>
                        </label>

                        {eligibleVisits.length > 0 && (
                          <label className="field">
                            <span>
                              Cita vinculada <small>(opcional)</small>
                            </span>
                            <Select
                              name="appointmentId"
                              value={value("appointmentId")}
                              onChange={(e) => set("appointmentId", e.target.value)}
                            >
                              <option value="">Sin cita vinculada</option>
                              {eligibleVisits.map((visit) => (
                                <option key={visit.appointmentId} value={visit.appointmentId}>
                                  {formatClinicalKnownDate(visit.startsAt, zone)} · {visit.serviceName}
                                </option>
                              ))}
                            </Select>
                          </label>
                        )}
                      </>
                    )}

                    <div className="field">
                      <label htmlFor={`${editorBaseId}-occurred`}>Fecha y hora</label>
                      <DatePicker
                        id={`${editorBaseId}-occurred`}
                        mode="datetime"
                        timeZone={zone}
                        name="occurredAtLocal"
                        value={value("occurredAtLocal", defaultOccurredLocal)}
                        onChange={(val) => set("occurredAtLocal", val)}
                        required
                      />
                    </div>

                    {isEditing && (
                      <div className="field">
                        <label htmlFor={`${editorBaseId}-ended`}>
                          Fin de la atención <small>(opcional)</small>
                        </label>
                        <DatePicker
                          id={`${editorBaseId}-ended`}
                          mode="datetime"
                          timeZone={zone}
                          name="endedAtLocal"
                          value={value(
                            "endedAtLocal",
                            current?.endedAt
                              ? toLocalDateTimeInput(String(current.endedAt), zone)
                              : "",
                          )}
                          onChange={(val) => set("endedAtLocal", val)}
                        />
                      </div>
                    )}
                  </fieldset>

                  <fieldset className="clinical-editor-group">
                    <legend>Registro de la atención</legend>
                    <label className="field">
                      <span>
                        Motivo <small>(opcional)</small>
                      </span>
                      <textarea
                        name="reason"
                        rows={2}
                        maxLength={3000}
                        value={value("reason")}
                        onChange={(e) => set("reason", e.target.value)}
                      />
                    </label>

                    <label className="field">
                      <span>Fuente del motivo</span>
                      <Select
                        name="reasonSourceType"
                        value={value("reasonSourceType", "professional")}
                        onChange={(e) => set("reasonSourceType", e.target.value)}
                      >
                        {(Object.entries(SOURCE_TYPE_LABELS) as [api.SourceType, string][]).map(
                          ([srcKey, label]) => (
                            <option key={srcKey} value={srcKey}>
                              {label}
                            </option>
                          ),
                        )}
                      </Select>
                    </label>

                    {isEditing && (
                      <label className="field">
                        <span>
                          Historia actual <small>(opcional)</small>
                        </span>
                        <textarea
                          name="historyPresentIllness"
                          rows={2}
                          maxLength={3000}
                          value={value("historyPresentIllness")}
                          onChange={(e) => set("historyPresentIllness", e.target.value)}
                        />
                      </label>
                    )}

                    <label className="field">
                      <span>
                        Hallazgos <small>(opcional)</small>
                      </span>
                      <textarea
                        name="findings"
                        rows={2}
                        maxLength={3000}
                        value={value("findings")}
                        onChange={(e) => set("findings", e.target.value)}
                      />
                    </label>

                    <label className="field">
                      <span>
                        Valoración <small>(opcional)</small>
                      </span>
                      <textarea
                        name="assessment"
                        rows={2}
                        maxLength={3000}
                        value={value("assessment")}
                        onChange={(e) => set("assessment", e.target.value)}
                      />
                    </label>

                    <label className="field">
                      <span>
                        Indicaciones <small>(opcional)</small>
                      </span>
                      <textarea
                        name="indications"
                        rows={2}
                        maxLength={3000}
                        value={value("indications")}
                        onChange={(e) => set("indications", e.target.value)}
                      />
                    </label>
                  </fieldset>

                  <section
                    className="clinical-draft-section"
                    aria-labelledby="draft-instructions-title"
                  >
                    <div className="clinical-history-head">
                      <h3 id="draft-instructions-title">Indicaciones de medicación</h3>
                      <button
                        type="button"
                        className="btn small-button"
                        onClick={() => openInstructionModal(null)}
                      >
                        <Plus size={14} aria-hidden="true" />
                        Añadir indicación
                      </button>
                    </div>
                    {medicationInstructions.length > 0 && (
                      <ul className="medication-instruction-list">
                        {medicationInstructions.map((entry, idx) => (
                          <li key={idx}>
                            <div className="medication-instruction-content">
                              <strong>{entry.name}</strong>
                              <p className="clinical-prose">{entry.instructions}</p>
                            </div>
                            <div className="group">
                              <button
                                type="button"
                                className="btn btn--subtle small-button"
                                onClick={() => openInstructionModal(idx)}
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                className="btn btn--subtle small-button"
                                onClick={() => {
                                  setMedicationInstructions((prev) =>
                                    prev.filter((_, i) => i !== idx),
                                  );
                                  setDirty(true);
                                  setStatus("idle");
                                }}
                              >
                                Quitar
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  {!isEditing && canWriteMeasurements && (
                    <section
                      className="clinical-draft-section"
                      aria-labelledby="draft-measurements-title"
                    >
                      <div className="clinical-history-head">
                        <h3 id="draft-measurements-title">Mediciones de la atención</h3>
                        <button
                          type="button"
                          className="btn small-button"
                          onClick={openMeasurementModal}
                        >
                          <Plus size={14} aria-hidden="true" />
                          Añadir medición
                        </button>
                      </div>
                      {draftMeasurements.length > 0 && (
                        <>
                          <ol className="clinical-draft-measurements">
                            {draftMeasurements.map((m, idx) => {
                              const def = MEASUREMENT_DEFINITIONS[m.kind];
                              return (
                                <li key={idx}>
                                  <div>
                                    <strong>
                                      {def.label} · {formatMeasurementReading(m)} {def.displayUnit}
                                    </strong>
                                    <p className="small muted">
                                      {formatClinicalKnownDate(m.measuredAtIso, zone)}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    className="btn btn--subtle small-button"
                                    onClick={() =>
                                      setDraftMeasurements((prev) =>
                                        prev.filter((_, i) => i !== idx),
                                      )
                                    }
                                  >
                                    <Trash size={14} aria-hidden="true" />
                                    Quitar
                                  </button>
                                </li>
                              );
                            })}
                          </ol>
                          <p className="small muted">Se guardan al registrar la atención.</p>
                        </>
                      )}
                    </section>
                  )}
                </>
              ) : key === "notes" ? (
                <>
                  {!isEditing && encounters.length > 0 && (
                    <label className="field">
                      <span>
                        Atención vinculada <small>(opcional)</small>
                      </span>
                      <Select
                        name="encounterId"
                        value={value("encounterId")}
                        onChange={(e) => set("encounterId", e.target.value)}
                      >
                        <option value="">Sin vincular</option>
                        {encounters
                          .map((r) => api.visibleClinical(r))
                          .filter(
                            (e): e is api.EncounterState =>
                              e !== null && e.recordStatus !== "entered-in-error",
                          )
                          .map((enc) => (
                            <option key={enc.encounterId} value={enc.encounterId}>
                              {formatClinicalKnownDate(enc.occurredAt, zone)} ·{" "}
                              {enc.reason || "Atención clínica"}
                            </option>
                          ))}
                      </Select>
                    </label>
                  )}

                  <label className="field">
                    <span>Nota clínica</span>
                    <textarea
                      name="body"
                      rows={5}
                      maxLength={3000}
                      value={value("body")}
                      onChange={(e) => set("body", e.target.value)}
                      required
                    />
                  </label>
                </>
              ) : (
                <LegacyFields section={key} value={value} set={set} />
              )}

              {isEditing && (key === "encounters" || key === "notes") && (
                <label className="field">
                  <span>Motivo de la corrección</span>
                  <textarea
                    name="correctionReason"
                    rows={2}
                    maxLength={240}
                    value={value("correctionReason")}
                    onChange={(e) => set("correctionReason", e.target.value)}
                    required
                  />
                </label>
              )}

              {status === "error" && (
                <p className="notice" role="alert">
                  {error}
                </p>
              )}
              {status === "saving" && <p role="status">Guardando localmente…</p>}

              <div className="form-actions clinical-editor-actions">
                <Link
                  className="btn"
                  to={`/paciente/${patientId}/clinica?seccion=${key}`}
                >
                  Volver
                </Link>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={status === "saving"}
                >
                  {isEditing && (key === "encounters" || key === "notes")
                    ? "Revisar cambios"
                    : key === "notes"
                      ? "Guardar nota"
                      : key === "encounters"
                        ? "Guardar atención"
                        : "Guardar"}
                </button>
              </div>
            </form>
          </section>

          <aside className="clinical-context card" aria-label="Contexto clínico">
            <h2>Contexto clínico</h2>

            {canReadChartSection(permissions, "allergies") && (
              <section className="clinical-context-group">
                <h3>Alergias activas</h3>
                {activeAllergies.length === 0 ? (
                  <p className="small muted">Sin registros disponibles.</p>
                ) : (
                  <ul>
                    {activeAllergies.map((row) => {
                      const item = api.visibleClinical(row);
                      if (!item) return null;
                      return (
                        <li key={item.allergyId}>
                          <div className="clinical-risk-name">
                            <strong>{item.substance}</strong>
                            <span
                              className="badge"
                              data-tone={
                                item.verificationStatus === "confirmed" ? "neutral" : "amber"
                              }
                            >
                              {ALLERGY_VERIFICATION_STATUS_LABELS[item.verificationStatus]}
                            </span>
                          </div>
                          {item.reactionDescription && (
                            <p className="small muted">{item.reactionDescription}</p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}

            {canReadChartSection(permissions, "conditions") && (
              <section className="clinical-context-group">
                <h3>Condiciones activas</h3>
                {activeConditions.length === 0 ? (
                  <p className="small muted">Sin registros disponibles.</p>
                ) : (
                  <ul>
                    {activeConditions.map((row) => {
                      const item = api.visibleClinical(row);
                      if (!item) return null;
                      return (
                        <li key={item.conditionId}>
                          <div className="clinical-risk-name">
                            <strong>{item.name}</strong>
                            <span
                              className="badge"
                              data-tone={
                                item.verificationStatus === "confirmed" ? "neutral" : "amber"
                              }
                            >
                              {CONDITION_VERIFICATION_STATUS_LABELS[item.verificationStatus]}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}

            <section className="clinical-context-group">
              <h3>Última atención</h3>
              {!canReadChartSection(permissions, "encounters") ? (
                <p className="small muted">Acceso restringido.</p>
              ) : latestEncounter ? (
                <>
                  <p>
                    <strong>{latestEncounter.reason || "Atención clínica"}</strong>
                  </p>
                  <time className="small muted" dateTime={latestEncounter.occurredAt}>
                    {formatClinicalKnownDate(latestEncounter.occurredAt, zone)}
                  </time>
                  <details className="clinical-prior">
                    <summary>Consultar registro anterior</summary>
                    <dl className="clinical-entry-fields">
                      {latestEncounter.findings && (
                        <div>
                          <dt>Hallazgos</dt>
                          <dd>{latestEncounter.findings}</dd>
                        </div>
                      )}
                      {latestEncounter.assessment && (
                        <div>
                          <dt>Valoración</dt>
                          <dd>{latestEncounter.assessment}</dd>
                        </div>
                      )}
                      {latestEncounter.indications && (
                        <div>
                          <dt>Indicaciones</dt>
                          <dd>{latestEncounter.indications}</dd>
                        </div>
                      )}
                    </dl>
                  </details>
                </>
              ) : (
                <p className="small muted">Sin atenciones registradas.</p>
              )}
            </section>

            {canReadChartSection(permissions, "measurements") && (
              <section className="clinical-context-group">
                <h3>Mediciones recientes</h3>
                {measurementsSummary.length === 0 ? (
                  <p className="small muted">Sin mediciones registradas.</p>
                ) : (
                  <dl className="clinical-measurements">
                    {measurementsSummary.map((m) => {
                      const def = MEASUREMENT_DEFINITIONS[m.kind];
                      const reading = formatMeasurementReading(m);
                      if (!reading) return null;
                      return (
                        <div key={m.measurementId}>
                          <dt>{def.label}</dt>
                          <dd>
                            <strong className="tabular">
                              {reading} <span className="small">{def.displayUnit}</span>
                            </strong>
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                )}
              </section>
            )}
          </aside>
        </div>
      )}

      <Modal
        open={instructionModalOpen}
        onClose={() => setInstructionModalOpen(false)}
        title={
          instructionEditIndex !== null
            ? "Editar indicación"
            : "Añadir indicación de medicación"
        }
      >
        <form className="fields" onSubmit={saveDraftInstruction}>
          <div className="clinical-editor-visit">
            <strong>{patientName}</strong>
            {identityLine && <span className="small muted">{identityLine}</span>}
          </div>
          <label className="field">
            <span>Medicamento</span>
            <input
              type="text"
              maxLength={180}
              value={instructionDrugName}
              onChange={(e) => setInstructionDrugName(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Indicación</span>
            <textarea
              rows={3}
              maxLength={1500}
              value={instructionBody}
              onChange={(e) => setInstructionBody(e.target.value)}
              required
            />
          </label>
          <p className="small muted">
            Incluye dosis, vía, frecuencia o duración según corresponda.
          </p>
          {instructionError && (
            <p className="field-error small" role="alert">
              {instructionError}
            </p>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="btn"
              onClick={() => setInstructionModalOpen(false)}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary">
              {instructionEditIndex !== null ? "Guardar cambios" : "Añadir a la atención"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={measureModalOpen}
        onClose={() => setMeasureModalOpen(false)}
        title="Añadir medición"
      >
        <form className="fields" onSubmit={addDraftMeasurement}>
          <label className="field">
            <span>Tipo de medición</span>
            <Select
              value={measureKind}
              onChange={(e) => {
                setMeasureKind(e.target.value as MeasurementKind);
                setMeasureError(null);
              }}
            >
              {(Object.entries(MEASUREMENT_DEFINITIONS) as [MeasurementKind, typeof MEASUREMENT_DEFINITIONS[MeasurementKind]][]).map(
                ([k, def]) => (
                  <option key={k} value={k}>
                    {def.label}
                  </option>
                ),
              )}
            </Select>
          </label>

          {MEASUREMENT_DEFINITIONS[measureKind].paired ? (
            <>
              <div className="field-pair">
                <label className="field">
                  <span>Sistólica (mmHg)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={measureSystolic}
                    onChange={(e) => setMeasureSystolic(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Diastólica (mmHg)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={measureDiastolic}
                    onChange={(e) => setMeasureDiastolic(e.target.value)}
                  />
                </label>
              </div>
              <p className="small muted">Registra al menos uno de los dos valores.</p>
            </>
          ) : (
            <label className="field">
              <span>Valor ({MEASUREMENT_DEFINITIONS[measureKind].displayUnit})</span>
              <input
                type="text"
                inputMode="decimal"
                value={measureValue}
                onChange={(e) => setMeasureValue(e.target.value)}
                required
              />
            </label>
          )}

          <div className="field">
            <label htmlFor={`${editorBaseId}-measure-time`}>Fecha y hora de la toma</label>
            <DatePicker
              id={`${editorBaseId}-measure-time`}
              mode="datetime"
              timeZone={zone}
              value={measureLocalTime}
              onChange={setMeasureLocalTime}
              required
            />
          </div>

          {measureError && (
            <p className="field-error small" role="alert">
              {measureError}
            </p>
          )}

          <div className="form-actions">
            <button
              type="button"
              className="btn"
              onClick={() => setMeasureModalOpen(false)}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary">
              Añadir a la atención
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={reviewModalOpen}
        onClose={() => {
          if (status !== "saving") setReviewModalOpen(false);
        }}
        title="Revisar corrección"
      >
        <div className="clinical-correction-review">
          <div className="clinical-editor-visit">
            <strong>{patientName}</strong>
            {identityLine && <span className="small muted">{identityLine}</span>}
          </div>
          <dl className="clinical-entry-fields">
            <div>
              <dt>Motivo de la corrección</dt>
              <dd>{value("correctionReason")}</dd>
            </div>
          </dl>
          {correctionDiff.map((item) => (
            <section key={item.key}>
              <h3>{item.label}</h3>
              <dl className="clinical-change-pair">
                <div>
                  <dt>Antes</dt>
                  <dd>{item.before}</dd>
                </div>
                <div>
                  <dt>Después</dt>
                  <dd>{item.after}</dd>
                </div>
              </dl>
            </section>
          ))}
          <div className="form-actions">
            <button
              type="button"
              className="btn"
              disabled={status === "saving"}
              onClick={() => setReviewModalOpen(false)}
            >
              Volver a corregir
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={status === "saving"}
              onClick={() => void commitCorrection()}
            >
              {status === "saving" ? "Guardando…" : "Guardar corrección"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={blocker.state === "blocked"}
        onClose={() => blocker.reset?.()}
        title="¿Descartar cambios?"
        alert
        initialFocusRef={discardCancelBtnRef}
      >
        <div className="fields">
          <p className="muted">Los cambios de este registro se perderán.</p>
          <div className="form-actions">
            <button
              ref={discardCancelBtnRef}
              type="button"
              className="btn"
              onClick={() => blocker.reset?.()}
            >
              Seguir editando
            </button>
            <button
              type="button"
              className="btn btn--danger"
              onClick={() => blocker.proceed?.()}
            >
              Descartar cambios
            </button>
          </div>
        </div>
      </Modal>
    </article>
  );
}

function LegacyFields({
  section,
  value,
  set,
}: {
  section: ClinicalSectionKey;
  value: (name: string, fallback?: string) => string;
  set: (name: string, value: string) => void;
}) {
  const legacyId = useId();
  return (
    <>
      {section === "clinicalProfile" && (
        <>
          <LegacySelect
            label="Sexo"
            name="sexAtBirth"
            value={value}
            set={set}
            options={["", "male", "female", "other", "unknown"]}
          />
          <LegacySelect
            label="Fuente"
            name="sourceType"
            value={value}
            set={set}
            options={["", "patient", "professional", "external_document", "unknown"]}
          />
        </>
      )}
      {section === "conditions" && (
        <>
          <LegacyField label="Nombre" name="name" value={value} set={set} required />
          <div className="field">
            <label htmlFor={`${legacyId}-onset-date`}>Inicio conocido</label>
            <DatePicker
              id={`${legacyId}-onset-date`}
              timeZone="America/Caracas"
              value={value("onsetDate")}
              onChange={(next) => set("onsetDate", next)}
            />
          </div>
        </>
      )}
      {section === "allergies" && (
        <>
          <LegacyField label="Sustancia" name="substance" value={value} set={set} required />
          <LegacyField label="Reacción" name="reactionDescription" value={value} set={set} />
          <LegacySelect
            label="Tipo"
            name="type"
            value={value}
            set={set}
            options={["allergy", "intolerance", "unknown"]}
          />
        </>
      )}
      {section === "antecedents" && (
        <>
          <LegacySelect
            label="Categoría"
            name="category"
            value={value}
            set={set}
            options={["personal", "family", "other"]}
          />
          <LegacyArea label="Relato" name="content" value={value} set={set} />
          <LegacyField
            label="Persona relacionada (obligatoria si es familiar)"
            name="relatedPersonDescription"
            value={value}
            set={set}
          />
        </>
      )}
      {section === "measurements" && (
        <>
          <LegacySelect
            label="Tipo"
            name="kind"
            value={value}
            set={set}
            options={["weight", "temperature", "oxygen_saturation", "heart_rate", "blood_pressure"]}
          />
          <LegacyField label="Valor" name="value" value={value} set={set} />
          <LegacyField label="Unidad fija" name="unit" value={value} set={set} required />
          <LegacyField label="Medido en (RFC 3339)" name="measuredAt" value={value} set={set} />
          <LegacyField label="Sistólica" name="systolicValue" value={value} set={set} />
          <LegacyField label="Diastólica" name="diastolicValue" value={value} set={set} />
        </>
      )}
      {section === "immunizations" && (
        <>
          <LegacyField label="Vacuna" name="vaccineName" value={value} set={set} required />
          <div className="field">
            <label htmlFor={`${legacyId}-occurrence-date`}>Fecha conocida</label>
            <DatePicker
              id={`${legacyId}-occurrence-date`}
              timeZone="America/Caracas"
              value={value("occurrenceDate")}
              onChange={(next) => set("occurrenceDate", next)}
              required
            />
          </div>
          <LegacySelect
            label="Registro"
            name="recordKind"
            value={value}
            set={set}
            options={["administered_here", "reported", "unknown"]}
          />
        </>
      )}
    </>
  );
}

function LegacyField({
  label,
  name,
  value,
  set,
  required = false,
}: {
  label: string;
  name: string;
  value: (n: string, f?: string) => string;
  set: (n: string, v: string) => void;
  required?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        name={name}
        value={value(name)}
        onChange={(e) => set(name, e.target.value)}
        required={required}
      />
    </label>
  );
}

function LegacyArea({
  label,
  name,
  value,
  set,
}: {
  label: string;
  name: string;
  value: (n: string, f?: string) => string;
  set: (n: string, v: string) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <textarea
        name={name}
        value={value(name)}
        onChange={(e) => set(name, e.target.value)}
        required
        rows={5}
      />
    </label>
  );
}

function LegacySelect({
  label,
  name,
  value,
  set,
  options,
}: {
  label: string;
  name: string;
  value: (n: string, f?: string) => string;
  set: (n: string, v: string) => void;
  options: string[];
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <Select
        name={name}
        value={value(name, options[0])}
        onChange={(e) => set(name, e.target.value)}
      >
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt || "No registrado"}
          </option>
        ))}
      </Select>
    </label>
  );
}

async function createLegacy(
  section: ClinicalSectionKey,
  patientId: string,
  v: (n: string, f?: string) => string,
) {
  const source = (v("sourceType") || "unknown") as never;
  if (section === "conditions") {
    return api.createCondition({
      patientId,
      name: v("name"),
      clinicalStatus: "active",
      verificationStatus: "unconfirmed",
      sourceType: source,
      onsetDate: v("onsetDate") || null,
      abatementDate: null,
    });
  }
  if (section === "allergies") {
    return api.createAllergy({
      patientId,
      substance: v("substance"),
      kind: v("type", "unknown"),
      reactionDescription: v("reactionDescription") || null,
      clinicalStatus: "active",
      verificationStatus: "unconfirmed",
      sourceType: source,
      onsetDate: null,
      lastOccurrenceDate: null,
    });
  }
  if (section === "antecedents") {
    return api.createAntecedent({
      patientId,
      category: v("category", "personal"),
      content: v("content"),
      encounter: null,
      relatedPersonDescription: v("relatedPersonDescription") || null,
      occurrenceDate: null,
      sourceType: source,
      capturedAtLocal: null,
    });
  }
  if (section === "measurements") {
    return api.recordMeasurement({
      patientId,
      encounter: null,
      kind: v("kind", "weight"),
      measuredAt: v("measuredAt") || null,
      capturedAtLocal: null,
      method: null,
      bodySite: null,
      value: v("value") ? Number(v("value")) : null,
      systolicValue: v("systolicValue") ? Number(v("systolicValue")) : null,
      diastolicValue: v("diastolicValue") ? Number(v("diastolicValue")) : null,
      unit: v("unit"),
    });
  }
  if (section === "immunizations") {
    return api.recordImmunization({
      patientId,
      vaccineName: v("vaccineName"),
      occurrenceDate: v("occurrenceDate"),
      encounter: null,
      recordKind: v("recordKind", "reported"),
      sourceType: source,
      productName: null,
      doseDescription: null,
      lotNumber: null,
      route: null,
      bodySite: null,
      locationText: null,
      administratorName: null,
      capturedAtLocal: null,
    });
  }
}

async function updateLegacy(
  section: ClinicalSectionKey,
  id: string,
  base: api.EditBase,
  v: (n: string, f?: string) => string,
) {
  const patch: Record<string, unknown> = {};
  for (const name of [
    "name",
    "onsetDate",
    "substance",
    "reactionDescription",
    "content",
    "relatedPersonDescription",
    "value",
    "systolicValue",
    "diastolicValue",
    "vaccineName",
    "occurrenceDate",
  ]) {
    const current = v(name);
    if (current) {
      patch[name] = ["value", "systolicValue", "diastolicValue"].includes(name)
        ? Number(current)
        : current;
    }
  }
  if (section === "conditions") return api.updateCondition(id, base, patch);
  if (section === "allergies") return api.updateAllergy(id, base, patch);
  if (section === "antecedents") return api.updateAntecedent(id, base, patch);
  if (section === "measurements") return api.correctMeasurement(id, base, patch);
  if (section === "immunizations") return api.updateImmunization(id, base, patch);
}
