import { FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { useBlocker, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CircleNotch, Lock } from "@phosphor-icons/react";
import { getAccountView } from "../../shared/api/account";
import {
  getAppointment,
  getBookingContext,
  listAppointments,
  visibleOf as visibleAppointmentOf,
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
import { ClinicalEditorActions, ClinicalEditorPatientBar } from "./ClinicalEditorActions";
import { ClinicalEditorContextSidebar } from "./ClinicalEditorContextSidebar";
import {
  ClinicalEditorEncounterFields,
  type DraftMeasurementItem,
} from "./ClinicalEditorEncounterFields";
import {
  createLegacyClinicalRecord,
  LegacyFields,
  updateLegacyClinicalRecord,
} from "./ClinicalEditorLegacyFields";
import { ClinicalEditorModals } from "./ClinicalEditorModals";
import { appointmentListWindow, civilToday } from "../appointments/presentation";
import { clinicalErrorMessage, sectionLabels, type ClinicalSectionKey } from "./presentation";
import {
  activeAllergiesOf,
  activeConditionsOf,
  baseOfClinical,
  canReadChartSection,
  canWriteChartSection,
  clinicalIdentityLine,
  formatClinicalKnownDate,
  isAdolescentMedicineModuleEnabled,
  isPediatricsModuleEnabled,
  SOURCE_TYPE_LABELS,
} from "./record-helpers";
import {
  buildCorrectionDiff,
  eligibleAppointmentsForEncounter,
  encounterLinkFromRow,
  fromLocalDateTimeInput,
  toLocalDateTimeInput,
  validateMeasurementDraft,
  type CorrectionDiffItem,
  type MeasurementKind,
} from "./visit-helpers";
import Select from "../../components/primitives/Select";

type DraftMeasurement = DraftMeasurementItem;

/** T22 · Editor clínico Open Design (atenciones, notas, mediciones en borrador, revisión de correcciones y contexto lateral). */
export default function ClinicalEditorPage() {
  const { patientId = "", section = "encounters", entityId } = useParams();
  const key = section as ClinicalSectionKey;
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialRow = (location.state as { row?: api.EntityView<Record<string, unknown>> } | null)?.row ?? null;

  const [zone, setZone] = useState("UTC");
  const [canMarkConfidential, setCanMarkConfidential] = useState(false);
  const [pediatricsModuleActive, setPediatricsModuleActive] = useState(false);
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

    const citaParam = searchParams.get("cita");
    Promise.all([
      getAccountView().catch(() => null),
      getPatient(patientId).catch(() => null),
      listPatientIdentifiers(patientId).catch(() => []),
      api.getClinicalAccess().catch(() => null),
      getBookingContext().catch(() => null),
      listAppointments({ ...appointmentListWindow(), patientId, page: 1, shows: 200 }).catch(() => ({ items: [] })),
    ]).then(async ([accountRes, patientRes, idsRes, accessRes, bookingRes, apptsRes]) => {
      if (cancelled) return;
      const activeZone = accountRes?.account?.timeZone ?? "UTC";
      setZone(activeZone);
      setCanMarkConfidential(
        accountRes?.viewerRole === "owner" &&
          isAdolescentMedicineModuleEnabled(accountRes?.account?.enabledSpecialtyModules),
      );
      setPediatricsModuleActive(
        isPediatricsModuleEnabled(accountRes?.account?.enabledSpecialtyModules),
      );
      if (patientRes) setPatientProfile(visiblePatientOf(patientRes));
      setIdentifiers(
        idsRes
          .map((r) => visiblePatientOf(r))
          .filter((d): d is IdentifierState => d !== null && d.verificationStatus !== "invalidated"),
      );
      const perms = accessRes?.clinicalPermissions ?? null;
      setPermissions(perms);
      setBookingContext(bookingRes);
      let loadedAppts = apptsRes.items;
      if (citaParam && !loadedAppts.some((r) => visibleAppointmentOf(r)?.appointmentId === citaParam)) {
        const directAppt = await getAppointment(citaParam).catch(() => null);
        if (cancelled) return;
        if (directAppt && visibleAppointmentOf(directAppt)?.patientId === patientId) {
          loadedAppts = [directAppt, ...loadedAppts];
        }
      }
      setAppointments(loadedAppts);

      if (perms) {
        const tasks: Promise<void>[] = [];
        if (canReadChartSection(perms, "encounters")) {
          tasks.push(
            api.listEncounters(patientId).then((r) => {
              if (cancelled) return;
              const typed = r as api.EntityView<api.EncounterState>[];
              setEncounters(typed);
              if (key === "encounters" && !entityId && citaParam) {
                const matched = typed.map((row) => api.visibleClinical(row)).find((enc) => enc !== null && enc.recordStatus === "valid" && enc.appointmentId === citaParam);
                if (matched) navigate(`/paciente/${patientId}/clinica/encounters/${matched.encounterId}/editar`, { replace: true });
              }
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
        if (
          citaId &&
          !entityId &&
          loadedAppts.some((row) => visibleAppointmentOf(row)?.appointmentId === citaId)
        ) {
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
          encounterKind: value("encounterKind").trim(),
          iceIdeas: value("iceIdeas").trim(),
          iceConcerns: value("iceConcerns").trim(),
          iceExpectations: value("iceExpectations").trim(),
          whyNowNote: value("whyNowNote").trim(),
          socratesSummary: value("socratesSummary").trim(),
          isAdolescentConfidential: value("isAdolescentConfidential") === "true" ? "true" : "false",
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
          encounterKind: current.encounterKind ? String(current.encounterKind) : "",
          iceIdeas: current.iceIdeas ? String(current.iceIdeas) : "",
          iceConcerns: current.iceConcerns ? String(current.iceConcerns) : "",
          iceExpectations: current.iceExpectations ? String(current.iceExpectations) : "",
          whyNowNote: current.whyNowNote ? String(current.whyNowNote) : "",
          socratesSummary: current.socratesSummary ? String(current.socratesSummary) : "",
          isAdolescentConfidential: current.isAdolescentConfidential ? "true" : "false",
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
          { key: "encounterKind", label: "Tipo de atención" },
          { key: "iceIdeas", label: "Ideas (ICE)" },
          { key: "iceConcerns", label: "Preocupaciones (ICE)" },
          { key: "iceExpectations", label: "Expectativas (ICE)" },
          { key: "whyNowNote", label: "¿Por qué hoy?" },
          { key: "socratesSummary", label: "Resumen SOCRATES" },
          { key: "isAdolescentConfidential", label: "Confidencial LOPNNA" },
        ]);
        if (diff.length === 0) {
          setStatus("error");
          setError("Cambia al menos un dato del registro antes de continuar.");
          return;
        }
        const patch: Record<string, unknown> = { correctionReason };
        for (const item of diff) {
          if (item.key === "generalIndications" || item.key === "medicationInstructions") continue;
          if (item.key === "isAdolescentConfidential") {
            patch.isAdolescentConfidential = nextMap.isAdolescentConfidential === "true";
          } else if (item.key === "encounterKind") {
            patch.encounterKind = nextMap.encounterKind || "general";
          } else {
            patch[item.key] = nextMap[item.key] || null;
          }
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
            encounterKind: (value("encounterKind") || "general") as api.EncounterKind,
            iceIdeas: value("iceIdeas").trim() || null,
            iceConcerns: value("iceConcerns").trim() || null,
            iceExpectations: value("iceExpectations").trim() || null,
            whyNowNote: value("whyNowNote").trim() || null,
            socratesSummary: value("socratesSummary").trim() || null,
            ...(canMarkConfidential && value("isAdolescentConfidential") === "true"
              ? { isAdolescentConfidential: true }
              : {}),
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
        const origConf = current.isAdolescentConfidential ? "true" : "false";
        const nextConf = value("isAdolescentConfidential") === "true" ? "true" : "false";
        const diff = buildCorrectionDiff(
          { body: origBody, isAdolescentConfidential: origConf },
          { body: noteBody, isAdolescentConfidential: nextConf },
          [
            { key: "body", label: "Nota clínica" },
            { key: "isAdolescentConfidential", label: "Confidencial LOPNNA" },
          ],
        );
        if (diff.length === 0) {
          setStatus("error");
          setError("Cambia al menos un dato del registro antes de continuar.");
          return;
        }
        const notePatch: Record<string, unknown> = { correctionReason };
        if (noteBody !== origBody) notePatch.body = noteBody;
        if (nextConf !== origConf) notePatch.isAdolescentConfidential = nextConf === "true";
        setCorrectionDiff(diff);
        setPendingPatch(notePatch);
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
          ...(canMarkConfidential && value("isAdolescentConfidential") === "true"
            ? { isAdolescentConfidential: true }
            : {}),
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
            sex: (value("sexAtBirth") || null) as api.SexAtBirth | null,
            source: (value("sourceType") || null) as api.SourceType | null,
            asOf: civilToday(zone),
          },
          base,
        );
      } else if (!current) {
        await createLegacyClinicalRecord(key, patientId, value);
      } else if (entityId && base) {
        await updateLegacyClinicalRecord(key, entityId, base, value);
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

  const linkedApptId =
    key === "encounters"
      ? String(current?.appointmentId ?? values.appointmentId ?? searchParams.get("cita") ?? "").trim()
      : "";
  const canCheckoutAppt = Boolean(
    key === "encounters" &&
      permissions &&
      canWriteChartSection(permissions, "encounters") &&
      current?.recordStatus !== "entered-in-error",
  );

  return (
    <article className="patient-profile" aria-labelledby="clinical-editor-title">
      <ClinicalEditorPatientBar
        patientId={patientId}
        patientName={patientName}
        identityLine={identityLine}
        sectionKey={key}
      />

      {loading ? (
        <div className="state-block" role="status">
          <CircleNotch size={24} className="spin" aria-hidden="true" />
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
                  <ClinicalEditorEncounterFields
                    editorBaseId={editorBaseId}
                    zone={zone}
                    isEditing={isEditing}
                    current={current}
                    defaultOccurredLocal={defaultOccurredLocal}
                    activeProfessionals={activeProfessionals}
                    eligibleVisits={eligibleVisits}
                    medicationInstructions={medicationInstructions}
                    canWriteMeasurements={canWriteMeasurements}
                    pediatricsModuleActive={pediatricsModuleActive}
                    draftMeasurements={draftMeasurements}
                    value={value}
                    set={set}
                    onOpenInstructionModal={openInstructionModal}
                    onRemoveInstruction={(idx) => {
                      setMedicationInstructions((prev) => prev.filter((_, i) => i !== idx));
                      setDirty(true);
                      setStatus("idle");
                    }}
                    onOpenMeasurementModal={openMeasurementModal}
                    onRemoveMeasurement={(idx) =>
                      setDraftMeasurements((prev) => prev.filter((_, i) => i !== idx))
                    }
                  />
                  {(canMarkConfidential || Boolean(current?.isAdolescentConfidential)) && (
                    <div className="notice small" role="status">
                      <label className="checkbox-field">
                        <input
                          type="checkbox"
                          checked={value("isAdolescentConfidential") === "true"}
                          disabled={!canMarkConfidential}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            set("isAdolescentConfidential", checked ? "true" : "false");
                            if (!checked && encounters.some((r) => { const v = api.visibleClinical(r); return v?.encounterId === value("encounterId") && v.isAdolescentConfidential; })) set("encounterId", "");
                          }}
                        />
                        <span>
                          <Lock size={14} aria-hidden="true" /> Atención confidencial adolescente (LOPNNA) — oculta a asistentes
                        </span>
                      </label>
                    </div>
                  )}
                </>
              ) : key === "notes" ? (
                <>
                  {!isEditing && encounters.length > 0 && (
                    <label className="field">
                      <span>Atención vinculada <small>(opcional)</small></span>
                      <Select name="encounterId" value={value("encounterId")} onChange={(e) => set("encounterId", e.target.value)}>
                        <option value="">Sin vincular</option>
                        {encounters
                          .map((r) => api.visibleClinical(r))
                          .filter((e): e is api.EncounterState => e !== null && e.recordStatus !== "entered-in-error" && (!e.isAdolescentConfidential || (canMarkConfidential && value("isAdolescentConfidential") === "true")))
                          .map((enc) => (
                            <option key={enc.encounterId} value={enc.encounterId}>
                              {formatClinicalKnownDate(enc.occurredAt, zone)} · {enc.reason || "Atención clínica"}
                            </option>
                          ))}
                      </Select>
                    </label>
                  )}
                  <label className="field">
                    <span>Nota clínica</span>
                    <textarea name="body" rows={5} maxLength={3000} value={value("body")} onChange={(e) => set("body", e.target.value)} required />
                  </label>
                  {(canMarkConfidential || Boolean(current?.isAdolescentConfidential)) && (
                    <div className="notice small" role="status">
                      <label className="checkbox-field">
                        <input
                          type="checkbox"
                          checked={value("isAdolescentConfidential") === "true"}
                          disabled={!canMarkConfidential}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            set("isAdolescentConfidential", checked ? "true" : "false");
                            if (!checked && encounters.some((r) => { const v = api.visibleClinical(r); return v?.encounterId === value("encounterId") && v.isAdolescentConfidential; })) set("encounterId", "");
                          }}
                        />
                        <span>
                          <Lock size={14} aria-hidden="true" /> Nota confidencial adolescente (LOPNNA) — visible solo para el titular
                        </span>
                      </label>
                    </div>
                  )}
                </>
              ) : (
                <LegacyFields section={key} value={value} set={set} zone={zone} />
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

              <ClinicalEditorActions
                patientId={patientId}
                sectionKey={key}
                isEditing={isEditing}
                dirty={dirty}
                status={status}
                busyRef={busyRef}
                linkedAppointmentId={linkedApptId}
                canCheckoutAppointment={canCheckoutAppt}
                onStatusChange={setStatus}
                onErrorChange={setError}
              />
            </form>
          </section>

          <ClinicalEditorContextSidebar
            permissions={permissions}
            activeAllergies={activeAllergies}
            activeConditions={activeConditions}
            latestEncounter={latestEncounter}
            measurementsSummary={measurementsSummary}
            zone={zone}
          />
        </div>
      )}

      <ClinicalEditorModals
        editorBaseId={editorBaseId}
        zone={zone}
        patientName={patientName}
        identityLine={identityLine}
        status={status}
        instructionModalOpen={instructionModalOpen}
        instructionEditIndex={instructionEditIndex}
        instructionDrugName={instructionDrugName}
        instructionBody={instructionBody}
        instructionError={instructionError}
        setInstructionModalOpen={setInstructionModalOpen}
        setInstructionDrugName={setInstructionDrugName}
        setInstructionBody={setInstructionBody}
        saveDraftInstruction={saveDraftInstruction}
        measureModalOpen={measureModalOpen}
        measureKind={measureKind}
        measureValue={measureValue}
        measureSystolic={measureSystolic}
        measureDiastolic={measureDiastolic}
        measureLocalTime={measureLocalTime}
        measureError={measureError}
        setMeasureModalOpen={setMeasureModalOpen}
        setMeasureKind={setMeasureKind}
        setMeasureValue={setMeasureValue}
        setMeasureSystolic={setMeasureSystolic}
        setMeasureDiastolic={setMeasureDiastolic}
        setMeasureLocalTime={setMeasureLocalTime}
        setMeasureError={setMeasureError}
        addDraftMeasurement={addDraftMeasurement}
        reviewModalOpen={reviewModalOpen}
        setReviewModalOpen={setReviewModalOpen}
        correctionReason={value("correctionReason")}
        correctionDiff={correctionDiff}
        commitCorrection={commitCorrection}
        blocker={blocker}
        discardCancelBtnRef={discardCancelBtnRef}
      />
    </article>
  );
}
