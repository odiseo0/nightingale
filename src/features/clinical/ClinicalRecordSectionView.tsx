import type { ProfessionalProfileView } from "../../shared/api/account";
import type { AppointmentState, EntityRow as AppointmentRow } from "../../shared/api/appointments";
import * as api from "../../shared/api/clinical";
import type { ClinicalDocumentView, DocumentType } from "../../shared/api/clinical-documents";
import type { IdentifierState } from "../../shared/api/patients";
import ClinicalCarePlansSection from "./ClinicalCarePlansSection";
import ClinicalDentalSection from "./ClinicalDentalSection";
import ClinicalDiagnosticReportsSection from "./ClinicalDiagnosticReportsSection";
import ClinicalDocumentsSection from "./ClinicalDocumentsSection";
import ClinicalHistoryPanel from "./ClinicalHistoryPanel";
import ClinicalMeasurementsSection from "./ClinicalMeasurementsSection";
import ClinicalMedicationsSection from "./ClinicalMedicationsSection";
import ClinicalOverviewPanel from "./ClinicalOverviewPanel";
import ClinicalPediatricSection from "./ClinicalPediatricSection";
import ClinicalProfileHub from "./ClinicalProfileHub";
import ClinicalSpecialtySection from "./ClinicalSpecialtySection";
import ClinicalVisitsSection from "./ClinicalVisitsSection";
import { canReadSection } from "./presentation";
import {
  CHART_SECTION_LABELS,
  canWriteChartSection,
  isProfileHubSection,
  type ChartSectionId,
} from "./record-helpers";

interface ClinicalRecordSectionViewProps {
  activeSection: ChartSectionId;
  sectionDenied: boolean;
  patientId: string;
  patientName: string;
  identityLine: string;
  birthDate: string | null;
  zone: string;
  locationCountry?: string | null;
  role: string;
  professional?: ProfessionalProfileView | null;
  permissions: api.ClinicalPermissions;
  clinicalDocumentPermissions: api.ClinicalDocumentPermissions | null;
  clinicalProfile: api.ClinicalProfileState | null;
  clinicalProfileView: api.EntityView<api.ClinicalProfileState> | null;
  conditions: api.EntityView<api.ConditionState>[];
  allergies: api.EntityView<api.AllergyState>[];
  conditionReview: api.SectionReviewView | null;
  allergyReview: api.SectionReviewView | null;
  encounters: api.EntityView<api.EncounterState>[];
  notes: api.EntityView<api.NoteState>[];
  antecedents: api.EntityView<api.AntecedentState>[];
  immunizations: api.EntityView<api.ImmunizationState>[];
  measurements: api.EntityView<api.MeasurementState>[];
  declaredMedications: api.EntityView<api.DeclaredMedicationState>[];
  carePlans: api.EntityView<api.CarePlanState>[];
  diagnosticReports: api.EntityView<api.DiagnosticReportState>[];
  specialtyTemplates: api.EntityView<api.SpecialtyTemplateState>[];
  specialtyTemplateVersions: api.SpecialtyTemplateState[];
  specialtyRecords: api.EntityView<api.SpecialtyRecordState>[];
  dentalFindings: api.EntityView<api.DentalFindingState>[];
  clinicalDocuments: ClinicalDocumentView[];
  identifiers: IdentifierState[];
  appointments: AppointmentRow<AppointmentState>[];
  lastVisit: api.LastVisitState | null;
  measurementsSummary: api.MeasurementState[];
  history: api.HistoryPage | null;
  sectionErrors: Partial<Record<ChartSectionId, string>>;
  selectedRecordId: string | null;
  hubScrollNonce: number;
  initialAppointmentId: string | null;
  initialCreateType: DocumentType | null;
  pediatricsModuleActive: boolean;
  adolescentModuleActive?: boolean;
  dentistryModuleActive: boolean;
  pediatricDentistryActive: boolean;
  generalMedicineMode?: boolean;
  hasPediatricHistory: boolean;
  informantLabels?: Record<string, string>;
  onSelectSection: (section: ChartSectionId, recordId?: string, fromHistory?: boolean) => void;
  onSelectRecordInCurrentSection: (recordId: string | null, options?: { replace?: boolean }) => void;
  onClearCreateIntent: () => void;
  onLoadClinicalRecord: (sections?: ChartSectionId[]) => Promise<void>;
  onOpenNoteModal: (row: api.EntityView<api.NoteState> | null) => void;
  onOpenEncounterModal: (row: api.EntityView<api.EncounterState> | null) => void;
  onOpenNewConsultation?: () => void;
  onOpenPediatricVisit?: (kind: "well_child" | "morbidity") => void;
}

export function ClinicalRecordSectionView({
  activeSection,
  sectionDenied,
  patientId,
  patientName,
  identityLine,
  birthDate,
  zone,
  locationCountry = null,
  role,
  professional = null,
  permissions,
  clinicalDocumentPermissions,
  clinicalProfile,
  clinicalProfileView,
  conditions,
  allergies,
  conditionReview,
  allergyReview,
  encounters,
  notes,
  antecedents,
  immunizations,
  measurements,
  declaredMedications,
  carePlans,
  diagnosticReports,
  specialtyTemplates,
  specialtyTemplateVersions,
  specialtyRecords,
  dentalFindings,
  clinicalDocuments,
  identifiers,
  appointments,
  lastVisit,
  measurementsSummary,
  history,
  sectionErrors,
  selectedRecordId,
  hubScrollNonce,
  initialAppointmentId,
  initialCreateType,
  pediatricsModuleActive,
  adolescentModuleActive = false,
  dentistryModuleActive,
  pediatricDentistryActive,
  generalMedicineMode = false,
  hasPediatricHistory,
  informantLabels,
  onSelectSection,
  onSelectRecordInCurrentSection,
  onClearCreateIntent,
  onLoadClinicalRecord,
  onOpenNoteModal,
  onOpenEncounterModal,
  onOpenNewConsultation,
  onOpenPediatricVisit,
}: ClinicalRecordSectionViewProps) {
  if (sectionDenied) {
    return (
      <section className="card chart-section-panel" role="alert">
        <h2 id="clinical-section-title" tabIndex={-1}>
          {CHART_SECTION_LABELS[activeSection]}
        </h2>
        <p className="muted">
          Acceso restringido a esta sección en la vista actual.
        </p>
      </section>
    );
  }

  if (activeSection === "overview") {
    return (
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
        measurements={measurements}
        diagnosticReports={diagnosticReports}
        dentalFindingsCount={dentalFindings.length}
        generalMedicineMode={generalMedicineMode}
        pediatricsModuleActive={pediatricsModuleActive}
        hasPediatricHistory={hasPediatricHistory}
        birthDate={birthDate}
        immunizations={immunizations}
        onSelectSection={(sec, recId) => onSelectSection(sec, recId)}
        onEditEncounter={(row) => onOpenEncounterModal(row)}
        onOpenNewConsultation={onOpenNewConsultation}
        onOpenPediatricVisit={onOpenPediatricVisit}
      />
    );
  }

  if (activeSection === "history") {
    return (
      <ClinicalHistoryPanel
        key={patientId}
        patientId={patientId}
        zone={zone}
        permissions={permissions}
        clinicalDocumentPermissions={clinicalDocumentPermissions}
        localHistory={history}
        localError={sectionErrors.history ?? null}
        encounters={encounters}
        notes={notes}
        conditions={conditions}
        allergies={allergies}
        measurements={measurements}
        antecedents={antecedents}
        immunizations={immunizations}
        declaredMedications={declaredMedications}
        carePlans={carePlans}
        diagnosticReports={diagnosticReports}
        clinicalDocuments={clinicalDocuments}
        specialtyRecords={specialtyRecords}
        specialtyTemplates={specialtyTemplates}
        specialtyTemplateVersions={specialtyTemplateVersions}
        clinicalProfile={clinicalProfile}
        onOpenReference={(targetSection, entityId) =>
          onSelectSection(targetSection, entityId || undefined, true)
        }
      />
    );
  }

  if (isProfileHubSection(activeSection)) {
    return (
      <ClinicalProfileHub
        patientId={patientId}
        patientName={patientName}
        identityLine={identityLine}
        birthDate={birthDate}
        pediatricsModuleActive={pediatricsModuleActive}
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
          onSelectSection(subSection, recId ?? undefined)
        }
        onJumpToRecord={(sec, recId) => onSelectSection(sec, recId)}
        onChanged={() =>
          onLoadClinicalRecord([
            "clinicalProfile",
            "allergies",
            "conditions",
            "antecedents",
            "immunizations",
          ])
        }
      />
    );
  }

  if (activeSection === "encounters" || activeSection === "notes") {
    return (
      <ClinicalVisitsSection
        section={activeSection}
        patientId={patientId}
        zone={zone}
        writable={canWriteChartSection(permissions, activeSection)}
        isOwner={role === "owner"}
        professional={professional}
        permissions={permissions}
        encounters={encounters}
        notes={notes}
        measurements={measurements}
        antecedents={antecedents}
        immunizations={immunizations}
        appointments={appointments}
        informantLabels={informantLabels}
        error={sectionErrors[activeSection] ?? null}
        selectedId={selectedRecordId}
        onSelectId={onSelectRecordInCurrentSection}
        onJumpToRecord={(sec, recId) => onSelectSection(sec, recId)}
        onChanged={() => onLoadClinicalRecord([activeSection])}
        onOpenCreate={() => {
          if (activeSection === "notes") {
            onOpenNoteModal(null);
          } else {
            onOpenEncounterModal(null);
          }
        }}
        onOpenEdit={(row) => {
          if (activeSection === "notes") {
            onOpenNoteModal(row as api.EntityView<api.NoteState>);
          } else {
            onOpenEncounterModal(row as api.EntityView<api.EncounterState>);
          }
        }}
      />
    );
  }

  if (activeSection === "measurements") {
    return (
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
        onSelectId={onSelectRecordInCurrentSection}
        onJumpToRecord={(sec, recId) => onSelectSection(sec, recId)}
        onChanged={() => onLoadClinicalRecord(["measurements"])}
      />
    );
  }

  if (activeSection === "declaredMedications") {
    return (
      <ClinicalMedicationsSection
        patientId={patientId}
        patientName={patientName}
        identityLine={identityLine}
        birthDate={birthDate}
        zone={zone}
        writable={canWriteChartSection(permissions, "declaredMedications")}
        canReadEncounters={canReadSection(permissions.encounters)}
        canWriteEncounters={canWriteChartSection(permissions, "encounters")}
        canReadDocuments={clinicalDocumentPermissions?.clinicalDocumentsRead === "granted"}
        rows={declaredMedications}
        encounters={encounters}
        clinicalDocuments={clinicalDocuments}
        error={sectionErrors.declaredMedications ?? null}
        selectedId={selectedRecordId}
        onSelectId={onSelectRecordInCurrentSection}
        onJumpToRecord={(sec, recId) => onSelectSection(sec, recId)}
        onChanged={() => onLoadClinicalRecord(["declaredMedications", "encounters"])}
      />
    );
  }

  if (activeSection === "carePlans") {
    return (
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
        onSelectId={onSelectRecordInCurrentSection}
        onJumpToRecord={(sec, recId) => onSelectSection(sec, recId)}
        onChanged={() => onLoadClinicalRecord(["carePlans"])}
      />
    );
  }

  if (activeSection === "diagnosticReports") {
    return (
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
        onSelectId={onSelectRecordInCurrentSection}
        onJumpToRecord={(sec, recId) => onSelectSection(sec, recId)}
        onChanged={() => onLoadClinicalRecord(["diagnosticReports"])}
      />
    );
  }

  if (activeSection === "clinicalDocuments") {
    return (
      <ClinicalDocumentsSection
        key={patientId}
        patientId={patientId}
        patientName={patientName}
        identityLine={identityLine}
        birthDate={birthDate}
        zone={zone}
        locationCountry={locationCountry}
        role={role}
        canDraft={clinicalDocumentPermissions?.clinicalDocumentsDraft === "granted"}
        canReadEncounters={canReadSection(permissions.encounters) && !sectionErrors.encounters}
        pediatricsModuleActive={pediatricsModuleActive}
        dentistryModuleActive={dentistryModuleActive}
        rows={clinicalDocuments}
        identifiers={identifiers}
        appointments={appointments}
        encounters={encounters}
        measurements={measurements}
        error={sectionErrors.clinicalDocuments ?? null}
        selectedId={selectedRecordId}
        initialAppointmentId={initialAppointmentId}
        initialCreateType={initialCreateType}
        onSelectId={onSelectRecordInCurrentSection}
        onClearCreateIntent={onClearCreateIntent}
        onChanged={() => onLoadClinicalRecord(["clinicalDocuments"])}
      />
    );
  }

  if (activeSection === "specialtyTemplates") {
    return (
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
        onSelectId={onSelectRecordInCurrentSection}
        onJumpToRecord={(sec, recId) => onSelectSection(sec, recId)}
        onChanged={() => onLoadClinicalRecord(["specialtyTemplates"])}
      />
    );
  }

  if (activeSection === "pediatric") {
    return (
      <ClinicalPediatricSection
        patientId={patientId}
        patientName={patientName}
        identityLine={identityLine}
        birthDate={birthDate}
        sexAtBirth={clinicalProfile?.sexAtBirth ?? null}
        zone={zone}
        locationCountry={locationCountry}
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
        adolescentModuleActive={adolescentModuleActive}
        role={role}
        encounters={encounters}
        conditions={conditions}
        allergies={allergies}
        immunizations={immunizations}
        measurements={measurements}
        hasProvisionalProfile={Boolean(clinicalProfileView?.provisional)}
        onJumpToRecord={(sec, recId) => onSelectSection(sec, recId || undefined)}
        onChanged={() =>
          onLoadClinicalRecord([
            "encounters",
            "measurements",
            "immunizations",
            "clinicalProfile",
          ])
        }
        onOpenPediatricVisit={onOpenPediatricVisit}
      />
    );
  }

  if (activeSection === "dental") {
    return (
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
        error={sectionErrors.dental ?? null}
        selectedFindingId={selectedRecordId}
        onSelectFindingId={onSelectRecordInCurrentSection}
        onJumpToRecord={(sec, recId) => onSelectSection(sec, recId)}
        onChanged={() => onLoadClinicalRecord(["dental"])}
      />
    );
  }

  return (
    <section
      className="chart-section-panel card"
      aria-labelledby="clinical-section-title"
    >
      <p id="clinical-section-title" className="clinical-empty muted" tabIndex={-1}>
        No hay datos clínicos descargados o guardados en esta sección.
      </p>
    </section>
  );
}
