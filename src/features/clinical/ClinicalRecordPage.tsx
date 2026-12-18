import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Baby,
  CircleNotch,
  ClipboardText,
  ClockCounterClockwise,
  Files,
  Flask,
  Heartbeat,
  IdentificationCard,
  ListChecks,
  NotePencil,
  PencilSimple,
  Pill,
  Plus,
  Pulse,
  ShieldWarning,
  SquaresFour,
  Stethoscope,
  Tooth,
  UserCircle,
} from "@phosphor-icons/react";
import { avatarToneFor, initialsFor } from "../../app/navigation";
import { formatPatientDisplayName } from "../../shared/ui/format";
import { getAccountView, type SpecialtyModule } from "../../shared/api/account";
import {
  listAppointments,
  type AppointmentState,
  type EntityRow as AppointmentRow,
} from "../../shared/api/appointments";
import * as api from "../../shared/api/clinical";
import {
  listClinicalDocuments,
  type ClinicalDocumentView,
  type DocumentType,
} from "../../shared/api/clinical-documents";
import {
  getPatient,
  listPatientIdentifiers,
  visibleOf as visiblePatientOf,
  type IdentifierState,
  type ProfileState,
} from "../../shared/api/patients";
import ClinicalCarePlansSection from "./ClinicalCarePlansSection";
import ClinicalDentalSection from "./ClinicalDentalSection";
import ClinicalDiagnosticReportsSection from "./ClinicalDiagnosticReportsSection";
import ClinicalDocumentsSection from "./ClinicalDocumentsSection";
import ClinicalHistoryPanel from "./ClinicalHistoryPanel";
import ClinicalMeasurementsSection from "./ClinicalMeasurementsSection";
import ClinicalMedicationsSection from "./ClinicalMedicationsSection";
import ClinicalOverviewPanel from "./ClinicalOverviewPanel";
import ClinicalPairTabs from "./ClinicalPairTabs";
import ClinicalPediatricSection from "./ClinicalPediatricSection";
import ClinicalProfileHub from "./ClinicalProfileHub";
import ClinicalSpecialtySection from "./ClinicalSpecialtySection";
import { ClinicalEncounterModal, ClinicalNoteModal } from "./ClinicalVisitModals";
import ClinicalVisitsSection from "./ClinicalVisitsSection";
import {
  findPediatricEncounters,
} from "./pediatric-helpers";
import {
  canReadSection,
  clinicalErrorMessage,
} from "./presentation";
import {
  activeAllergiesOf,
  activeConditionsOf,
  canonicalNavSection,
  canReadChartSection,
  canWriteChartSection,
  CHART_SECTION_LABELS,
  clinicalIdentityLine,
  findSectionPair,
  hasAnyClinicalRead,
  isDentistryModuleEnabled,
  isPediatricDentistryComposed,
  isPediatricsModuleEnabled,
  isProfileHubSection,
  localTodayIso,
  resolveRequestedSection,
  SEX_AT_BIRTH_LABELS,
  visibleChartSectionGroups,
  type ChartGlyph,
  type ChartSectionId,
} from "./record-helpers";
import Select from "../../components/primitives/Select";

type LoadState = "loading" | "ready" | "error";

function renderSectionGlyph(glyph: ChartGlyph) {
  const props = { size: 16, "aria-hidden": true as const };
  switch (glyph) {
    case "overview":
      return <SquaresFour {...props} />;
    case "profile":
      return <IdentificationCard {...props} />;
    case "clock":
      return <ClockCounterClockwise {...props} />;
    case "pediatric":
      return <Baby {...props} />;
    case "encounters":
      return <Stethoscope {...props} />;
    case "notes":
      return <NotePencil {...props} />;
    case "measurements":
      return <Pulse {...props} />;
    case "medications":
      return <Pill {...props} />;
    case "carePlans":
      return <ListChecks {...props} />;
    case "reports":
      return <Flask {...props} />;
    case "documents":
      return <Files {...props} />;
    case "specialty":
      return <ClipboardText {...props} />;
    case "dental":
      return <Tooth {...props} />;
  }
}

function fullPatientName(profile: ProfileState | null): string {
  return formatPatientDisplayName(profile?.fullName);
}

/** T19–T21 · Ficha clínica del paciente con navegación agrupada y permisos independientes por sección. */
export default function ClinicalRecordPage() {
  const { patientId = "" } = useParams<{ patientId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [zone, setZone] = useState("UTC");
  const [role, setRole] = useState<string>("owner");
  const [enabledSpecialtyModules, setEnabledSpecialtyModules] = useState<SpecialtyModule[]>([]);

  const [patientProfile, setPatientProfile] = useState<ProfileState | null>(null);
  const [identifiers, setIdentifiers] = useState<IdentifierState[]>([]);
  const [permissions, setPermissions] = useState<api.ClinicalPermissions | null>(null);
  const [clinicalDocumentPermissions, setClinicalDocumentPermissions] =
    useState<api.ClinicalDocumentPermissions | null>(null);
  const [clinicalDocuments, setClinicalDocuments] = useState<ClinicalDocumentView[]>([]);

  const [clinicalProfile, setClinicalProfile] = useState<api.ClinicalProfileState | null>(null);
  const [clinicalProfileView, setClinicalProfileView] =
    useState<api.EntityView<api.ClinicalProfileState> | null>(null);
  const [conditions, setConditions] = useState<api.EntityView<api.ConditionState>[]>([]);
  const [allergies, setAllergies] = useState<api.EntityView<api.AllergyState>[]>([]);
  const [conditionReview, setConditionReview] = useState<api.SectionReviewView | null>(null);
  const [allergyReview, setAllergyReview] = useState<api.SectionReviewView | null>(null);

  const [encounters, setEncounters] = useState<api.EntityView<api.EncounterState>[]>([]);
  const [notes, setNotes] = useState<api.EntityView<api.NoteState>[]>([]);
  const [antecedents, setAntecedents] = useState<api.EntityView<api.AntecedentState>[]>([]);
  const [immunizations, setImmunizations] = useState<api.EntityView<api.ImmunizationState>[]>([]);
  const [measurements, setMeasurements] = useState<api.EntityView<api.MeasurementState>[]>([]);
  const [declaredMedications, setDeclaredMedications] = useState<
    api.EntityView<api.DeclaredMedicationState>[]
  >([]);
  const [carePlans, setCarePlans] = useState<api.EntityView<api.CarePlanState>[]>([]);
  const [diagnosticReports, setDiagnosticReports] = useState<
    api.EntityView<api.DiagnosticReportState>[]
  >([]);
  const [specialtyTemplates, setSpecialtyTemplates] = useState<
    api.EntityView<api.SpecialtyTemplateState>[]
  >([]);
  const [specialtyTemplateVersions, setSpecialtyTemplateVersions] = useState<
    api.SpecialtyTemplateState[]
  >([]);
  const [specialtyRecords, setSpecialtyRecords] = useState<
    api.EntityView<api.SpecialtyRecordState>[]
  >([]);
  const [dentalFindings, setDentalFindings] = useState<
    api.EntityView<api.DentalFindingState>[]
  >([]);
  const [hasExtraPediatricHistory, setHasExtraPediatricHistory] = useState(false);
  const [hasExtraDentalHistory, setHasExtraDentalHistory] = useState(false);
  const [appointments, setAppointments] = useState<AppointmentRow<AppointmentState>[]>([]);
  const [lastVisit, setLastVisit] = useState<api.LastVisitState | null>(null);
  const [measurementsSummary, setMeasurementsSummary] = useState<api.MeasurementState[]>([]);
  const [history, setHistory] = useState<api.HistoryPage | null>(null);
  const [sectionErrors, setSectionErrors] = useState<Partial<Record<ChartSectionId, string>>>({});
  const [historyOrigin, setHistoryOrigin] = useState(false);
  const [hubScrollNonce, setHubScrollNonce] = useState(0);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [editingNoteRow, setEditingNoteRow] = useState<api.EntityView<api.NoteState> | null>(null);
  const [encounterModalOpen, setEncounterModalOpen] = useState(false);
  const [editingEncounterRow, setEditingEncounterRow] =
    useState<api.EntityView<api.EncounterState> | null>(null);
  const loadGenRef = useRef(0);

  const resetAllPatientState = useCallback(() => {
    setPatientProfile(null);
    setIdentifiers([]);
    setPermissions(null);
    setClinicalDocumentPermissions(null);
    setClinicalDocuments([]);
    setClinicalProfile(null);
    setClinicalProfileView(null);
    setConditions([]);
    setAllergies([]);
    setConditionReview(null);
    setAllergyReview(null);
    setEncounters([]);
    setNotes([]);
    setAntecedents([]);
    setImmunizations([]);
    setMeasurements([]);
    setDeclaredMedications([]);
    setCarePlans([]);
    setDiagnosticReports([]);
    setSpecialtyTemplates([]);
    setSpecialtyTemplateVersions([]);
    setSpecialtyRecords([]);
    setDentalFindings([]);
    setHasExtraPediatricHistory(false);
    setHasExtraDentalHistory(false);
    setEnabledSpecialtyModules([]);
    setAppointments([]);
    setLastVisit(null);
    setMeasurementsSummary([]);
    setHistory(null);
    setSectionErrors({});
    setHistoryOrigin(false);
    setHubScrollNonce(0);
    setNoteModalOpen(false);
    setEditingNoteRow(null);
    setEncounterModalOpen(false);
    setEditingEncounterRow(null);
  }, []);

  const loadClinicalRecord = useCallback(async () => {
    if (!patientId) return;
    const gen = ++loadGenRef.current;
    const stale = () => gen !== loadGenRef.current;
    setLoadState("loading");
    setFatalError(null);

    try {
      const [accountRes, patientRes, idsRes, accessRes, apptsRes] = await Promise.all([
        getAccountView().catch(() => null),
        getPatient(patientId),
        listPatientIdentifiers(patientId).catch(() => []),
        api.getClinicalAccess(),
        listAppointments({
          from: "2000-01-01T00:00:00Z",
          until: "2100-01-01T00:00:00Z",
          patientId,
          page: 1,
          shows: 50,
        }).catch(() => ({ items: [] })),
      ]);
      if (stale()) return;
      setAppointments(apptsRes.items);

      const accountModules = accountRes?.account?.enabledSpecialtyModules ?? [];
      if (accountRes?.account) {
        setZone(accountRes.account.timeZone);
        setEnabledSpecialtyModules(accountModules);
      }
      if (accountRes?.viewerRole) {
        setRole(accountRes.viewerRole);
      }

      const visiblePatient = visiblePatientOf(patientRes);
      setPatientProfile(visiblePatient);
      setIdentifiers(
        idsRes
          .map((row) => visiblePatientOf(row))
          .filter(
            (doc): doc is IdentifierState =>
              doc !== null && doc.verificationStatus !== "invalidated",
          ),
      );

      const perms = accessRes.clinicalPermissions;
      const docPerms = accessRes.clinicalDocumentPermissions ?? null;
      setPermissions(perms);
      setClinicalDocumentPermissions(docPerms);

      if (!hasAnyClinicalRead(perms, docPerms)) {
        setLoadState("ready");
        return;
      }

      const nextErrors: Partial<Record<ChartSectionId, string>> = {};
      const todayIso = localTodayIso();

      if (canReadSection(perms.clinicalProfile)) {
        try {
          const [prof, profView] = await Promise.all([
            api.getClinicalProfile(patientId, todayIso) as Promise<api.ClinicalProfileState>,
            api.getClinicalProfileView(patientId).catch(() => null),
          ]);
          if (stale()) return;
          setClinicalProfile(prof);
          setClinicalProfileView(profView);
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.clinicalProfile = clinicalErrorMessage(err);
        }
      }

      if (canReadSection(perms.conditions)) {
        try {
          const [condRows, condRev] = await Promise.all([
            api.listConditions(patientId) as Promise<api.EntityView<api.ConditionState>[]>,
            api.getSectionReview(patientId, "conditions"),
          ]);
          if (stale()) return;
          setConditions(condRows);
          setConditionReview(condRev);
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.conditions = clinicalErrorMessage(err);
        }
      }

      if (canReadSection(perms.allergies)) {
        try {
          const [allergyRows, allergyRev] = await Promise.all([
            api.listAllergies(patientId) as Promise<api.EntityView<api.AllergyState>[]>,
            api.getSectionReview(patientId, "allergies"),
          ]);
          if (stale()) return;
          setAllergies(allergyRows);
          setAllergyReview(allergyRev);
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.allergies = clinicalErrorMessage(err);
        }
      }

      if (canReadSection(perms.encounters)) {
        try {
          const checkExtraPed = !isPediatricsModuleEnabled(accountModules);
          const [encRows, last, devRows, scrRows] = await Promise.all([
            api.listEncounters(patientId) as Promise<api.EntityView<api.EncounterState>[]>,
            api.getLastVisit(patientId) as Promise<api.LastVisitState>,
            checkExtraPed ? api.listPediatricDevelopment(patientId).catch(() => []) : Promise.resolve([]),
            checkExtraPed ? api.listPediatricScreenings(patientId).catch(() => []) : Promise.resolve([]),
          ]);
          if (stale()) return;
          setEncounters(encRows);
          setLastVisit(last);
          setHasExtraPediatricHistory(devRows.length > 0 || scrRows.length > 0);
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.encounters = clinicalErrorMessage(err);
        }
      }

      if (canReadSection(perms.measurements)) {
        try {
          const [summary, measViews] = await Promise.all([
            api.getMeasurementSummary(patientId) as Promise<api.MeasurementState[]>,
            api.listMeasurementViews(patientId).catch(() => []),
          ]);
          if (stale()) return;
          setMeasurementsSummary(summary);
          setMeasurements(measViews);
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.measurements = clinicalErrorMessage(err);
        }
      }

      if (canReadSection(perms.notes)) {
        try {
          const noteRows = (await api.listNotes(patientId)) as api.EntityView<api.NoteState>[];
          if (stale()) return;
          setNotes(noteRows);
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.notes = clinicalErrorMessage(err);
        }
      }

      if (canReadSection(perms.antecedents)) {
        try {
          const antRows = (await api.listAntecedents(
            patientId,
          )) as api.EntityView<api.AntecedentState>[];
          if (stale()) return;
          setAntecedents(antRows);
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.antecedents = clinicalErrorMessage(err);
        }
      }

      if (canReadSection(perms.immunizations)) {
        try {
          const immRows = (await api.listImmunizations(
            patientId,
          )) as api.EntityView<api.ImmunizationState>[];
          if (stale()) return;
          setImmunizations(immRows);
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.immunizations = clinicalErrorMessage(err);
        }
      }

      if (canReadSection(perms.declaredMedications)) {
        try {
          const medRows = (await api.listDeclaredMedications(
            patientId,
          )) as api.EntityView<api.DeclaredMedicationState>[];
          if (stale()) return;
          setDeclaredMedications(medRows);
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.declaredMedications = clinicalErrorMessage(err);
        }
      }

      if (canReadSection(perms.carePlans)) {
        try {
          const planRows = (await api.listCarePlans(
            patientId,
          )) as api.EntityView<api.CarePlanState>[];
          if (stale()) return;
          setCarePlans(planRows);
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.carePlans = clinicalErrorMessage(err);
        }
      }

      if (canReadSection(perms.diagnosticReports)) {
        try {
          const reportRows = (await api.listDiagnosticReports(
            patientId,
          )) as api.EntityView<api.DiagnosticReportState>[];
          if (stale()) return;
          setDiagnosticReports(reportRows);
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.diagnosticReports = clinicalErrorMessage(err);
        }
      }

      if (canReadSection(perms.specialtyTemplates)) {
        try {
          const checkExtraDental = !isDentistryModuleEnabled(accountModules);
          const [tplRows, tplVers, recRows, dentalRows, perioRows, sessionRows, labRows, prevRows] = await Promise.all([
            api.listSpecialtyTemplates() as Promise<
              api.EntityView<api.SpecialtyTemplateState>[]
            >,
            api.listSpecialtyTemplateVersions().catch(() => []),
            api.listSpecialtyRecords(patientId) as Promise<
              api.EntityView<api.SpecialtyRecordState>[]
            >,
            api.listDentalFindings(patientId) as Promise<
              api.EntityView<api.DentalFindingState>[]
            >,
            checkExtraDental ? api.listDentalPeriodontalCharts(patientId).catch(() => []) : Promise.resolve([]),
            checkExtraDental ? api.listDentalSessionNotes(patientId).catch(() => []) : Promise.resolve([]),
            checkExtraDental ? api.listDentalLabOrders(patientId).catch(() => []) : Promise.resolve([]),
            checkExtraDental ? api.listPediatricDentalPreventive(patientId).catch(() => []) : Promise.resolve([]),
          ]);
          if (stale()) return;
          setSpecialtyTemplates(tplRows);
          setSpecialtyTemplateVersions(tplVers);
          setSpecialtyRecords(recRows);
          setDentalFindings(dentalRows);
          setHasExtraDentalHistory(
            perioRows.length > 0 || sessionRows.length > 0 || labRows.length > 0 || prevRows.length > 0,
          );
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.specialtyTemplates = clinicalErrorMessage(err);
        }
      }

      if (docPerms?.clinicalDocumentsRead === "granted") {
        try {
          const docRows = await listClinicalDocuments({ patientId });
          if (stale()) return;
          setClinicalDocuments(docRows);
        } catch (err: unknown) {
          if (stale()) return;
          nextErrors.clinicalDocuments = clinicalErrorMessage(err);
        }
      }

      try {
        const hist = (await api.getClinicalHistory({
          patientId,
          page: 1,
          shows: 200,
        })) as api.HistoryPage;
        if (stale()) return;
        // Conserva referencias tipadas (sourceSection) para estado actual local, no una historia completa.
        const filteredItems = hist.items.filter((item) => Boolean(item.sourceSection));
        setHistory({ ...hist, items: filteredItems });
      } catch (err: unknown) {
        if (stale()) return;
        nextErrors.history = clinicalErrorMessage(err);
      }

      if (stale()) return;
      setSectionErrors(nextErrors);
      setLoadState("ready");
    } catch (err: unknown) {
      if (stale()) return;
      setFatalError(clinicalErrorMessage(err));
      setLoadState("error");
    }
  }, [patientId]);

  useEffect(() => {
    resetAllPatientState();
    void loadClinicalRecord();
    return () => {
      loadGenRef.current += 1;
    };
  }, [patientId, resetAllPatientState, loadClinicalRecord]);

  if (!patientId) {
    return (
      <div className="state-block" role="alert">
        Paciente no válido.
      </div>
    );
  }

  const pediatricsModuleActive = isPediatricsModuleEnabled(enabledSpecialtyModules);
  const dentistryModuleActive = isDentistryModuleEnabled(enabledSpecialtyModules);
  const pediatricDentistryActive = isPediatricDentistryComposed(enabledSpecialtyModules);
  const hasPediatricHistory = findPediatricEncounters(encounters).length > 0 || hasExtraPediatricHistory;
  const hasDentalHistory = dentalFindings.length > 0 || hasExtraDentalHistory;
  const showPediatric =
    canReadSection(permissions?.encounters ?? "none") &&
    (pediatricsModuleActive || hasPediatricHistory);
  const showDental =
    canReadSection(permissions?.specialtyTemplates ?? "none") &&
    (dentistryModuleActive || hasDentalHistory);

  const requestedSection = searchParams.get("seccion");
  const selectedRecordId = searchParams.get("registro");
  const initialAppointmentId = searchParams.get("cita");
  const rawCreate = searchParams.get("crear");
  const initialCreateType: DocumentType | null =
    rawCreate === "prescription" ||
    rawCreate === "diagnostic_order" ||
    rawCreate === "parent_guidance" ||
    rawCreate === "informed_consent"
      ? rawCreate
      : null;
  const { section: activeSection, denied: sectionDenied } = resolveRequestedSection(
    requestedSection,
    permissions,
    clinicalDocumentPermissions,
    { showPediatric, showDental },
  );

  function selectSection(section: ChartSectionId, recordId?: string, fromHistory = false) {
    const next = new URLSearchParams();
    if (section !== "overview") {
      next.set("seccion", section);
    }
    if (recordId) {
      next.set("registro", recordId);
    }
    const sameUrl = next.toString() === searchParams.toString();
    if (isProfileHubSection(section)) {
      setHubScrollNonce((n) => n + 1);
    }
    setHistoryOrigin(fromHistory);
    setSearchParams(next, { replace: sameUrl });
  }

  function selectRecordInCurrentSection(
    recordId: string | null,
    options?: { replace?: boolean },
  ) {
    const next = new URLSearchParams(searchParams);
    if (recordId) {
      next.set("registro", recordId);
    } else {
      next.delete("registro");
    }
    setSearchParams(next, { replace: options?.replace ?? false });
  }

  function clearCreateIntent() {
    const next = new URLSearchParams(searchParams);
    next.delete("cita");
    next.delete("crear");
    setSearchParams(next, { replace: true });
  }

  const patientName = fullPatientName(patientProfile);
  const identityLine = clinicalIdentityLine(patientProfile, identifiers);
  const birthDate = clinicalProfile?.birthDate ?? patientProfile?.birthDate ?? null;
  const navGroups = visibleChartSectionGroups(
    permissions,
    showPediatric,
    clinicalDocumentPermissions,
    showDental,
  );

  const canWriteNotes = canWriteChartSection(permissions, "notes");
  const canWriteEncounters = canWriteChartSection(permissions, "encounters");
  const navActiveSection = canonicalNavSection(
    activeSection,
    permissions,
    clinicalDocumentPermissions,
  );

  const activePair = !sectionDenied ? findSectionPair(activeSection) : null;
  const activePairTabs =
    activePair &&
    permissions &&
    canReadChartSection(permissions, activePair.primary, clinicalDocumentPermissions) &&
    canReadChartSection(permissions, activePair.secondary, clinicalDocumentPermissions)
      ? activePair.primary === "encounters"
        ? [
            {
              id: "encounters" as const,
              label: "Atenciones",
              count: encounters.filter((r) => api.visibleClinical(r) !== null).length,
              icon: <Stethoscope size={16} aria-hidden="true" />,
            },
            {
              id: "notes" as const,
              label: "Notas",
              count: notes.filter((r) => api.visibleClinical(r) !== null).length,
              icon: <NotePencil size={16} aria-hidden="true" />,
            },
          ]
        : activePair.primary === "declaredMedications"
          ? [
              {
                id: "declaredMedications" as const,
                label: "Medicación",
                count: declaredMedications.filter((r) => {
                  const s = api.visibleClinical(r);
                  return s !== null && s.recordStatus !== "entered-in-error";
                }).length,
                icon: <Pill size={16} aria-hidden="true" />,
              },
              {
                id: "carePlans" as const,
                label: "Planes de cuidados",
                count: carePlans.filter((r) => {
                  const s = api.visibleClinical(r);
                  return s !== null && s.recordStatus !== "entered-in-error";
                }).length,
                icon: <ListChecks size={16} aria-hidden="true" />,
              },
            ]
          : [
              {
                id: "diagnosticReports" as const,
                label: "Informes diagnósticos",
                count: diagnosticReports.filter((r) => {
                  const s = api.visibleClinical(r);
                  return s !== null && s.recordStatus !== "entered-in-error";
                }).length,
                icon: <Flask size={16} aria-hidden="true" />,
              },
              {
                id: "clinicalDocuments" as const,
                label: "Documentos clínicos",
                count: clinicalDocuments.length,
                icon: <Files size={16} aria-hidden="true" />,
              },
            ]
      : null;

  const canReadBaseProfile =
    loadState === "ready" && canReadSection(permissions?.clinicalProfile ?? "none");
  const canReadAllergies =
    loadState === "ready" && canReadSection(permissions?.allergies ?? "none");
  const canReadConditions =
    loadState === "ready" && canReadSection(permissions?.conditions ?? "none");

  const activeAllergyNames = canReadAllergies
    ? activeAllergiesOf(allergies)
        .map((row) => api.visibleClinical(row)?.substance ?? "")
        .filter(Boolean)
    : [];
  const activeConditionNames = canReadConditions
    ? activeConditionsOf(conditions)
        .map((row) => api.visibleClinical(row)?.name ?? "")
        .filter(Boolean)
    : [];
  const safetySexLabel =
    canReadBaseProfile && clinicalProfile?.sexAtBirth
      ? SEX_AT_BIRTH_LABELS[clinicalProfile.sexAtBirth]
      : null;
  const allergyChipText =
    activeAllergyNames.length > 0
      ? `Alergias: ${activeAllergyNames.slice(0, 2).join(", ")}${activeAllergyNames.length > 2 ? ` +${activeAllergyNames.length - 2}` : ""}`
      : allergyReview?.review.informationStatus === "none_known"
        ? "Alergias: Ninguna conocida"
        : "Alergias: Sin registrar";
  const allergyChipTitle =
    activeAllergyNames.length > 0
      ? `Alergias: ${activeAllergyNames.join(", ")}`
      : allergyChipText;
  const conditionChipText =
    activeConditionNames.length > 0
      ? `Condiciones: ${activeConditionNames.slice(0, 2).join(", ")}${activeConditionNames.length > 2 ? ` +${activeConditionNames.length - 2}` : ""}`
      : conditionReview?.review.informationStatus === "none_known"
        ? "Condiciones: Ninguna conocida"
        : "Condiciones: Sin registrar";
  const conditionChipTitle =
    activeConditionNames.length > 0
      ? `Condiciones: ${activeConditionNames.join(", ")}`
      : conditionChipText;
  const showSafetyStrip =
    loadState === "ready" &&
    activeSection !== "overview" &&
    Boolean(safetySexLabel || canReadAllergies || canReadConditions);

  const accessNote =
    role === "owner"
      ? ""
      : role === "assistant"
        ? "Acceso clínico según permisos de la cuenta"
        : "Solo lectura · Acceso según la sección";

  return (
    <article className="patient-profile" aria-labelledby="page-title">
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
              {identityLine && (
                <p className="clinical-identity-meta">{identityLine}</p>
              )}
            </div>
          </div>

          <div className="toolbar" role="group" aria-label="Acciones clínicas">
            {canWriteNotes && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setEditingNoteRow(null);
                  setNoteModalOpen(true);
                }}
              >
                <PencilSimple size={16} aria-hidden="true" />
                Nueva nota
              </button>
            )}
            {canWriteEncounters && (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  setEditingEncounterRow(null);
                  setEncounterModalOpen(true);
                }}
              >
                <Plus size={16} aria-hidden="true" />
                Registrar atención
              </button>
            )}
          </div>
        </header>

        {showSafetyStrip && (
          <div
            className="clinical-safety-strip"
            aria-label="Resumen rápido de seguridad clínica"
          >
            {safetySexLabel && (
              <span className="clinical-safety-chip">
                <UserCircle size={14} aria-hidden="true" />
                <span>{safetySexLabel}</span>
              </span>
            )}
            {canReadAllergies && (
              <button
                type="button"
                className={`clinical-safety-chip clinical-safety-chip--btn${activeAllergyNames.length > 0 ? " is-alert" : ""}`}
                title={allergyChipTitle}
                onClick={() => selectSection("allergies")}
              >
                <ShieldWarning size={14} aria-hidden="true" />
                <span>{allergyChipText}</span>
              </button>
            )}
            {canReadConditions && (
              <button
                type="button"
                className="clinical-safety-chip clinical-safety-chip--btn"
                title={conditionChipTitle}
                onClick={() => selectSection("conditions")}
              >
                <Heartbeat size={14} aria-hidden="true" />
                <span>{conditionChipText}</span>
              </button>
            )}
          </div>
        )}

        <nav className="record-tabs" aria-label="Vistas de la ficha del paciente">
          <Link className="btn record-tab" to={`/paciente/${patientId}`}>
            Resumen
          </Link>
          <span className="btn record-tab" aria-current="page">
            Registro clínico
          </span>
        </nav>
      </div>

      {loadState === "loading" && (
        <div className="state-block" role="status">
          <CircleNotch size={24} className="spin" aria-hidden="true" />
          <p>Cargando registro clínico…</p>
        </div>
      )}

      {loadState === "error" && (
        <div className="state-block" role="alert">
          <p>No se pudo abrir el registro clínico.</p>
          <p className="muted">{fatalError}</p>
          <div className="group">
            <Link className="btn" to={`/paciente/${patientId}`}>
              <ArrowLeft size={16} aria-hidden="true" />
              Volver al resumen
            </Link>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void loadClinicalRecord()}
            >
              Reintentar
            </button>
          </div>
        </div>
      )}

      {loadState === "ready" &&
        !hasAnyClinicalRead(permissions, clinicalDocumentPermissions) && (
        <div className="state-block" role="alert">
          <h2>Acceso restringido</h2>
          <p className="muted">
            El registro clínico requiere permiso de consulta clínica.
          </p>
          <Link className="btn" to={`/paciente/${patientId}`}>
            <ArrowLeft size={16} aria-hidden="true" />
            Volver al resumen
          </Link>
        </div>
      )}

      {loadState === "ready" &&
        permissions &&
        hasAnyClinicalRead(permissions, clinicalDocumentPermissions) && (
        <div className="clinical-chart" data-clinical-workspace>
          <nav
            className="chart-navigation"
            aria-label="Secciones del registro clínico"
          >
            <div className="chart-section-rail">
              {navGroups.map((group, idx) => (
                <div key={group.label ?? idx} className="chart-nav-group">
                  {group.label && (
                    <p className="chart-nav-group-label">{group.label}</p>
                  )}
                  {group.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="btn chart-section-button"
                      aria-current={
                        !sectionDenied && navActiveSection === item.id ? "page" : undefined
                      }
                      onClick={() => selectSection(item.id)}
                    >
                      {renderSectionGlyph(item.glyph)}
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>

            <label className="field chart-section-select">
              <span>Sección del registro</span>
              <Select
                id="clinical-section-select"
                value={sectionDenied ? "" : navActiveSection}
                onChange={(e) => {
                  if (e.target.value) {
                    selectSection(e.target.value as ChartSectionId);
                  }
                }}
              >
                {sectionDenied && (
                  <option value="">{CHART_SECTION_LABELS[activeSection]}</option>
                )}
                {navGroups.map((group, idx) =>
                  group.label ? (
                    <optgroup key={group.label} label={group.label}>
                      {group.items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </optgroup>
                  ) : (
                    group.items.map((item) => (
                      <option key={`${idx}-${item.id}`} value={item.id}>
                        {item.label}
                      </option>
                    ))
                  ),
                )}
              </Select>
            </label>
          </nav>

          <div className="chart-content">
            {accessNote && (
              <p className="clinical-access-note small muted">{accessNote}</p>
            )}

            {historyOrigin && activeSection !== "history" && (
              <div className="clinical-access-note">
                <button
                  type="button"
                  className="btn btn--subtle small-button"
                  onClick={() => selectSection("history")}
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  Volver al historial
                </button>
              </div>
            )}

            {activePair && activePairTabs && (
              <ClinicalPairTabs
                ariaLabel={activePair.ariaLabel}
                activeId={activeSection}
                tabs={activePairTabs}
                onSelect={(sec) => selectSection(sec)}
              />
            )}

            {sectionDenied ? (
              <section className="card chart-section-panel" role="alert">
                <h2 id="clinical-section-title" tabIndex={-1}>
                  {CHART_SECTION_LABELS[activeSection]}
                </h2>
                <p className="muted">
                  Acceso restringido a esta sección en la vista actual.
                </p>
              </section>
            ) : activeSection === "overview" ? (
              <ClinicalOverviewPanel
                patientId={patientId}
                zone={zone}
                permissions={permissions}
                profile={clinicalProfile}
                conditions={conditions}
                allergies={allergies}
                conditionReview={conditionReview}
                allergyReview={allergyReview}
                encounters={encounters}
                carePlans={carePlans}
                lastVisit={lastVisit}
                measurementsSummary={measurementsSummary}
                dentalFindingsCount={dentalFindings.length}
                pediatricsModuleActive={pediatricsModuleActive}
                hasPediatricHistory={hasPediatricHistory}
                onSelectSection={(sec, recId) => selectSection(sec, recId)}
                onEditEncounter={(row) => {
                  setEditingEncounterRow(row);
                  setEncounterModalOpen(true);
                }}
              />
            ) : activeSection === "history" ? (
              <ClinicalHistoryPanel
                patientId={patientId}
                zone={zone}
                permissions={permissions}
                clinicalDocumentPermissions={clinicalDocumentPermissions}
                localHistory={history}
                localError={sectionErrors.history ?? null}
                onOpenReference={(targetSection, entityId) =>
                  selectSection(targetSection, entityId, true)
                }
              />
            ) : isProfileHubSection(activeSection) ? (
              <ClinicalProfileHub
                patientId={patientId}
                patientName={patientName}
                identityLine={identityLine}
                zone={zone}
                permissions={permissions}
                activeSection={activeSection}
                selectedRecordId={selectedRecordId}
                scrollNonce={hubScrollNonce}
                profile={clinicalProfile}
                profileView={clinicalProfileView}
                allergies={allergies}
                allergyReview={allergyReview}
                conditions={conditions}
                conditionReview={conditionReview}
                antecedents={antecedents}
                immunizations={immunizations}
                encounters={encounters}
                sectionErrors={sectionErrors}
                onSelectSubsectionRecord={(subSection, recId) =>
                  selectSection(subSection, recId ?? undefined)
                }
                onJumpToRecord={(sec, recId) => selectSection(sec, recId)}
                onChanged={loadClinicalRecord}
              />
            ) : activeSection === "encounters" || activeSection === "notes" ? (
              <ClinicalVisitsSection
                section={activeSection}
                patientId={patientId}
                zone={zone}
                writable={canWriteChartSection(permissions, activeSection)}
                permissions={permissions}
                encounters={encounters}
                notes={notes}
                measurements={measurements}
                antecedents={antecedents}
                immunizations={immunizations}
                appointments={appointments}
                error={sectionErrors[activeSection] ?? null}
                selectedId={selectedRecordId}
                onSelectId={selectRecordInCurrentSection}
                onJumpToRecord={(sec, recId) => selectSection(sec, recId)}
                onChanged={loadClinicalRecord}
                onOpenCreate={() => {
                  if (activeSection === "notes") {
                    setEditingNoteRow(null);
                    setNoteModalOpen(true);
                  } else {
                    setEditingEncounterRow(null);
                    setEncounterModalOpen(true);
                  }
                }}
                onOpenEdit={(row) => {
                  if (activeSection === "notes") {
                    setEditingNoteRow(row as api.EntityView<api.NoteState>);
                    setNoteModalOpen(true);
                  } else {
                    setEditingEncounterRow(row as api.EntityView<api.EncounterState>);
                    setEncounterModalOpen(true);
                  }
                }}
              />
            ) : activeSection === "measurements" ? (
              <ClinicalMeasurementsSection
                patientId={patientId}
                patientName={patientName}
                identityLine={identityLine}
                zone={zone}
                writable={canWriteChartSection(permissions, "measurements")}
                canReadEncounters={canReadSection(permissions.encounters)}
                encounters={encounters}
                rows={measurements}
                error={sectionErrors.measurements ?? null}
                selectedId={selectedRecordId}
                onSelectId={selectRecordInCurrentSection}
                onJumpToRecord={(sec, recId) => selectSection(sec, recId)}
                onChanged={loadClinicalRecord}
              />
            ) : activeSection === "declaredMedications" ? (
              <ClinicalMedicationsSection
                patientId={patientId}
                patientName={patientName}
                identityLine={identityLine}
                zone={zone}
                writable={canWriteChartSection(permissions, "declaredMedications")}
                canReadEncounters={canReadSection(permissions.encounters)}
                canWriteEncounters={canWriteChartSection(permissions, "encounters")}
                rows={declaredMedications}
                encounters={encounters}
                error={sectionErrors.declaredMedications ?? null}
                selectedId={selectedRecordId}
                onSelectId={selectRecordInCurrentSection}
                onJumpToRecord={(sec, recId) => selectSection(sec, recId)}
                onChanged={loadClinicalRecord}
              />
            ) : activeSection === "carePlans" ? (
              <ClinicalCarePlansSection
                patientId={patientId}
                patientName={patientName}
                zone={zone}
                writable={canWriteChartSection(permissions, "carePlans")}
                dentistryModuleActive={dentistryModuleActive}
                canReadEncounters={canReadSection(permissions.encounters)}
                canReadConditions={canReadSection(permissions.conditions)}
                encounters={encounters}
                conditions={conditions}
                rows={carePlans}
                error={sectionErrors.carePlans ?? null}
                selectedId={selectedRecordId}
                onSelectId={selectRecordInCurrentSection}
                onJumpToRecord={(sec, recId) => selectSection(sec, recId)}
                onChanged={loadClinicalRecord}
              />
            ) : activeSection === "diagnosticReports" ? (
              <ClinicalDiagnosticReportsSection
                patientId={patientId}
                patientName={patientName}
                zone={zone}
                writable={canWriteChartSection(permissions, "diagnosticReports")}
                dentistryModuleActive={dentistryModuleActive}
                canReadEncounters={canReadSection(permissions.encounters)}
                encounters={encounters}
                rows={diagnosticReports}
                error={sectionErrors.diagnosticReports ?? null}
                selectedId={selectedRecordId}
                onSelectId={selectRecordInCurrentSection}
                onJumpToRecord={(sec, recId) => selectSection(sec, recId)}
                onChanged={loadClinicalRecord}
              />
            ) : activeSection === "clinicalDocuments" ? (
              <ClinicalDocumentsSection
                patientId={patientId}
                patientName={patientName}
                identityLine={identityLine}
                birthDate={birthDate}
                zone={zone}
                role={role}
                canDraft={
                  clinicalDocumentPermissions?.clinicalDocumentsDraft === "granted"
                }
                pediatricsModuleActive={pediatricsModuleActive}
                dentistryModuleActive={dentistryModuleActive}
                rows={clinicalDocuments}
                identifiers={identifiers}
                appointments={appointments}
                encounters={encounters}
                error={sectionErrors.clinicalDocuments ?? null}
                selectedId={selectedRecordId}
                initialAppointmentId={initialAppointmentId}
                initialCreateType={initialCreateType}
                onSelectId={selectRecordInCurrentSection}
                onClearCreateIntent={clearCreateIntent}
                onChanged={loadClinicalRecord}
              />
            ) : activeSection === "specialtyTemplates" ? (
              <ClinicalSpecialtySection
                patientId={patientId}
                patientName={patientName}
                zone={zone}
                writable={canWriteChartSection(permissions, "specialtyTemplates")}
                canReadEncounters={canReadSection(permissions.encounters)}
                encounters={encounters}
                templates={specialtyTemplates}
                templateVersions={specialtyTemplateVersions}
                rows={specialtyRecords}
                error={sectionErrors.specialtyTemplates ?? null}
                selectedId={selectedRecordId}
                onSelectId={selectRecordInCurrentSection}
                onJumpToRecord={(sec, recId) => selectSection(sec, recId)}
                onChanged={loadClinicalRecord}
              />
            ) : activeSection === "pediatric" ? (
              <ClinicalPediatricSection
                patientId={patientId}
                patientName={patientName}
                identityLine={identityLine}
                birthDate={birthDate}
                zone={zone}
                canReadEncounters={canReadSection(permissions.encounters)}
                canWriteEncounters={
                  pediatricsModuleActive && canWriteChartSection(permissions, "encounters")
                }
                canReadConditions={canReadSection(permissions.conditions)}
                canReadAllergies={canReadSection(permissions.allergies)}
                canReadMeasurements={canReadSection(permissions.measurements)}
                canWriteMeasurements={
                  pediatricsModuleActive && canWriteChartSection(permissions, "measurements")
                }
                canReadImmunizations={canReadSection(permissions.immunizations)}
                canWriteImmunizations={
                  pediatricsModuleActive && canWriteChartSection(permissions, "immunizations")
                }
                moduleInactive={!pediatricsModuleActive}
                encounters={encounters}
                conditions={conditions}
                allergies={allergies}
                immunizations={immunizations}
                onJumpToRecord={(sec, recId) => selectSection(sec, recId || undefined)}
                onChanged={loadClinicalRecord}
              />
            ) : activeSection === "dental" ? (
              <ClinicalDentalSection
                patientId={patientId}
                patientName={patientName}
                patientBirthDate={birthDate}
                pediatricDentistryActive={pediatricDentistryActive}
                zone={zone}
                writable={dentistryModuleActive && canWriteChartSection(permissions, "dental")}
                moduleInactive={!dentistryModuleActive}
                canReadEncounters={canReadSection(permissions.encounters)}
                appointments={appointments}
                encounters={encounters}
                rows={dentalFindings}
                error={sectionErrors.specialtyTemplates ?? null}
                selectedFindingId={selectedRecordId}
                onSelectFindingId={selectRecordInCurrentSection}
                onJumpToRecord={(sec, recId) => selectSection(sec, recId)}
                onChanged={loadClinicalRecord}
              />
            ) : (
              <section
                className="chart-section-panel card"
                aria-labelledby="clinical-section-title"
              >
                <p id="clinical-section-title" className="clinical-empty muted" tabIndex={-1}>
                  No hay datos clínicos descargados o guardados en esta sección.
                </p>
              </section>
            )}
          </div>
        </div>
      )}

      {permissions && (
        <>
          <ClinicalNoteModal
            open={noteModalOpen}
            patientId={patientId}
            patientName={patientName}
            identityLine={identityLine}
            zone={zone}
            canReadEncounters={canReadSection(permissions.encounters)}
            encounters={encounters}
            editingRow={editingNoteRow}
            onClose={() => {
              setNoteModalOpen(false);
              setEditingNoteRow(null);
            }}
            onSaved={async () => {
              await loadClinicalRecord();
            }}
          />

          <ClinicalEncounterModal
            open={encounterModalOpen}
            patientId={patientId}
            patientName={patientName}
            identityLine={identityLine}
            zone={zone}
            canReadAllergies={canReadSection(permissions.allergies)}
            allergies={allergies}
            appointments={appointments}
            editingRow={editingEncounterRow}
            onClose={() => {
              setEncounterModalOpen(false);
              setEditingEncounterRow(null);
            }}
            onSaved={async () => {
              await loadClinicalRecord();
            }}
          />
        </>
      )}
    </article>
  );
}
