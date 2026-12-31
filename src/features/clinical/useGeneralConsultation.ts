import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getAccountView, type AccountView, type ProfessionalProfileView, type SpecialtyModule } from "../../shared/api/account";
import {
  getBookingContext,
  listAppointments,
  type AppointmentState,
  type BookingContext,
  type EntityRow as AppointmentRow,
} from "../../shared/api/appointments";
import * as api from "../../shared/api/clinical";
import { listClinicalDocuments, type ClinicalDocumentView } from "../../shared/api/clinical-documents";
import {
  getPatient,
  listPatientContacts,
  listPatientIdentifiers,
  visibleOf as visiblePatientOf,
  type IdentifierState,
  type ProfileState,
} from "../../shared/api/patients";
import { formatPatientDisplayName } from "../../shared/ui/format";
import type { SoapDraftOverrides } from "../../shared/api/ai";
import { showToast } from "../../shared/ui/toast";
import { appointmentListWindow, civilToday } from "../appointments/presentation";
import { useLinkedAppointmentCheckout } from "./useLinkedAppointmentCheckout";
import { relationshipKindLabel } from "../patients/presentation";
import { parseEncounterIndications, serializeEncounterIndications, type MedicationInstructionEntry } from "./care-helpers";
import { buildClinicalHeaderStripData } from "./ClinicalSafetyStrip";
import {
  addDaysIso,
  changedVitalsToRecord,
  createDefaultGeneralExamDraft,
  EMPTY_CONSULTATION_VITALS,
  formatGeneralPatientAge,
  formatTimeHhMm,
  generalExamDraftFromState,
  hasAnyGeneralExamFinding,
  isAdultPatientOn,
  isGeneralMedicineMode,
  preloadTodayVitals,
  shouldAutoExpandLevel2,
  validateConsultationVitals,
  type ConsultationVitalsDraft,
  type GeneralExamDraft,
  type PreloadedTodayVitals,
} from "./consultation-helpers";
import { civilDateInZone } from "./history-print-helpers";
import { canReadSection, clinicalErrorMessage } from "./presentation";
import {
  baseOfClinical,
  buildClinicalSafetySummary,
  canReadChartSection,
  canWriteChartSection,
  clinicalIdentityLine,
  isPediatricsModuleEnabled,
} from "./record-helpers";
import { validateSpecialtyRecordValues } from "./specialty-helpers";
import {
  eligibleAppointmentsForEncounter,
  fromLocalDateTimeInput,
  hasEncounterClinicalContent,
  toLocalDateTimeInput,
} from "./visit-helpers";

export interface UseGeneralConsultationOptions {
  patientId: string;
  initialEncounterId?: string | null;
  initialCitaParam?: string;
  active?: boolean;
  shouldSkipResetForEncounterId?: (encounterId: string) => boolean;
  onAfterCreate?: (encounterId: string, opts: { promoteUrl: boolean }) => void;
  onSaved?: (encounterId: string) => void | Promise<void>;
  onScheduleFollowUp?: (url: string) => void;
}

/**
 * Estado y casos de uso compartidos entre el wizard modal de consulta general
 * (`ClinicalGeneralConsultationModal`) y la ruta dedicada (`ClinicalConsultationWorkspace`).
 */
export function useGeneralConsultation({
  patientId,
  initialEncounterId = null,
  initialCitaParam = "",
  active = true,
  shouldSkipResetForEncounterId,
  onAfterCreate,
  onSaved,
  onScheduleFollowUp,
}: UseGeneralConsultationOptions) {
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [zone, setZone] = useState("UTC");
  const [viewerRole, setViewerRole] = useState<"owner" | "assistant">("assistant");
  const [account, setAccount] = useState<AccountView | null>(null);
  const [professional, setProfessional] = useState<ProfessionalProfileView | null>(null);
  const [enabledModules, setEnabledModules] = useState<SpecialtyModule[]>([]);
  const [patientProfile, setPatientProfile] = useState<ProfileState | null>(null);
  const [identifiers, setIdentifiers] = useState<IdentifierState[]>([]);
  const [legalGuardianSummary, setLegalGuardianSummary] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<api.ClinicalPermissions | null>(null);
  const [docPermissions, setDocPermissions] = useState<api.ClinicalDocumentPermissions | null>(null);
  const [bookingContext, setBookingContext] = useState<BookingContext | null>(null);
  const [appointments, setAppointments] = useState<AppointmentRow<AppointmentState>[]>([]);
  const [allergies, setAllergies] = useState<api.EntityView<api.AllergyState>[]>([]);
  const [conditions, setConditions] = useState<api.EntityView<api.ConditionState>[]>([]);
  const [allergyReview, setAllergyReview] = useState<api.SectionReviewView | null>(null);
  const [conditionReview, setConditionReview] = useState<api.SectionReviewView | null>(null);
  const [clinicalProfile, setClinicalProfile] = useState<api.ClinicalProfileState | null>(null);
  const [measurementsSummary, setMeasurementsSummary] = useState<api.MeasurementState[]>([]);
  const [activeEncounterRow, setActiveEncounterRow] = useState<api.EntityView<api.EncounterState> | null>(null);
  const [activeEncounterId, setActiveEncounterId] = useState<string | null>(initialEncounterId ?? null);
  const [diagnoses, setDiagnoses] = useState<api.EntityView<api.EncounterDiagnosisState>[]>([]);
  const [addenda, setAddenda] = useState<api.EntityView<api.EncounterAddendumState>[]>([]);
  const [examRow, setExamRow] = useState<api.EntityView<api.GeneralPhysicalExamState> | null>(null);
  const [documents, setDocuments] = useState<ClinicalDocumentView[]>([]);
  const [generalTemplates, setGeneralTemplates] = useState<Array<api.SpecialtyTemplateState & { readOnly?: boolean }>>([]);
  const [templateValues, setTemplateValues] = useState<Record<string, Record<string, string>>>({});
  const [templateRecordsById, setTemplateRecordsById] = useState<Record<string, api.EntityView<api.SpecialtyRecordState>>>({});
  const [initialTemplateSnapshot, setInitialTemplateSnapshot] = useState<string>("{}");
  const [structuredMeds, setStructuredMeds] = useState<MedicationInstructionEntry[]>([]);

  // SOAP Nivel 1 / Nivel 2
  const [reason, setReason] = useState("");
  const [hpi, setHpi] = useState("");
  const [findings, setFindings] = useState("");
  const [assessment, setAssessment] = useState("");
  const [indications, setIndications] = useState("");
  const [reasonSourceType, setReasonSourceType] = useState<api.SourceType>("patient");
  const [appointmentId, setAppointmentId] = useState(initialCitaParam);
  const [occurredAtLocal, setOccurredAtLocal] = useState("");
  const [occurredAtTouched, setOccurredAtTouched] = useState(false);
  const [endedAtLocal, setEndedAtLocal] = useState("");
  const [iceIdeas, setIceIdeas] = useState("");
  const [iceConcerns, setIceConcerns] = useState("");
  const [iceExpectations, setIceExpectations] = useState("");
  const [whyNowNote, setWhyNowNote] = useState("");
  const [socratesSummary, setSocratesSummary] = useState("");

  // Vitales y Examen Físico Adulto
  const [vitalsDraft, setVitalsDraft] = useState<ConsultationVitalsDraft>(EMPTY_CONSULTATION_VITALS);
  const [vitalSources, setVitalSources] = useState<PreloadedTodayVitals["sources"]>({});
  const [examDraft, setExamDraft] = useState<GeneralExamDraft>(createDefaultGeneralExamDraft());
  const [initialExamSnapshot, setInitialExamSnapshot] = useState<string>("");

  const [dirty, setDirty] = useState(false);
  const [docsDirty, setDocsDirty] = useState(false);
  const dirtyRef = useRef(false);
  const savedExitRef = useRef(false);
  const docsDirtyRef = useRef(false);
  const loadGenRef = useRef(0);
  const savingRef = useRef(false);
  const inFlightSaveRef = useRef<Promise<string | null> | null>(null);
  const activeEncounterIdRef = useRef<string | null>(initialEncounterId ?? null);
  const activeEncounterRowRef = useRef<api.EntityView<api.EncounterState> | null>(null);
  const shouldSkipResetRef = useRef(shouldSkipResetForEncounterId);
  shouldSkipResetRef.current = shouldSkipResetForEncounterId;
  const onAfterCreateRef = useRef(onAfterCreate);
  onAfterCreateRef.current = onAfterCreate;
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const onScheduleFollowUpRef = useRef(onScheduleFollowUp);
  onScheduleFollowUpRef.current = onScheduleFollowUp;
  const initialCitaParamRef = useRef(initialCitaParam);
  initialCitaParamRef.current = initialCitaParam;
  docsDirtyRef.current = docsDirty;
  dirtyRef.current = dirty || docsDirty;

  const markDirty = useCallback(() => {
    setDirty(true);
    savedExitRef.current = false;
  }, []);

  const handleDocsDirtyChange = useCallback((next: boolean) => {
    docsDirtyRef.current = next;
    setDocsDirty(next);
    if (next) savedExitRef.current = false;
  }, []);

  const resetFormState = useCallback((defaultCita: string) => {
    activeEncounterIdRef.current = null;
    activeEncounterRowRef.current = null;
    setActiveEncounterId(null);
    setActiveEncounterRow(null);
    setDiagnoses([]);
    setAddenda([]);
    setExamRow(null);
    setDocuments([]);
    setTemplateValues({});
    setTemplateRecordsById({});
    setInitialTemplateSnapshot("{}");
    setStructuredMeds([]);
    setReason("");
    setHpi("");
    setFindings("");
    setAssessment("");
    setIndications("");
    setReasonSourceType("patient");
    setAppointmentId(defaultCita);
    setOccurredAtLocal("");
    setOccurredAtTouched(false);
    setEndedAtLocal("");
    setIceIdeas("");
    setIceConcerns("");
    setIceExpectations("");
    setWhyNowNote("");
    setSocratesSummary("");
    setVitalsDraft(EMPTY_CONSULTATION_VITALS);
    setVitalSources({});
    const blankExam = createDefaultGeneralExamDraft();
    setExamDraft(blankExam);
    setInitialExamSnapshot(JSON.stringify(blankExam));
    setSaveError(null);
    setDirty(false);
    docsDirtyRef.current = false;
    setDocsDirty(false);
    savedExitRef.current = false;
  }, []);

  const loadWorkspace = useCallback(async (opts?: { preserveForm?: boolean; encounterIdOverride?: string | null; refreshVitals?: boolean }) => {
    if (!patientId) return;
    const gen = ++loadGenRef.current;
    const stale = () => gen !== loadGenRef.current;
    if (!opts?.preserveForm) setLoading(true);
    setFatalError(null);
    try {
      const [accountRes, patientRes, idsRes, contactsRes, accessRes, bookingRes, apptsRes] = await Promise.all([
        getAccountView().catch(() => null),
        getPatient(patientId),
        listPatientIdentifiers(patientId).catch(() => []),
        listPatientContacts({ patientId, status: "active" }).catch(() => []),
        api.getClinicalAccess(),
        getBookingContext().catch(() => null),
        listAppointments({ ...appointmentListWindow(), patientId, page: 1, shows: 200 }).catch(() => ({ items: [] })),
      ]);
      if (stale()) return;

      const activeZone = accountRes?.account?.timeZone ?? "UTC";
      const modules = accountRes?.account?.enabledSpecialtyModules ?? [];
      setZone(activeZone);
      setViewerRole(accountRes?.viewerRole ?? "assistant");
      setAccount(accountRes?.account ?? null);
      setProfessional(accountRes?.professional ?? null);
      setEnabledModules(modules);
      setPatientProfile(visiblePatientOf(patientRes));
      setIdentifiers(idsRes.map((r) => visiblePatientOf(r)).filter((d): d is IdentifierState => d !== null && d.verificationStatus !== "invalidated"));
      const guardian = contactsRes.map((r) => visiblePatientOf(r)).find((rel) => rel?.relationship.status === "active" && rel.relationship.isResponsibleContact);
      setLegalGuardianSummary(guardian ? `${guardian.contactFullName} (${relationshipKindLabel[guardian.relationship.relationshipKind] ?? guardian.relationship.relationshipKind})` : null);

      const perms = accessRes.clinicalPermissions;
      const dPerms = accessRes.clinicalDocumentPermissions ?? null;
      setPermissions(perms);
      setDocPermissions(dPerms);
      setBookingContext(bookingRes);
      setAppointments(apptsRes.items);

      let targetEncounterId = opts?.encounterIdOverride !== undefined ? opts.encounterIdOverride : initialEncounterId ?? null;
      let resumedExistingFromCita = false;
      if (!targetEncounterId && initialCitaParamRef.current && canReadChartSection(perms, "encounters")) {
        const existingEncounters = (await api.listEncounters(patientId).catch(() => [])) as api.EntityView<api.EncounterState>[];
        const existingForCita = existingEncounters
          .map((row) => api.visibleClinical(row))
          .find((enc) => enc !== null && enc.recordStatus === "valid" && enc.appointmentId === initialCitaParamRef.current);
        if (stale()) return;
        if (existingForCita) {
          targetEncounterId = existingForCita.encounterId;
          resumedExistingFromCita = true;
        }
      }
      const todayIso = civilToday(activeZone);

      const [profRes, allergyRows, condRows, allergyRev, condRev, measRes, measViewRows, encRow, dxRows, addendaRows, examRows, docRows, tplRows, tplVersionRows, specRecords] = await Promise.all([
        canReadChartSection(perms, "clinicalProfile") ? api.getClinicalProfile(patientId, todayIso).catch(() => null) : Promise.resolve(null),
        canReadChartSection(perms, "allergies") ? api.listAllergies(patientId).catch(() => []) : Promise.resolve([]),
        canReadChartSection(perms, "conditions") ? api.listConditions(patientId).catch(() => []) : Promise.resolve([]),
        canReadChartSection(perms, "allergies") ? api.getSectionReview(patientId, "allergies").catch(() => null) : Promise.resolve(null),
        canReadChartSection(perms, "conditions") ? api.getSectionReview(patientId, "conditions").catch(() => null) : Promise.resolve(null),
        canReadChartSection(perms, "measurements") ? api.getMeasurementSummary(patientId).catch(() => []) : Promise.resolve([]),
        canReadChartSection(perms, "measurements") ? api.listMeasurementViews(patientId).catch(() => []) : Promise.resolve([]),
        targetEncounterId && canReadChartSection(perms, "encounters") ? api.getEncounter(patientId, targetEncounterId).catch(() => null) : Promise.resolve(null),
        targetEncounterId && canReadChartSection(perms, "encounters") ? api.listEncounterDiagnoses(patientId, targetEncounterId, false).catch(() => []) : Promise.resolve([]),
        targetEncounterId && canReadChartSection(perms, "encounters") ? api.listEncounterAddenda(patientId, targetEncounterId, false).catch(() => []) : Promise.resolve([]),
        canReadChartSection(perms, "encounters") ? api.listGeneralPhysicalExams(patientId, false).catch(() => []) : Promise.resolve([]),
        dPerms?.clinicalDocumentsRead === "granted" ? listClinicalDocuments({ patientId }).catch(() => []) : Promise.resolve([]),
        canReadChartSection(perms, "specialtyTemplates") ? api.listSpecialtyTemplates().catch(() => []) : Promise.resolve([]),
        canReadChartSection(perms, "specialtyTemplates") ? api.listSpecialtyTemplateVersions().catch(() => []) : Promise.resolve([]),
        targetEncounterId && canReadChartSection(perms, "specialtyTemplates") ? api.listSpecialtyRecords(patientId).catch(() => []) : Promise.resolve([]),
      ]);
      if (stale()) return;

      const typedEncRow = (encRow as api.EntityView<api.EncounterState> | null) ?? null;
      const typedMeas = measRes as api.MeasurementState[];
      const allValidMeas = (measViewRows as api.EntityView<api.MeasurementState>[])
        .map((r) => api.visibleClinical(r))
        .filter((m): m is api.MeasurementState => m !== null && m.recordStatus === "valid");
      setClinicalProfile((profRes as api.ClinicalProfileState | null) ?? null);
      setAllergies(allergyRows as api.EntityView<api.AllergyState>[]);
      setConditions(condRows as api.EntityView<api.ConditionState>[]);
      setAllergyReview(allergyRev);
      setConditionReview(condRev);
      setMeasurementsSummary(typedMeas);
      activeEncounterRowRef.current = typedEncRow;
      setActiveEncounterRow(typedEncRow);
      setDiagnoses(dxRows as api.EntityView<api.EncounterDiagnosisState>[]);
      setAddenda(addendaRows as api.EntityView<api.EncounterAddendumState>[]);
      setDocuments(docRows);

      const matchedExam = targetEncounterId
        ? (examRows as api.EntityView<api.GeneralPhysicalExamState>[]).find((r) => api.visibleClinical(r)?.encounterId === targetEncounterId) ?? null
        : null;
      setExamRow(matchedExam);

      // Resolver plantillas activas (modo GP) + versiones exactas de registros históricos (D31 / retiradas).
      const isGpNow = isGeneralMedicineMode(modules);
      const acceptedActiveGeneral = isGpNow
        ? (tplRows as api.EntityView<api.SpecialtyTemplateState>[])
            .map((r) => r.accepted?.state ?? null)
            .filter((t): t is api.SpecialtyTemplateState => t !== null && t.specialty === "general" && t.templateStatus === "active")
        : [];
      const allTplVersions = tplVersionRows as api.SpecialtyTemplateState[];
      const latestTplById = new Map<string, api.SpecialtyTemplateState>();
      for (const r of tplRows as api.EntityView<api.SpecialtyTemplateState>[]) {
        const s = r.accepted?.state ?? r.provisional?.state ?? null;
        if (s) latestTplById.set(s.templateId, s);
      }
      const resolveExactTpl = (tplId: string, version: number): api.SpecialtyTemplateState | null =>
        allTplVersions.find((v) => v.templateId === tplId && v.version === version) ??
        latestTplById.get(tplId) ??
        null;

      const recMap: Record<string, api.EntityView<api.SpecialtyRecordState>> = {};
      const resolvedGeneralById = new Map<string, api.SpecialtyTemplateState & { readOnly?: boolean }>();
      for (const tpl of acceptedActiveGeneral) {
        resolvedGeneralById.set(tpl.templateId, { ...tpl, readOnly: false });
      }
      if (targetEncounterId) {
        const sortedSpec = [...(specRecords as api.EntityView<api.SpecialtyRecordState>[])].sort((a, b) =>
          (api.visibleClinical(b)?.recordedAt ?? "").localeCompare(api.visibleClinical(a)?.recordedAt ?? ""),
        );
        for (const recRow of sortedSpec) {
          const rec = api.visibleClinical(recRow);
          if (!rec || rec.recordStatus !== "valid" || rec.encounterId !== targetEncounterId || recMap[rec.templateId]) continue;
          const exact = resolveExactTpl(rec.templateId, rec.templateVersion);
          if (!exact || exact.specialty !== "general") continue;
          recMap[rec.templateId] = recRow;
          resolvedGeneralById.set(rec.templateId, {
            ...exact,
            readOnly: !isGpNow || (latestTplById.get(rec.templateId)?.templateStatus ?? exact.templateStatus) !== "active",
          });
        }
      }
      setGeneralTemplates(Array.from(resolvedGeneralById.values()));
      setTemplateRecordsById(recMap);

      const encState = typedEncRow ? api.visibleClinical(typedEncRow) : null;
      const shouldPreloadToday = !encState || civilDateInZone(encState.occurredAt, activeZone) === todayIso;
      if (!opts?.preserveForm || opts.refreshVitals) {
        const encounterLinkedMeas = targetEncounterId
          ? allValidMeas
              .filter((m) => m.encounterId === targetEncounterId)
              .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))
          : [];
        const baseSources = shouldPreloadToday
          ? preloadTodayVitals(allValidMeas.length > 0 ? allValidMeas : typedMeas, todayIso, activeZone)
          : { draft: EMPTY_CONSULTATION_VITALS, sources: {} };
        const mergedDraft = { ...EMPTY_CONSULTATION_VITALS };
        const mergedSources: PreloadedTodayVitals["sources"] = { ...baseSources.sources };
        // Preserve latest measurement per kind and zone-local timestamp on past dates.
        for (const m of encounterLinkedMeas) {
          const timeLabel = formatTimeHhMm(m.measuredAt, activeZone);
          const measDate = civilDateInZone(m.measuredAt, activeZone);
          const dateLabel = measDate !== todayIso ? measDate : undefined;
          if (m.kind === "blood_pressure" && !mergedSources.blood_pressure && (m.systolicValue !== null || m.diastolicValue !== null)) {
            mergedSources.blood_pressure = {
              measurementId: m.measurementId, kind: m.kind, measuredAt: m.measuredAt, timeLabel, dateLabel,
              systolic: m.systolicValue !== null && m.systolicValue !== undefined ? String(m.systolicValue) : "",
              diastolic: m.diastolicValue !== null && m.diastolicValue !== undefined ? String(m.diastolicValue) : "",
            };
          } else if (m.kind === "heart_rate" && !mergedSources.heart_rate && m.value !== null) {
            mergedSources.heart_rate = { measurementId: m.measurementId, kind: m.kind, measuredAt: m.measuredAt, timeLabel, dateLabel, value: String(m.value) };
          } else if (m.kind === "respiratory_rate" && !mergedSources.respiratory_rate && m.value !== null) {
            mergedSources.respiratory_rate = { measurementId: m.measurementId, kind: m.kind, measuredAt: m.measuredAt, timeLabel, dateLabel, value: String(m.value) };
          } else if (m.kind === "temperature" && !mergedSources.temperature && m.value !== null) {
            mergedSources.temperature = { measurementId: m.measurementId, kind: m.kind, measuredAt: m.measuredAt, timeLabel, dateLabel, value: String(m.value) };
          } else if (m.kind === "oxygen_saturation" && !mergedSources.oxygen_saturation && m.value !== null) {
            mergedSources.oxygen_saturation = { measurementId: m.measurementId, kind: m.kind, measuredAt: m.measuredAt, timeLabel, dateLabel, value: String(m.value) };
          } else if (m.kind === "weight" && !mergedSources.weight && m.value !== null) {
            mergedSources.weight = { measurementId: m.measurementId, kind: m.kind, measuredAt: m.measuredAt, timeLabel, dateLabel, value: String(m.value) };
          } else if ((m.kind === "height" || m.kind === "length") && !mergedSources.height && m.value !== null) {
            mergedSources.height = { measurementId: m.measurementId, kind: "height", measuredAt: m.measuredAt, timeLabel, dateLabel, value: String(m.value) };
          }
        }
        mergedDraft.systolic = mergedSources.blood_pressure?.systolic ?? baseSources.draft.systolic;
        mergedDraft.diastolic = mergedSources.blood_pressure?.diastolic ?? baseSources.draft.diastolic;
        mergedDraft.heartRate = mergedSources.heart_rate?.value ?? baseSources.draft.heartRate;
        mergedDraft.respiratoryRate = mergedSources.respiratory_rate?.value ?? baseSources.draft.respiratoryRate;
        mergedDraft.temperature = mergedSources.temperature?.value ?? baseSources.draft.temperature;
        mergedDraft.oxygenSaturation = mergedSources.oxygen_saturation?.value ?? baseSources.draft.oxygenSaturation;
        mergedDraft.weight = mergedSources.weight?.value ?? baseSources.draft.weight;
        mergedDraft.height = mergedSources.height?.value ?? baseSources.draft.height;
        setVitalSources(mergedSources);
        if (!opts?.preserveForm) setVitalsDraft(mergedDraft);
      }

      if (!opts?.preserveForm) {
        if (encState) {
          const parsedInd = parseEncounterIndications(encState.indications);
          activeEncounterIdRef.current = encState.encounterId;
          setActiveEncounterId(encState.encounterId);
          setReason(encState.reason ?? "");
          setHpi(encState.historyPresentIllness ?? "");
          setFindings(encState.findings ?? "");
          setAssessment(encState.assessment ?? "");
          setIndications(parsedInd.generalIndications);
          setStructuredMeds(parsedInd.medicationInstructions);
          setReasonSourceType(encState.reasonSourceType ?? "patient");
          setAppointmentId(encState.appointmentId ?? "");
          setOccurredAtLocal(toLocalDateTimeInput(encState.occurredAt, activeZone));
          setOccurredAtTouched(false);
          setEndedAtLocal(encState.endedAt ? toLocalDateTimeInput(encState.endedAt, activeZone) : "");
          setIceIdeas(encState.iceIdeas ?? "");
          setIceConcerns(encState.iceConcerns ?? "");
          setIceExpectations(encState.iceExpectations ?? "");
          setWhyNowNote(encState.whyNowNote ?? "");
          setSocratesSummary(encState.socratesSummary ?? "");
        } else {
          setOccurredAtLocal(toLocalDateTimeInput(new Date().toISOString(), activeZone));
        }

        const nextExamDraft = generalExamDraftFromState(matchedExam ? api.visibleClinical(matchedExam) : null);
        setExamDraft(nextExamDraft);
        setInitialExamSnapshot(JSON.stringify(nextExamDraft));

        const restoredTemplates: Record<string, Record<string, string>> = {};
        for (const [tplId, recRow] of Object.entries(recMap)) {
          const rec = api.visibleClinical(recRow);
          if (!rec) continue;
          const bag: Record<string, string> = {};
          for (const v of rec.values) {
            if (v.valueText !== null && v.valueText !== undefined) bag[v.fieldKey] = v.valueText;
            else if (v.valueNumber !== null && v.valueNumber !== undefined) bag[v.fieldKey] = String(v.valueNumber);
            else if (v.valueBoolean !== null && v.valueBoolean !== undefined) bag[v.fieldKey] = v.valueBoolean ? "true" : "false";
            else if (v.valueDate !== null && v.valueDate !== undefined) bag[v.fieldKey] = v.valueDate;
          }
          restoredTemplates[tplId] = bag;
        }
        setTemplateValues(restoredTemplates);
        setInitialTemplateSnapshot(JSON.stringify(restoredTemplates));
        setDirty(false);
        savedExitRef.current = false;
        if (resumedExistingFromCita && targetEncounterId) {
          onAfterCreateRef.current?.(targetEncounterId, { promoteUrl: true });
        }
      }
    } catch (err: unknown) {
      if (!stale()) setFatalError(clinicalErrorMessage(err));
    } finally {
      if (!stale()) setLoading(false);
    }
  }, [patientId, initialEncounterId]);

  useEffect(() => {
    if (!active) {
      loadGenRef.current += 1;
      resetFormState(initialCitaParamRef.current);
      setLoading(true);
      return;
    }
    if (initialEncounterId && shouldSkipResetRef.current?.(initialEncounterId)) {
      return;
    }
    resetFormState(initialCitaParamRef.current);
    void loadWorkspace();
    return () => {
      loadGenRef.current += 1;
    };
  }, [active, patientId, initialEncounterId, resetFormState, loadWorkspace]);

  const gpMode = isGeneralMedicineMode(enabledModules);
  const encStateView = activeEncounterRow ? api.visibleClinical(activeEncounterRow) : null;
  const isConfidentialEncounter = Boolean(encStateView?.isAdolescentConfidential);
  const isEncounterInvalidated = encStateView?.recordStatus === "entered-in-error";
  const isEncounterClosed = encStateView?.clinicalLockStatus === "closed";
  const isReadOnlyEncounter = Boolean(isEncounterInvalidated || isEncounterClosed);
  const hasEncounterWritePermission = Boolean(permissions && canWriteChartSection(permissions, "encounters"));
  const canWriteEncounters = Boolean(hasEncounterWritePermission && !isReadOnlyEncounter);
  const canWriteMeasurements = Boolean(permissions && canWriteChartSection(permissions, "measurements") && !isReadOnlyEncounter);
  const canWriteConditions = Boolean(permissions && canWriteChartSection(permissions, "conditions"));
  const canCloseEncounter = Boolean(
    viewerRole === "owner" &&
      professional?.status === "active" &&
      canWriteEncounters &&
      activeEncounterId &&
      activeEncounterRow &&
      !isEncounterClosed &&
      !isEncounterInvalidated,
  );
  const level2HasSavedData = useMemo(
    () =>
      reasonSourceType !== "patient" ||
      findings.trim().length > 0 ||
      shouldAutoExpandLevel2({ iceIdeas, iceConcerns, iceExpectations, whyNowNote, socratesSummary, endedAtLocal, appointmentId }) ||
      Object.values(templateValues).some((bag) => shouldAutoExpandLevel2(bag)),
    [reasonSourceType, findings, iceIdeas, iceConcerns, iceExpectations, whyNowNote, socratesSummary, endedAtLocal, appointmentId, templateValues],
  );

  const primaryDxLabel = useMemo(() => {
    const valid = diagnoses.map((r) => api.visibleClinical(r)).filter((d): d is api.EncounterDiagnosisState => d !== null && d.recordStatus === "valid");
    return valid.find((d) => d.diagnosisRole === "primary")?.label ?? valid[0]?.label ?? null;
  }, [diagnoses]);

  function validateStepZero(): string | null {
    if (isReadOnlyEncounter) return null;
    const vitalsError = gpMode && canWriteMeasurements ? validateConsultationVitals(vitalsDraft) : null;
    if (vitalsError) return vitalsError;
    if (permissions && canWriteChartSection(permissions, "specialtyTemplates") && gpMode) {
      for (const tpl of generalTemplates) {
        if (tpl.readOnly) continue;
        const bag = templateValues[tpl.templateId];
        const hasValues = Boolean(bag && Object.values(bag).some((v) => v.trim().length > 0));
        if (!hasValues) {
          if (templateRecordsById[tpl.templateId]) {
            return `${tpl.name}: los registros guardados no pueden quedar completamente vacíos.`;
          }
          continue;
        }
        const checked = validateSpecialtyRecordValues(tpl.fields, bag!);
        if (!checked.ok) {
          return `${tpl.name}: ${checked.message}`;
        }
      }
    }
    const occurredIso = occurredAtLocal ? fromLocalDateTimeInput(occurredAtLocal, zone) : null;
    if (occurredAtLocal && !occurredIso) {
      return "La fecha y hora de inicio no son válidas.";
    }
    const endedIso = endedAtLocal ? fromLocalDateTimeInput(endedAtLocal, zone) : null;
    if (endedAtLocal && !endedIso) {
      return "La fecha y hora de fin no son válidas.";
    }
    if (endedIso && endedIso < (occurredIso ?? new Date().toISOString())) {
      return "La hora de fin no puede ser anterior al inicio de la atención.";
    }
    return null;
  }

  async function saveConsultationCore(opts?: {
    silentToast?: boolean;
    soapOverrides?: SoapDraftOverrides;
    allowEmptyEncounterForLinkedRecord?: boolean;
  }): Promise<string | null> {
    if (inFlightSaveRef.current) return inFlightSaveRef.current;
    if (!permissions || !canWriteEncounters) {
      setSaveError("No tienes permiso para guardar esta atención clínica.");
      return null;
    }
    const effReason = opts?.soapOverrides?.reason ?? reason;
    const effHpi = opts?.soapOverrides?.hpi ?? hpi;
    const effFindings = opts?.soapOverrides?.findings ?? findings;
    const effAssessment = opts?.soapOverrides?.assessment ?? assessment;
    const effIndications = opts?.soapOverrides?.indications ?? indications;
    const step0Error = validateStepZero();
    if (step0Error) {
      setSaveError(step0Error);
      return null;
    }
    if (!activeEncounterRowRef.current && !opts?.allowEmptyEncounterForLinkedRecord) {
      const serializedIndications = serializeEncounterIndications(effIndications, structuredMeds);
      const hasPendingVitals =
        gpMode && canWriteMeasurements && changedVitalsToRecord(vitalsDraft, vitalSources).length > 0;
      const hasPendingExam = gpMode && hasAnyGeneralExamFinding(examDraft);
      const hasPendingTemplates = Boolean(
        gpMode &&
          canWriteChartSection(permissions, "specialtyTemplates") &&
          generalTemplates.some(
            (tpl) =>
              !tpl.readOnly &&
              Object.values(templateValues[tpl.templateId] ?? {}).some((v) => v.trim().length > 0),
          ),
      );
      if (
        !hasEncounterClinicalContent({
          reason: effReason,
          historyPresentIllness: effHpi,
          findings: effFindings,
          assessment: effAssessment,
          indications: serializedIndications,
          iceIdeas,
          iceConcerns,
          iceExpectations,
          whyNowNote,
          socratesSummary,
          hasMeasurements: hasPendingVitals,
          hasExtraClinicalData: hasPendingExam || hasPendingTemplates,
        })
      ) {
        setSaveError(
          "Registra al menos un dato clínico (motivo, historia, valoración, indicaciones, signos vitales o examen físico) antes de guardar.",
        );
        return null;
      }
    }

    const work = (async (): Promise<string | null> => {
      savingRef.current = true;
      setSaving(true);
      setSaveError(null);
      let anyWriteSucceeded = false;
      let savedEncounterId = activeEncounterIdRef.current;
      let wasCreated = false;
      try {
        const occurredIso = occurredAtLocal ? fromLocalDateTimeInput(occurredAtLocal, zone) : new Date().toISOString();
        const endedIso = endedAtLocal ? fromLocalDateTimeInput(endedAtLocal, zone) : null;
        const serializedIndications = serializeEncounterIndications(effIndications, structuredMeds);
        const activeProfRow = bookingContext?.professionals.find((p) => (p.accepted?.status ?? "active") === "active");
        const defaultProfId = activeProfRow?.accepted?.professionalId ?? activeProfRow?.provisional?.professionalId ?? "";

        let provisionalEncounterOpId: string | null =
          activeEncounterRowRef.current?.provisional?.operationId ?? null;

        if (activeEncounterRowRef.current && savedEncounterId) {
          const base = baseOfClinical(activeEncounterRowRef.current);
          if (base) {
            // Rust `update_encounter` no admite `appointmentId` en el patch.
            const encPatch: Record<string, unknown> = {
              reason: effReason.trim() || null,
              reasonSourceType,
              historyPresentIllness: effHpi.trim() || null,
              findings: effFindings.trim() || null,
              assessment: effAssessment.trim() || null,
              indications: serializedIndications,
              endedAt: endedIso,
              iceIdeas: iceIdeas.trim() || null,
              iceConcerns: iceConcerns.trim() || null,
              iceExpectations: iceExpectations.trim() || null,
              whyNowNote: whyNowNote.trim() || null,
              socratesSummary: socratesSummary.trim() || null,
            };
            if (occurredAtTouched && occurredIso) {
              encPatch.occurredAt = occurredIso;
            }
            const outcome = await api.updateEncounter(savedEncounterId, base, encPatch);
            if (typeof outcome === "object" && "saved" in outcome) {
              anyWriteSucceeded = true;
              provisionalEncounterOpId = outcome.saved.operationId;
              setOccurredAtTouched(false);
              const freshEnc = (await api.getEncounter(patientId, savedEncounterId).catch(() => null)) as api.EntityView<api.EncounterState> | null;
              if (freshEnc) {
                activeEncounterRowRef.current = freshEnc;
                setActiveEncounterRow(freshEnc);
              }
            }
          }
        } else {
          if (!defaultProfId) {
            setSaveError("No hay un profesional activo disponible para registrar la consulta.");
            return null;
          }
          const outcome = await api.createEncounter({
            patientId,
            appointmentId: appointmentId || null,
            attendingProfessionalId: defaultProfId,
            assistantUserId: null,
            occurredAt: occurredIso,
            endedAt: endedIso,
            capturedAtLocal: new Date().toISOString(),
            reason: effReason.trim() || null,
            reasonSourceType,
            historyPresentIllness: effHpi.trim() || null,
            findings: effFindings.trim() || null,
            assessment: effAssessment.trim() || null,
            indications: serializedIndications,
            encounterKind: "general",
            isAdolescentConfidential: false,
            iceIdeas: iceIdeas.trim() || null,
            iceConcerns: iceConcerns.trim() || null,
            iceExpectations: iceExpectations.trim() || null,
            whyNowNote: whyNowNote.trim() || null,
            socratesSummary: socratesSummary.trim() || null,
          });
          anyWriteSucceeded = true;
          const list = (await api.listEncounters(patientId)) as api.EntityView<api.EncounterState>[];
          const createdOpId = typeof outcome === "object" && "saved" in outcome ? outcome.saved.operationId : null;
          const createdRow = createdOpId ? list.find((r) => r.provisional?.operationId === createdOpId) : undefined;
          const matchedEnc = createdRow ? api.visibleClinical(createdRow) : null;
          if (!createdRow || !matchedEnc) {
            throw new Error("No se pudo confirmar el encuentro creado localmente.");
          }
          savedEncounterId = matchedEnc.encounterId;
          provisionalEncounterOpId = createdRow.provisional?.operationId ?? createdOpId;
          activeEncounterIdRef.current = savedEncounterId;
          activeEncounterRowRef.current = createdRow;
          setActiveEncounterId(savedEncounterId);
          setActiveEncounterRow(createdRow);
          setOccurredAtTouched(false);
          wasCreated = true;
        }

        if (gpMode && canWriteMeasurements && savedEncounterId) {
          const changed = changedVitalsToRecord(vitalsDraft, vitalSources);
          for (const item of changed) {
            await api.recordMeasurement({
              patientId,
              encounter: { encounterId: savedEncounterId, operationId: provisionalEncounterOpId },
              kind: item.kind,
              value: item.value,
              systolicValue: item.systolicValue,
              diastolicValue: item.diastolicValue,
              unit: item.unit,
              measuredAt: new Date().toISOString(),
              capturedAtLocal: new Date().toISOString(),
              method: null,
              bodySite: null,
            });
            anyWriteSucceeded = true;
          }
        }

        const examJson = JSON.stringify(examDraft);
        if (gpMode && savedEncounterId && examJson !== initialExamSnapshot) {
          const payloadFields = {
            generalAppearanceStatus: examDraft.generalAppearanceStatus,
            generalAppearanceNote: examDraft.generalAppearanceNote.trim() || null,
            headEntStatus: examDraft.headEntStatus,
            headEntNote: examDraft.headEntNote.trim() || null,
            neckThyroidStatus: examDraft.neckThyroidStatus,
            neckThyroidNote: examDraft.neckThyroidNote.trim() || null,
            cardiopulmonaryStatus: examDraft.cardiopulmonaryStatus,
            cardiopulmonaryNote: examDraft.cardiopulmonaryNote.trim() || null,
            abdomenStatus: examDraft.abdomenStatus,
            abdomenNote: examDraft.abdomenNote.trim() || null,
            genitourinaryStatus: examDraft.genitourinaryStatus,
            genitourinaryNote: examDraft.genitourinaryNote.trim() || null,
            musculoskeletalExtremitiesStatus: examDraft.musculoskeletalExtremitiesStatus,
            musculoskeletalExtremitiesNote: examDraft.musculoskeletalExtremitiesNote.trim() || null,
            neurologicalSkinStatus: examDraft.neurologicalSkinStatus,
            neurologicalSkinNote: examDraft.neurologicalSkinNote.trim() || null,
            summaryNotes: examDraft.summaryNotes.trim() || null,
          };
          if (examRow) {
            const base = baseOfClinical(examRow);
            const cur = api.visibleClinical(examRow);
            if (base && cur) {
              await api.updateGeneralPhysicalExam(cur.examId, base, payloadFields);
              anyWriteSucceeded = true;
            }
          } else if (hasAnyGeneralExamFinding(examDraft)) {
            await api.captureGeneralPhysicalExam({ patientId, encounterId: savedEncounterId, examinedAt: new Date().toISOString(), capturedAtLocal: new Date().toISOString(), ...payloadFields });
            anyWriteSucceeded = true;
          }
          setInitialExamSnapshot(examJson);
        }

        const nextTemplatesJson = JSON.stringify(templateValues);
        if (gpMode && savedEncounterId && canWriteChartSection(permissions, "specialtyTemplates") && nextTemplatesJson !== initialTemplateSnapshot) {
          const previousTemplates = JSON.parse(initialTemplateSnapshot) as Record<string, Record<string, string>>;
          for (const tpl of generalTemplates) {
            if (tpl.readOnly) continue;
            const bag = templateValues[tpl.templateId];
            if (!bag || JSON.stringify(bag) === JSON.stringify(previousTemplates[tpl.templateId] ?? {})) continue;
            const validated = validateSpecialtyRecordValues(tpl.fields, bag);
            if (!validated.ok) continue;
            const existingRow = templateRecordsById[tpl.templateId];
            const existingBase = existingRow ? baseOfClinical(existingRow) : null;
            const existingState = existingRow ? api.visibleClinical(existingRow) : null;
            if (existingState && existingBase) {
              await api.updateSpecialtyRecord(existingState.recordId, existingBase, { values: validated.values });
            } else {
              await api.captureSpecialtyRecord({ templateId: tpl.templateId, patientId, encounterId: savedEncounterId, recordedAt: new Date().toISOString(), values: validated.values });
            }
            anyWriteSucceeded = true;
          }
          setInitialTemplateSnapshot(nextTemplatesJson);
        }

        setDirty(false);
        await loadWorkspace({ preserveForm: true, encounterIdOverride: savedEncounterId, refreshVitals: true });
        if (wasCreated && !initialEncounterId && savedEncounterId) {
          onAfterCreateRef.current?.(savedEncounterId, { promoteUrl: true });
        }
        if (savedEncounterId) {
          await onSavedRef.current?.(savedEncounterId);
        }
        if (!opts?.silentToast) {
          showToast("Cambios guardados", { tone: "success" });
        }
        return savedEncounterId;
      } catch (err: unknown) {
        if (anyWriteSucceeded && savedEncounterId) {
          await loadWorkspace({ preserveForm: true, encounterIdOverride: savedEncounterId, refreshVitals: true }).catch(() => {});
          if (wasCreated && !initialEncounterId) {
            onAfterCreateRef.current?.(savedEncounterId, { promoteUrl: true });
          }
          await Promise.resolve(onSavedRef.current?.(savedEncounterId)).catch(() => {});
        }
        setSaveError(clinicalErrorMessage(err));
        return null;
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    })();

    inFlightSaveRef.current = work;
    try {
      return await work;
    } finally {
      inFlightSaveRef.current = null;
    }
  }

  const linkedTargetAppointmentId = (encStateView?.appointmentId ?? appointmentId).trim();
  const canCheckoutLinkedAppointment = Boolean(
    permissions && canWriteChartSection(permissions, "encounters") && !isEncounterInvalidated,
  );
  const {
    linkedAppointmentState,
    canNotifyReceptionCheckout,
    executeCheckout,
  } = useLinkedAppointmentCheckout({
    active,
    patientId,
    appointmentId: linkedTargetAppointmentId,
    canCheckout: canCheckoutLinkedAppointment,
  });

  /** Guarda la consulta (si aplica y sigue abierta) y registra la salida local de la cita vinculada. */
  async function finishAndNotifyReception(): Promise<boolean> {
    if (savingRef.current) return false;
    if (docsDirtyRef.current) {
      setSaveError("Tienes un borrador de documento sin guardar. Guárdalo o cancélalo antes de finalizar.");
      return false;
    }
    if (!isEncounterClosed && canWriteEncounters && (dirtyRef.current || !activeEncounterIdRef.current)) {
      const savedId = await saveConsultationCore({ silentToast: true });
      if (!savedId) return false;
    }
    const targetAppointmentId = (encStateView?.appointmentId ?? appointmentId).trim();
    if (!targetAppointmentId || savingRef.current) {
      return false;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await executeCheckout(targetAppointmentId);
      if (!result.ok) {
        if (result.error) setSaveError(result.error);
        return false;
      }
      await loadWorkspace({ preserveForm: true, encounterIdOverride: activeEncounterIdRef.current ?? undefined }).catch(() => {});
      return true;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function closeActiveEncounter(): Promise<{ ok: boolean; error: string | null }> {
    if (savingRef.current || !canCloseEncounter || !activeEncounterRowRef.current || !activeEncounterIdRef.current) {
      return { ok: false, error: null };
    }
    if (dirtyRef.current || docsDirtyRef.current) {
      return { ok: false, error: "Guarda o descarta los cambios pendientes antes de cerrar la consulta." };
    }
    const base = baseOfClinical(activeEncounterRowRef.current);
    if (!base) {
      return { ok: false, error: "No se encontró la versión base de la consulta para cerrarla." };
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const targetId = activeEncounterIdRef.current;
      await api.closeEncounter(targetId, base);
      await loadWorkspace({ preserveForm: false, encounterIdOverride: targetId });
      await onSavedRef.current?.(targetId);
      showToast("Consulta cerrada en este equipo", { tone: "success" });
      return { ok: true, error: null };
    } catch (err: unknown) {
      const msg = clinicalErrorMessage(err);
      setSaveError(msg);
      return { ok: false, error: msg };
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  /** Guarda primero la consulta (si hay cambios o aún no existe) y luego abre el agendamiento del seguimiento. */
  async function handleFollowUp(
    days: number | null,
    opts?: {
      soapOverrides?: SoapDraftOverrides;
      preferredDate?: string | null;
      preferredTime?: string | null;
    },
  ) {
    if (savingRef.current) return;
    if (docsDirtyRef.current) {
      setSaveError("Tienes un borrador de documento sin guardar. Guárdalo o cancélalo antes de agendar el seguimiento.");
      return;
    }
    if (
      canWriteEncounters &&
      (dirty || !activeEncounterIdRef.current || Boolean(opts?.soapOverrides))
    ) {
      const savedId = await saveConsultationCore({
        silentToast: true,
        soapOverrides: opts?.soapOverrides,
      });
      if (!savedId) return;
      showToast("Consulta guardada. Completa el agendamiento del seguimiento.", { tone: "success" });
    }
    // D43 / LOPNNA: nunca trasladar diagnósticos clínicos al motivo administrativo de la cita.
    const reasonText = "Control de seguimiento";
    const params = new URLSearchParams({
      paciente: patientId,
      motivo: reasonText,
      origen: "clinica",
    });
    const prefDate = opts?.preferredDate?.trim();
    if (prefDate && /^\d{4}-\d{2}-\d{2}$/.test(prefDate)) {
      params.set("fecha", prefDate);
    } else if (days !== null) {
      params.set("fecha", addDaysIso(civilToday(zone), days));
    }
    const prefTime = opts?.preferredTime?.trim();
    if (prefTime && /^\d{2}:\d{2}$/.test(prefTime)) {
      params.set("desde", prefTime);
    }
    savedExitRef.current = true;
    onScheduleFollowUpRef.current?.(`/cita/nueva?${params.toString()}`);
  }

  const patientName = formatPatientDisplayName(patientProfile?.fullName);
  const safety = buildClinicalSafetySummary({
    loadState: "ready",
    activeSection: "encounters",
    canReadBaseProfile: Boolean(permissions && canReadSection(permissions.clinicalProfile)),
    clinicalProfile,
    canReadAllergies: Boolean(permissions && canReadSection(permissions.allergies)),
    allergies,
    allergyReview,
    canReadConditions: Boolean(permissions && canReadSection(permissions.conditions)),
    conditions,
    conditionReview,
  });
  const stripData = buildClinicalHeaderStripData({
    loadReady: true,
    patientId,
    pediatricsModuleActive: isPediatricsModuleEnabled(enabledModules),
    showSafetyStrip: safety.showSafetyStrip,
    birthDate: patientProfile?.birthDate ?? null,
    gestationalAgeWeeks: clinicalProfile?.gestationalAgeWeeks ?? null,
    gestationalAgeDays: clinicalProfile?.gestationalAgeDays ?? null,
    latestWeight: measurementsSummary.filter((m) => m.kind === "weight" && m.recordStatus === "valid").sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))[0] ?? null,
    canReadMeasurements: Boolean(permissions && canReadSection(permissions.measurements)),
    legalGuardianSummary,
    safetySexLabel: safety.safetySexLabel,
    canReadAllergies: Boolean(permissions && canReadSection(permissions.allergies)),
    activeAllergyCount: safety.activeAllergyCount,
    allergyChipText: safety.allergyChipText,
    allergyChipTitle: safety.allergyChipTitle,
    canReadConditions: Boolean(permissions && canReadSection(permissions.conditions)),
    conditionChipText: safety.conditionChipText,
    conditionChipTitle: safety.conditionChipTitle,
    zone,
  });
  const eligibleAppointments = eligibleAppointmentsForEncounter(appointments);
  const selectableAppointments = (() => {
    if (!appointmentId || eligibleAppointments.some((a) => a.appointmentId === appointmentId)) {
      return eligibleAppointments;
    }
    const matched =
      appointments
        .map((row) => row.provisional?.state ?? row.accepted?.state ?? null)
        .find((a) => a?.appointmentId === appointmentId) ??
      (linkedAppointmentState?.appointmentId === appointmentId && linkedAppointmentState.patientId === patientId
        ? linkedAppointmentState
        : null);
    return matched ? [matched, ...eligibleAppointments] : eligibleAppointments;
  })();
  const todayIso = civilToday(zone);
  const ageYearsPart = patientProfile?.birthDate && gpMode
    ? formatGeneralPatientAge(patientProfile.birthDate, todayIso)
    : null;
  const showAdultBmi = isAdultPatientOn(patientProfile?.birthDate, todayIso);
  const headerSubtitle = [ageYearsPart, safety.safetySexLabel, clinicalIdentityLine(patientProfile, identifiers)].filter(Boolean).join(" · ");

  return {
    loading,
    fatalError,
    saving,
    saveError,
    setSaveError,
    zone,
    viewerRole,
    account,
    professional,
    enabledModules,
    identifiers,
    permissions,
    docPermissions,
    activeEncounterId,
    activeEncounterIdRef,
    encStateView,
    diagnoses,
    addenda,
    conditions,
    examRow,
    documents,
    generalTemplates,
    templateValues,
    structuredMeds,
    reason, setReason,
    hpi, setHpi,
    findings, setFindings,
    assessment, setAssessment,
    indications, setIndications,
    reasonSourceType, setReasonSourceType,
    appointmentId, setAppointmentId,
    occurredAtLocal, setOccurredAtLocal,
    setOccurredAtTouched,
    endedAtLocal, setEndedAtLocal,
    iceIdeas, setIceIdeas,
    iceConcerns, setIceConcerns,
    iceExpectations, setIceExpectations,
    whyNowNote, setWhyNowNote,
    socratesSummary, setSocratesSummary,
    vitalsDraft, setVitalsDraft,
    vitalSources,
    examDraft, setExamDraft,
    dirty,
    docsDirty,
    setDocsDirty: handleDocsDirtyChange,
    dirtyRef,
    savedExitRef,
    markDirty,
    setTemplateFieldValue: (tplId: string, fieldKey: string, val: string) => {
      setTemplateValues((prev) => ({ ...prev, [tplId]: { ...prev[tplId], [fieldKey]: val } }));
      markDirty();
    },
    gpMode,
    isConfidentialEncounter,
    isEncounterInvalidated,
    isEncounterClosed,
    isReadOnlyEncounter,
    hasEncounterWritePermission,
    canWriteEncounters,
    canWriteMeasurements,
    canWriteConditions,
    canCloseEncounter,
    level2HasSavedData,
    primaryDxLabel,
    patientName,
    stripData,
    selectableAppointments,
    showAdultBmi,
    headerSubtitle,
    loadWorkspace,
    validateStepZero,
    saveConsultationCore,
    closeActiveEncounter,
    handleFollowUp,
    canNotifyReceptionCheckout,
    finishAndNotifyReception,
  };
}
