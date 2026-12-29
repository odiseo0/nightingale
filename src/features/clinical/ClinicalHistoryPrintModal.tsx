import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { CircleNotch, Printer } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import type { AccountView, ProfessionalProfileView, SpecialtyModule } from "../../shared/api/account";
import {
  listDentalLabOrders,
  listDentalPeriodontalCharts,
  listDentalSessionNotes,
  listEncounterAddenda,
  listEncounterDiagnoses,
  listGeneralPhysicalExams,
  listPediatricAdolescentAssessments,
  listPediatricDevelopment,
  listPediatricPhysicalExams,
  listPediatricScreenings,
  type AllergyState,
  type AntecedentState,
  type CarePlanState,
  type ClinicalPermissions,
  type ClinicalProfileState,
  type ConditionState,
  type DeclaredMedicationState,
  type DentalFindingState,
  type DentalLabOrderState,
  type DentalPeriodontalChartState,
  type DentalSessionNoteState,
  type DiagnosticReportState,
  type EncounterAddendumState,
  type EncounterDiagnosisState,
  type EncounterState,
  type EntityView,
  type GeneralPhysicalExamState,
  type ImmunizationState,
  type MeasurementState,
  type NoteState,
  type PediatricAdolescentAssessmentState,
  type PediatricDevelopmentState,
  type PediatricPhysicalExamState,
  type PediatricScreeningState,
  type SectionReviewView,
} from "../../shared/api/clinical";
import type { IdentifierState, ProfileState } from "../../shared/api/patients";
import { ClinicalHistorySheet } from "./ClinicalHistorySheet";
import {
  availableHistoryPrintModes,
  countConfidentialRecords,
  HISTORY_PRINT_MODE_LABELS,
  resolveDefaultHistoryPrintMode,
  type HistoryPrintSpecialtyMode,
} from "./history-print-helpers";
import { canReadSection } from "./presentation";

interface Props {
  open: boolean;
  patientId: string;
  patientName: string;
  patientProfile: ProfileState | null;
  identifiers: IdentifierState[];
  legalGuardianSummary: string | null;
  account: AccountView | null;
  professional?: ProfessionalProfileView | null;
  zone: string;
  role: string;
  enabledSpecialtyModules: SpecialtyModule[];
  hasPediatricHistory: boolean;
  hasDentalHistory: boolean;
  permissions: ClinicalPermissions;
  clinicalProfile: ClinicalProfileState | null;
  allergies: EntityView<AllergyState>[];
  allergyReview: SectionReviewView | null;
  conditions: EntityView<ConditionState>[];
  conditionReview: SectionReviewView | null;
  antecedents: EntityView<AntecedentState>[];
  measurements: EntityView<MeasurementState>[];
  immunizations: EntityView<ImmunizationState>[];
  declaredMedications: EntityView<DeclaredMedicationState>[];
  carePlans: EntityView<CarePlanState>[];
  diagnosticReports: EntityView<DiagnosticReportState>[];
  encounters: EntityView<EncounterState>[];
  notes: EntityView<NoteState>[];
  dentalFindings: EntityView<DentalFindingState>[];
  onClose: () => void;
}

/** Modal de vista previa e impresión formal de Historia Clínica (General, Pediatría y Odontología). */
export default function ClinicalHistoryPrintModal({
  open,
  patientId,
  patientName,
  patientProfile,
  identifiers,
  legalGuardianSummary,
  account,
  professional = null,
  zone,
  role,
  enabledSpecialtyModules,
  hasPediatricHistory,
  hasDentalHistory,
  permissions,
  clinicalProfile,
  allergies,
  allergyReview,
  conditions,
  conditionReview,
  antecedents,
  measurements,
  immunizations,
  declaredMedications,
  carePlans,
  diagnosticReports,
  encounters,
  notes,
  dentalFindings,
  onClose,
}: Props) {
  const isOwner = role === "owner";
  const modes = useMemo(
    () =>
      availableHistoryPrintModes(
        enabledSpecialtyModules,
        hasPediatricHistory,
        hasDentalHistory,
      ),
    [enabledSpecialtyModules, hasPediatricHistory, hasDentalHistory],
  );
  const defaultMode = useMemo(
    () =>
      resolveDefaultHistoryPrintMode(
        enabledSpecialtyModules,
        hasPediatricHistory,
        hasDentalHistory,
      ),
    [enabledSpecialtyModules, hasPediatricHistory, hasDentalHistory],
  );

  const [selectedMode, setSelectedMode] = useState<HistoryPrintSpecialtyMode>(defaultMode);
  const [encounterLimit, setEncounterLimit] = useState<number | null>(null);
  const [includeConfidential, setIncludeConfidential] = useState(false);
  const [issuedAtIso, setIssuedAtIso] = useState<string>(() => new Date().toISOString());
  const [loadingExtra, setLoadingExtra] = useState(false);

  const [physicalExams, setPhysicalExams] = useState<EntityView<PediatricPhysicalExamState>[]>([]);
  const [developments, setDevelopments] = useState<EntityView<PediatricDevelopmentState>[]>([]);
  const [screenings, setScreenings] = useState<EntityView<PediatricScreeningState>[]>([]);
  const [adolescentAssessments, setAdolescentAssessments] = useState<
    EntityView<PediatricAdolescentAssessmentState>[]
  >([]);
  const [periodontalCharts, setPeriodontalCharts] = useState<
    EntityView<DentalPeriodontalChartState>[]
  >([]);
  const [dentalSessions, setDentalSessions] = useState<EntityView<DentalSessionNoteState>[]>([]);
  const [dentalLabOrders, setDentalLabOrders] = useState<EntityView<DentalLabOrderState>[]>([]);
  const [encounterDiagnoses, setEncounterDiagnoses] = useState<EntityView<EncounterDiagnosisState>[]>([]);
  const [encounterAddenda, setEncounterAddenda] = useState<EntityView<EncounterAddendumState>[]>([]);
  const [generalPhysicalExams, setGeneralPhysicalExams] = useState<EntityView<GeneralPhysicalExamState>[]>([]);

  useEffect(() => {
    if (!open) {
      setPhysicalExams([]);
      setDevelopments([]);
      setScreenings([]);
      setAdolescentAssessments([]);
      setPeriodontalCharts([]);
      setDentalSessions([]);
      setDentalLabOrders([]);
      setEncounterDiagnoses([]);
      setEncounterAddenda([]);
      setGeneralPhysicalExams([]);
      setLoadingExtra(false);
      return;
    }
    setSelectedMode(defaultMode);
    setIncludeConfidential(false);
    setEncounterLimit(null);
    setIssuedAtIso(new Date().toISOString());
  }, [open, defaultMode, patientId]);

  useEffect(() => {
    setPhysicalExams([]);
    setDevelopments([]);
    setScreenings([]);
    setAdolescentAssessments([]);
    setPeriodontalCharts([]);
    setDentalSessions([]);
    setDentalLabOrders([]);
    setEncounterDiagnoses([]);
    setEncounterAddenda([]);
    setGeneralPhysicalExams([]);
  }, [patientId]);

  useEffect(() => {
    if (!open) return;
    document.body.classList.add("ch-printing-history");
    return () => {
      document.body.classList.remove("ch-printing-history");
    };
  }, [open]);

  useEffect(() => {
    if (!open || !patientId) {
      return;
    }
    const canReadPed = canReadSection(permissions.encounters);
    const canReadDental = canReadSection(permissions.specialtyTemplates);
    const loadGeneral = canReadPed;
    const loadPed =
      canReadPed && (modes.includes("pediatric") || modes.includes("pediatric_dentistry"));
    const loadDental =
      canReadDental && (modes.includes("dental") || modes.includes("pediatric_dentistry"));
    if (!loadGeneral) {
      setEncounterDiagnoses([]);
      setEncounterAddenda([]);
      setGeneralPhysicalExams([]);
    }
    if (!loadPed) {
      setPhysicalExams([]);
      setDevelopments([]);
      setScreenings([]);
      setAdolescentAssessments([]);
    }
    if (!loadDental) {
      setPeriodontalCharts([]);
      setDentalSessions([]);
      setDentalLabOrders([]);
    }
    if (!loadGeneral && !loadPed && !loadDental) {
      setLoadingExtra(false);
      return;
    }
    let cancelled = false;

    setLoadingExtra(true);
    void Promise.all([
      loadGeneral ? listEncounterDiagnoses(patientId, null, false).catch(() => []) : Promise.resolve([]),
      loadGeneral ? listEncounterAddenda(patientId, null, false).catch(() => []) : Promise.resolve([]),
      loadGeneral ? listGeneralPhysicalExams(patientId, false).catch(() => []) : Promise.resolve([]),
      loadPed ? listPediatricPhysicalExams(patientId).catch(() => []) : Promise.resolve([]),
      loadPed ? listPediatricDevelopment(patientId).catch(() => []) : Promise.resolve([]),
      loadPed ? listPediatricScreenings(patientId).catch(() => []) : Promise.resolve([]),
      loadPed
        ? listPediatricAdolescentAssessments(patientId).catch(() => [])
        : Promise.resolve([]),
      loadDental ? listDentalPeriodontalCharts(patientId).catch(() => []) : Promise.resolve([]),
      loadDental ? listDentalSessionNotes(patientId).catch(() => []) : Promise.resolve([]),
      loadDental ? listDentalLabOrders(patientId).catch(() => []) : Promise.resolve([]),
    ])
      .then(([dxRows, addRows, genExams, exams, devs, scrs, ados, perios, sessions, labs]) => {
        if (cancelled) return;
        setEncounterDiagnoses(dxRows);
        setEncounterAddenda(addRows);
        setGeneralPhysicalExams(genExams);
        setPhysicalExams(exams);
        setDevelopments(devs);
        setScreenings(scrs);
        setAdolescentAssessments(ados);
        setPeriodontalCharts(perios);
        setDentalSessions(sessions);
        setDentalLabOrders(labs);
      })
      .finally(() => {
        if (!cancelled) setLoadingExtra(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, patientId, permissions.encounters, permissions.specialtyTemplates, modes]);

  const includeAdolescentInMode =
    selectedMode === "pediatric" || selectedMode === "pediatric_dentistry";
  const hiddenConfidentialCount = useMemo(
    () =>
      countConfidentialRecords({
        encounters,
        notes,
        adolescentAssessments,
        encounterDiagnoses,
        encounterAddenda,
        canReadEncounters: canReadSection(permissions.encounters),
        canReadNotes: canReadSection(permissions.notes),
        includeAdolescent: includeAdolescentInMode,
      }),
    [encounters, notes, adolescentAssessments, encounterDiagnoses, encounterAddenda, permissions.encounters, permissions.notes, includeAdolescentInMode],
  );

  const sheetProps = {
    mode: selectedMode,
    issuedAtIso,
    account,
    professional,
    zone,
    patientName,
    patientProfile,
    identifiers,
    legalGuardianSummary,
    permissions,
    isOwner,
    includeConfidential,
    hiddenConfidentialCount,
    encounterLimit,
    clinicalProfile,
    allergies,
    allergyReview,
    conditions,
    conditionReview,
    antecedents,
    measurements,
    immunizations,
    declaredMedications,
    carePlans,
    diagnosticReports,
    encounters,
    notes,
    encounterDiagnoses,
    encounterAddenda,
    generalPhysicalExams,
    dentalFindings,
    physicalExams,
    developments,
    screenings,
    adolescentAssessments,
    periodontalCharts,
    dentalSessions,
    dentalLabOrders,
  };

  return (
    <>
      <Modal
        open={open}
        title="Historia clínica imprimible"
        maxWidth={860}
        closedBy="any"
        onClose={onClose}
        footer={
          <>
            <button type="button" className="btn" onClick={onClose}>
              Cerrar
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={loadingExtra}
              onClick={() => window.print()}
            >
              {loadingExtra ? (
                <CircleNotch size={16} className="spin" aria-hidden="true" />
              ) : (
                <Printer size={16} aria-hidden="true" />
              )}
              {loadingExtra ? "Preparando anexo…" : "Imprimir / Guardar PDF"}
            </button>
          </>
        }
      >
        <div className="ch-toolbar no-print">
          {modes.length > 1 && (
            <div className="group" role="group" aria-label="Formato de historia clínica">
              {modes.map((modeOption) => (
                <button
                  key={modeOption}
                  type="button"
                  className="btn small-button"
                  aria-pressed={selectedMode === modeOption}
                  onClick={() => setSelectedMode(modeOption)}
                >
                  {HISTORY_PRINT_MODE_LABELS[modeOption]}
                </button>
              ))}
            </div>
          )}

          <div className="group" role="group" aria-label="Alcance de atenciones">
            <button
              type="button"
              className="btn small-button"
              aria-pressed={encounterLimit === null}
              onClick={() => setEncounterLimit(null)}
            >
              Todas las atenciones
            </button>
            <button
              type="button"
              className="btn small-button"
              aria-pressed={encounterLimit === 5}
              onClick={() => setEncounterLimit(5)}
            >
              Últimas 5
            </button>
          </div>

          {isOwner && hiddenConfidentialCount > 0 && (
            <label className="ch-confidential-toggle small">
              <input
                type="checkbox"
                checked={includeConfidential}
                onChange={(e) => setIncludeConfidential(e.target.checked)}
              />
              <span>
                Incluir registros confidenciales LOPNNA (
                <span className="tabular">{hiddenConfidentialCount}</span>)
              </span>
            </label>
          )}
        </div>

        {isOwner && hiddenConfidentialCount > 0 && !includeConfidential && (
          <p className="notice small no-print" role="status">
            Se omiten <strong className="tabular">{hiddenConfidentialCount}</strong> registros
            confidenciales LOPNNA en la copia impresa (no se indica su existencia en el papel/PDF).
          </p>
        )}

        {isOwner && includeConfidential && (
          <p className="notice small no-print" role="alert">
            <strong>Advertencia LOPNNA:</strong> esta impresión incluirá registros confidenciales
            del adolescente. Uso estrictamente prohibido para entregar a padres, representantes o
            terceros sin consentimiento legal correspondiente.
          </p>
        )}

        <div className="ch-preview-stage">
          <ClinicalHistorySheet {...sheetProps} />
        </div>
      </Modal>

      {open &&
        createPortal(
          <div className="ch-print-portal" aria-hidden="true">
            <ClinicalHistorySheet {...sheetProps} />
          </div>,
          document.body,
        )}
    </>
  );
}
