import type { AccountView, ProfessionalProfileView } from "../../shared/api/account";
import type {
  AllergyState,
  AntecedentState,
  CarePlanState,
  ClinicalPermissions,
  ClinicalProfileState,
  ConditionState,
  DeclaredMedicationState,
  DentalFindingState,
  DentalLabOrderState,
  DentalPeriodontalChartState,
  DentalSessionNoteState,
  DiagnosticReportState,
  EncounterDiagnosisState,
  EncounterState,
  EntityView,
  GeneralPhysicalExamState,
  ImmunizationState,
  MeasurementState,
  NoteState,
  PediatricAdolescentAssessmentState,
  PediatricDevelopmentState,
  PediatricPhysicalExamState,
  PediatricScreeningState,
  SectionReviewView,
} from "../../shared/api/clinical";
import type { IdentifierState, ProfileState } from "../../shared/api/patients";
import { safeFormatDateTime, safeTimeZone } from "../../shared/ui/format";
import { civilToday } from "../appointments/presentation";
import {
  formatAdministrativeExactAge,
  formatMedicalRecordNumber,
  PEDIATRIC_AGE_STAGE_LABELS,
  pediatricAgeStageOf,
} from "../patients/directory-helpers";
import {
  ClinicalHistoryDentalAnnex,
  ClinicalHistoryPediatricAnnex,
} from "./ClinicalHistoryAnnexes";
import {
  CARE_PLAN_STATUS_LABELS,
  MEDICATION_REVIEW_LABELS,
  parseEncounterIndications,
} from "./care-helpers";
import {
  GENERAL_EXAM_STATUS_LABELS,
  GENERAL_EXAM_SYSTEMS,
} from "./consultation-helpers";
import {
  buildPediatricGrowthRows,
  filterPrintableAdolescentAssessments,
  filterPrintableAllergies,
  filterPrintableConditions,
  filterPrintableEncounterDiagnoses,
  filterPrintableEncounters,
  filterPrintableNotes,
  filterPrintableValid,
  formatIdentifiersSummary,
  formatPracticeLocation,
  HISTORY_PRINT_TITLES,
  summarizeLatestMeasurements,
  type HistoryPrintSpecialtyMode,
} from "./history-print-helpers";
import { canReadSection } from "./presentation";
import {
  ALLERGY_REACTION_SEVERITY_LABELS,
  ALLERGY_TYPE_LABELS,
  BLOOD_TYPE_RH_LABELS,
  CONDITION_CLINICAL_STATUS_LABELS,
  CONDITION_VERIFICATION_STATUS_LABELS,
  DELIVERY_MODE_LABELS,
  formatClinicalShortDate,
  SEX_AT_BIRTH_LABELS,
  SOURCE_TYPE_LABELS,
} from "./record-helpers";
import { ANTECEDENT_CATEGORY_LABELS } from "./visit-helpers";
import { REPORT_KIND_LABELS, REPORT_STATUS_LABELS } from "./report-helpers";

const ENCOUNTER_KIND_LABELS: Record<string, string> = {
  well_child: "Control Niño Sano",
  morbidity: "Morbilidad",
  general: "Atención general",
};

export interface ClinicalHistorySheetProps {
  mode: HistoryPrintSpecialtyMode;
  issuedAtIso: string;
  account: AccountView | null;
  professional?: ProfessionalProfileView | null;
  zone: string;
  patientName: string;
  patientProfile: ProfileState | null;
  identifiers: IdentifierState[];
  legalGuardianSummary: string | null;
  permissions: ClinicalPermissions;
  isOwner: boolean;
  includeConfidential: boolean;
  hiddenConfidentialCount: number;
  encounterLimit: number | null;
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
  encounterDiagnoses?: EntityView<EncounterDiagnosisState>[];
  generalPhysicalExams?: EntityView<GeneralPhysicalExamState>[];
  dentalFindings: EntityView<DentalFindingState>[];
  physicalExams: EntityView<PediatricPhysicalExamState>[];
  developments: EntityView<PediatricDevelopmentState>[];
  screenings: EntityView<PediatricScreeningState>[];
  adolescentAssessments: EntityView<PediatricAdolescentAssessmentState>[];
  periodontalCharts: EntityView<DentalPeriodontalChartState>[];
  dentalSessions: EntityView<DentalSessionNoteState>[];
  dentalLabOrders: EntityView<DentalLabOrderState>[];
}

function formatSheetDateTime(instant: string | null | undefined, zone: string): string {
  return safeFormatDateTime(instant, "es-VE", {
    timeZone: safeTimeZone(zone),
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ClinicalHistorySheet(props: ClinicalHistorySheetProps) {
  const {
    mode,
    issuedAtIso,
    account,
    zone,
    patientName,
    patientProfile,
    identifiers,
    legalGuardianSummary,
    permissions,
    isOwner,
    includeConfidential,
    hiddenConfidentialCount: _hiddenConfidentialCount,
    encounterLimit,
    clinicalProfile,
  } = props;

  const canReadProfile = canReadSection(permissions.clinicalProfile);
  const canReadAllergies = canReadSection(permissions.allergies);
  const canReadConditions = canReadSection(permissions.conditions);
  const canReadAntecedents = canReadSection(permissions.antecedents);
  const canReadMeasurements = canReadSection(permissions.measurements);
  const canReadImmunizations = canReadSection(permissions.immunizations);
  const canReadMedications = canReadSection(permissions.declaredMedications);
  const canReadCarePlans = canReadSection(permissions.carePlans);
  const canReadDiagnosticReports = canReadSection(permissions.diagnosticReports);
  const canReadEncounters = canReadSection(permissions.encounters);
  const canReadNotes = canReadSection(permissions.notes);
  const canReadDental = canReadSection(permissions.specialtyTemplates);

  const showPediatric = mode === "pediatric" || mode === "pediatric_dentistry";
  const showDental = mode === "dental" || mode === "pediatric_dentistry";
  let nextSectionNumber = 1;
  const sectionNum = () => nextSectionNumber++;

  const todayIso = civilToday(zone);
  const issuedAt = formatSheetDateTime(issuedAtIso, zone);
  const mrn = formatMedicalRecordNumber(patientProfile?.medicalRecordNumber);
  const birthDate = patientProfile?.birthDate ?? (canReadProfile ? clinicalProfile?.birthDate ?? null : null);
  const exactAge = birthDate ? formatAdministrativeExactAge(birthDate, todayIso) : null;
  const ageStage = showPediatric && birthDate ? pediatricAgeStageOf(birthDate, todayIso) : null;
  const practiceLocation = formatPracticeLocation(account);
  const docTitle = HISTORY_PRINT_TITLES[mode];
  const phoneText = patientProfile?.phone?.trim()
    ? `${patientProfile.phoneCode?.trim() ? `${patientProfile.phoneCode.trim()} ` : ""}${patientProfile.phone.trim()}`
    : "Sin teléfono directo";

  const printableAllergies = canReadAllergies ? filterPrintableAllergies(props.allergies) : [];
  const printableConditions = canReadConditions ? filterPrintableConditions(props.conditions) : [];
  const printableAntecedents = canReadAntecedents ? filterPrintableValid(props.antecedents) : [];
  const printableMeasurements = canReadMeasurements ? filterPrintableValid(props.measurements) : [];
  const latestMeasurements = summarizeLatestMeasurements(printableMeasurements);
  const growthRows = showPediatric ? buildPediatricGrowthRows(printableMeasurements, 10, zone) : [];
  const printableImmunizations = canReadImmunizations
    ? filterPrintableValid(props.immunizations).sort((a, b) =>
        (b.occurrenceDate ?? "").localeCompare(a.occurrenceDate ?? ""),
      )
    : [];
  const printableMedications = canReadMedications ? filterPrintableValid(props.declaredMedications) : [];
  const printableCarePlans = canReadCarePlans ? filterPrintableValid(props.carePlans) : [];
  const printableReports = canReadDiagnosticReports
    ? filterPrintableValid(props.diagnosticReports).sort((a, b) =>
        (b.issuedDate ?? b.sampleDate ?? "").localeCompare(a.issuedDate ?? a.sampleDate ?? ""),
      )
    : [];
  const allPrintableEncounters = canReadEncounters
    ? filterPrintableEncounters(props.encounters, { isOwner, includeConfidential })
    : [];
  const displayedEncounters =
    encounterLimit !== null ? allPrintableEncounters.slice(0, encounterLimit) : allPrintableEncounters;
  const printableNotes = canReadNotes
    ? filterPrintableNotes(props.notes, { isOwner, includeConfidential })
    : [];
  const printableEncounterDiagnoses = canReadEncounters
    ? filterPrintableEncounterDiagnoses(props.encounterDiagnoses ?? [], {
        isOwner,
        includeConfidential,
      })
    : [];
  const diagnosesByEncounter = new Map<string, EncounterDiagnosisState[]>();
  for (const dx of printableEncounterDiagnoses) {
    const bucket = diagnosesByEncounter.get(dx.encounterId) ?? [];
    bucket.push(dx);
    diagnosesByEncounter.set(dx.encounterId, bucket);
  }
  const printableGeneralExams = canReadEncounters
    ? filterPrintableValid(props.generalPhysicalExams ?? [])
    : [];
  const generalExamByEncounter = new Map<string, GeneralPhysicalExamState>();
  for (const ex of printableGeneralExams) {
    if (ex.encounterId) generalExamByEncounter.set(ex.encounterId, ex);
  }
  const prof = props.professional ?? null;
  const profCredentialsLine = [
    prof?.specialtyTitle?.trim(),
    prof?.licenseMpps?.trim() ? `MPPS ${prof.licenseMpps.trim()}` : null,
    prof?.medicalBoardNumber?.trim() ? `CM ${prof.medicalBoardNumber.trim()}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const printableExams =
    showPediatric && canReadEncounters
      ? filterPrintableValid(props.physicalExams).sort((a, b) =>
          (b.examinedAt ?? "").localeCompare(a.examinedAt ?? ""),
        )
      : [];
  const latestExam = printableExams[0] ?? null;

  const printableDevelopments =
    showPediatric && canReadEncounters
      ? filterPrintableValid(props.developments).sort((a, b) =>
          (b.assessedAt ?? "").localeCompare(a.assessedAt ?? ""),
        )
      : [];
  const latestDevelopment = printableDevelopments[0] ?? null;

  const printableScreenings =
    showPediatric && canReadEncounters
      ? filterPrintableValid(props.screenings).sort((a, b) =>
          (b.screenedAt ?? "").localeCompare(a.screenedAt ?? ""),
        )
      : [];

  const printableAdolescent =
    showPediatric && canReadEncounters
      ? filterPrintableAdolescentAssessments(props.adolescentAssessments, {
          isOwner,
          includeConfidential,
        })
      : [];

  const printableDentalFindings =
    showDental && canReadDental
      ? filterPrintableValid(props.dentalFindings).sort((a, b) => a.toothFdi - b.toothFdi)
      : [];
  const printablePerioCharts =
    showDental && canReadDental
      ? filterPrintableValid(props.periodontalCharts).sort((a, b) =>
          (b.chartedAt ?? "").localeCompare(a.chartedAt ?? ""),
        )
      : [];
  const latestPerioChart = printablePerioCharts[0] ?? null;
  const printableDentalSessions =
    showDental && canReadDental
      ? filterPrintableValid(props.dentalSessions).sort((a, b) =>
          (b.sessionAt ?? "").localeCompare(a.sessionAt ?? ""),
        )
      : [];
  const printableLabOrders =
    showDental && canReadDental
      ? filterPrintableValid(props.dentalLabOrders).sort((a, b) =>
          (b.sentDate ?? b.promisedDate ?? "").localeCompare(a.sentDate ?? a.promisedDate ?? ""),
        )
      : [];

  return (
    <article className="ch-sheet" aria-label={docTitle}>
      <header className="ch-header">
        <div>
          <p className="ch-eyebrow">{account?.displayName?.trim() || "Consultorio clínico"}</p>
          {practiceLocation && <p className="ch-submeta">{practiceLocation}</p>}
          {(prof?.publicName?.trim() || profCredentialsLine || prof?.professionalSubtitle?.trim()) && (
            <p className="history-print-credentials">
              {[prof?.publicName?.trim(), prof?.professionalSubtitle?.trim()]
                .filter(Boolean)
                .join(" · ")}
              {(prof?.publicName?.trim() || prof?.professionalSubtitle?.trim()) && profCredentialsLine
                ? " · "
                : ""}
              {profCredentialsLine ? <span className="tabular">{profCredentialsLine}</span> : null}
            </p>
          )}
          <h2 className="ch-title">{docTitle}</h2>
        </div>
        <dl className="ch-header-meta">
          <div>
            <dt>N° de expediente</dt>
            <dd className="tabular">{mrn.text}</dd>
          </div>
          <div>
            <dt>Emisión</dt>
            <dd className="tabular">{issuedAt}</dd>
          </div>
          <div>
            <dt>Estado</dt>
            <dd>{patientProfile?.status === "inactive" ? "Inactivo" : "Activo"}</dd>
          </div>
        </dl>
      </header>

      <section className="ch-section" aria-label="Identificación del paciente">
        <h3 className="ch-section-title">{sectionNum()}. Identificación del paciente</h3>
        <dl className="ch-id-grid">
          <div>
            <dt>Nombre completo</dt>
            <dd>{patientName}</dd>
          </div>
          <div>
            <dt>Fecha de nacimiento y edad</dt>
            <dd className="tabular">
              {birthDate ? formatClinicalShortDate(birthDate, zone) : "Sin registrar"}
              {exactAge ? ` · ${exactAge}` : ""}
            </dd>
          </div>
          {showPediatric && ageStage && (
            <div>
              <dt>Etapa etaria</dt>
              <dd>{PEDIATRIC_AGE_STAGE_LABELS[ageStage]}</dd>
            </div>
          )}
          {canReadProfile && (
            <>
              <div>
                <dt>Sexo al nacer</dt>
                <dd>
                  {clinicalProfile?.sexAtBirth
                    ? SEX_AT_BIRTH_LABELS[clinicalProfile.sexAtBirth]
                    : "Sin registrar"}
                </dd>
              </div>
              <div>
                <dt>Grupo sanguíneo y Rh</dt>
                <dd>
                  {clinicalProfile?.bloodTypeRh
                    ? BLOOD_TYPE_RH_LABELS[clinicalProfile.bloodTypeRh]
                    : "Sin registrar"}
                </dd>
              </div>
            </>
          )}
          <div>
            <dt>Documento de identidad</dt>
            <dd className="tabular">{formatIdentifiersSummary(identifiers)}</dd>
          </div>
          <div>
            <dt>Teléfono directo</dt>
            <dd className="tabular">{phoneText}</dd>
          </div>
          <div>
            <dt>Domicilio</dt>
            <dd>{patientProfile?.homeAddress?.trim() || "Sin registrar"}</dd>
          </div>
          {legalGuardianSummary && (
            <div>
              <dt>Representante legal</dt>
              <dd>{legalGuardianSummary}</dd>
            </div>
          )}
        </dl>
      </section>

      {(canReadAllergies || canReadConditions) && (
        <section className="ch-section" aria-label="Seguridad clínica">
          <h3 className="ch-section-title">{sectionNum()}. Seguridad clínica: Alergias y condiciones</h3>
          <div className="ch-safety-grid">
            {canReadAllergies && (
              <div className="ch-safety-card">
                <h4>Alergias e intolerancias</h4>
                {printableAllergies.length === 0 ? (
                  <p className="ch-empty">
                    {props.allergyReview?.review.informationStatus === "none_known"
                      ? "Sin alergias conocidas (revisado)."
                      : "Sin registros de alergias."}
                  </p>
                ) : (
                  <ul className="ch-compact-list">
                    {printableAllergies.map((item) => (
                      <li key={item.allergyId}>
                        <strong>{item.substance}</strong> · {ALLERGY_TYPE_LABELS[item.type]}
                        {item.reactionSeverity
                          ? ` · Severidad: ${ALLERGY_REACTION_SEVERITY_LABELS[item.reactionSeverity]}`
                          : ""}
                        {item.reactionDescription ? ` — ${item.reactionDescription}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {canReadConditions && (
              <div className="ch-safety-card">
                <h4>Condiciones registradas</h4>
                {printableConditions.length === 0 ? (
                  <p className="ch-empty">
                    {props.conditionReview?.review.informationStatus === "none_known"
                      ? "Sin condiciones conocidas (revisado)."
                      : "Sin registros de condiciones."}
                  </p>
                ) : (
                  <ul className="ch-compact-list">
                    {printableConditions.map((item) => (
                      <li key={item.conditionId}>
                        <strong>{item.name}</strong>
                        {item.icd10Code ? <span className="tabular"> ({item.icd10Code})</span> : null} ·{" "}
                        {CONDITION_CLINICAL_STATUS_LABELS[item.clinicalStatus]} ·{" "}
                        {CONDITION_VERIFICATION_STATUS_LABELS[item.verificationStatus]}
                        {item.onsetDate ? (
                          <span className="tabular">
                            {" "}· Inicio: {formatClinicalShortDate(item.onsetDate, zone)}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {((showPediatric && canReadProfile) || canReadAntecedents) && (
        <section className="ch-section" aria-label="Perfil y antecedentes">
          <h3 className="ch-section-title">
            {sectionNum()}.{" "}
            {showPediatric && canReadProfile ? "Perfil perinatal y antecedentes" : "Antecedentes"}
          </h3>
          {showPediatric && canReadProfile && (
            <div className="ch-subsection">
              <h4>Base perinatal y neonatal</h4>
              <dl className="ch-id-grid">
                <div>
                  <dt>Edad gestacional</dt>
                  <dd className="tabular">
                    {clinicalProfile?.gestationalAgeWeeks !== null &&
                    clinicalProfile?.gestationalAgeWeeks !== undefined
                      ? `${clinicalProfile.gestationalAgeWeeks} sem${
                          clinicalProfile.gestationalAgeDays
                            ? ` + ${clinicalProfile.gestationalAgeDays} d`
                            : ""
                        }`
                      : "Sin registrar"}
                  </dd>
                </div>
                <div>
                  <dt>Peso al nacer</dt>
                  <dd className="tabular">
                    {clinicalProfile?.birthWeightG !== null &&
                    clinicalProfile?.birthWeightG !== undefined
                      ? `${clinicalProfile.birthWeightG} g`
                      : "Sin registrar"}
                  </dd>
                </div>
                <div>
                  <dt>Talla / PC al nacer</dt>
                  <dd className="tabular">
                    {clinicalProfile?.birthLengthCm ? `${clinicalProfile.birthLengthCm} cm` : "—"} /{" "}
                    {clinicalProfile?.birthHeadCircumferenceCm
                      ? `${clinicalProfile.birthHeadCircumferenceCm} cm`
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>Tipo de parto</dt>
                  <dd>
                    {clinicalProfile?.deliveryMode
                      ? DELIVERY_MODE_LABELS[clinicalProfile.deliveryMode]
                      : "Sin registrar"}
                  </dd>
                </div>
                <div>
                  <dt>Apgar (1' / 5')</dt>
                  <dd className="tabular">
                    {clinicalProfile?.apgar1min ?? "—"} / {clinicalProfile?.apgar5min ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt>Controles prenatales</dt>
                  <dd className="tabular">
                    {clinicalProfile?.prenatalVisitsCount ?? "Sin registrar"}
                  </dd>
                </div>
                <div>
                  <dt>Estancia en UCIN</dt>
                  <dd className="tabular">
                    {clinicalProfile?.nicuStayDays !== null &&
                    clinicalProfile?.nicuStayDays !== undefined
                      ? `${clinicalProfile.nicuStayDays} días`
                      : "Sin registrar"}
                  </dd>
                </div>
                <div>
                  <dt>Ictericia neonatal</dt>
                  <dd>
                    {clinicalProfile?.neonatalJaundice === true
                      ? "Sí"
                      : clinicalProfile?.neonatalJaundice === false
                        ? "No"
                        : "Sin registrar"}
                  </dd>
                </div>
              </dl>
              {(clinicalProfile?.prenatalComplicationsNote ||
                clinicalProfile?.perinatalComplicationsNote) && (
                <p className="ch-note-line">
                  <strong>Complicaciones:</strong>{" "}
                  {[
                    clinicalProfile.prenatalComplicationsNote,
                    clinicalProfile.perinatalComplicationsNote,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>
          )}
          {canReadAntecedents && (
            <div className="ch-subsection">
              <h4>Antecedentes registrados</h4>
              {printableAntecedents.length === 0 ? (
                <p className="ch-empty">Sin antecedentes registrados.</p>
              ) : (
                <table className="ch-table">
                  <thead>
                    <tr>
                      <th scope="col">Categoría</th>
                      <th scope="col">Descripción</th>
                      <th scope="col">Fecha</th>
                      <th scope="col">Origen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {printableAntecedents.map((item) => (
                      <tr key={item.antecedentId}>
                        <td>{ANTECEDENT_CATEGORY_LABELS[item.category] ?? item.category}</td>
                        <td>{item.content}</td>
                        <td className="tabular">
                          {item.occurrenceDate ? formatClinicalShortDate(item.occurrenceDate, zone) : "—"}
                        </td>
                        <td>{SOURCE_TYPE_LABELS[item.sourceType] ?? item.sourceType}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </section>
      )}

      {canReadMeasurements && (
        <section className="ch-section" aria-label="Signos vitales y somatometría">
          <h3 className="ch-section-title">{sectionNum()}. Signos vitales y somatometría</h3>
          {latestMeasurements.length === 0 ? (
            <p className="ch-empty">Sin mediciones registradas.</p>
          ) : (
            <dl className="ch-id-grid">
              {latestMeasurements.map((m) => (
                <div key={m.kind}>
                  <dt>{m.label}</dt>
                  <dd className="tabular">
                    <strong>
                      {m.reading} {m.unit}
                    </strong>{" "}
                    <span className="ch-date-hint">
                      ({formatClinicalShortDate(m.measuredAt, zone)})
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {showPediatric && growthRows.length > 0 && (
            <div className="ch-subsection">
              <h4>Seguimiento somatométrico reciente</h4>
              <table className="ch-table">
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Peso</th>
                    <th scope="col">Longitud / Talla</th>
                    <th scope="col">Perímetro cefálico</th>
                  </tr>
                </thead>
                <tbody>
                  {growthRows.map((row) => (
                    <tr key={row.dateIso}>
                      <td className="tabular">{formatClinicalShortDate(row.dateIso, zone)}</td>
                      <td className="tabular">{row.weight ?? "—"}</td>
                      <td className="tabular">{row.lengthOrHeight ?? "—"}</td>
                      <td className="tabular">{row.headCircumference ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {showPediatric && (canReadImmunizations || canReadEncounters) && (
        <ClinicalHistoryPediatricAnnex
          zone={zone}
          sectionNumber={sectionNum()}
          canReadImmunizations={canReadImmunizations}
          canReadEncounters={canReadEncounters}
          immunizations={printableImmunizations}
          latestExam={latestExam}
          latestDevelopment={latestDevelopment}
          screenings={printableScreenings}
          adolescentAssessments={printableAdolescent}
        />
      )}

      {showDental && canReadDental && (
        <ClinicalHistoryDentalAnnex
          zone={zone}
          sectionNumber={sectionNum()}
          findings={printableDentalFindings}
          latestPerioChart={latestPerioChart}
          sessions={printableDentalSessions}
          labOrders={printableLabOrders}
        />
      )}

      {(canReadMedications || canReadCarePlans) && (
        <section className="ch-section" aria-label="Medicación y planes de cuidados">
          <h3 className="ch-section-title">
            {sectionNum()}. Medicación declarada y planes de cuidados
          </h3>
          {canReadMedications && (
            <div className="ch-subsection">
              <h4>Medicación declarada</h4>
              {printableMedications.length === 0 ? (
                <p className="ch-empty">Sin medicación declarada.</p>
              ) : (
                <table className="ch-table">
                  <thead>
                    <tr>
                      <th scope="col">Medicamento</th>
                      <th scope="col">Categoría</th>
                      <th scope="col">Dosis</th>
                      <th scope="col">Frecuencia</th>
                      <th scope="col">Vía</th>
                      <th scope="col">Revisión</th>
                    </tr>
                  </thead>
                  <tbody>
                    {printableMedications.map((med) => (
                      <tr key={med.medicationId}>
                        <td>{med.medicationName}</td>
                        <td>
                          {({
                            prescription: "Prescripción",
                            otc: "Venta libre (OTC)",
                            herbal_supplement: "Herbal / suplemento",
                            unknown: "Sin especificar",
                          } as Record<string, string>)[med.medicationCategory ?? "unknown"] ??
                            "Sin especificar"}
                        </td>
                        <td>{med.doseDescription || "—"}</td>
                        <td>{med.frequencyDescription || "—"}</td>
                        <td>{med.routeDescription || "—"}</td>
                        <td>{MEDICATION_REVIEW_LABELS[med.reviewStatus] ?? med.reviewStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
          {canReadCarePlans && (
            <div className="ch-subsection">
              <h4>Planes de cuidados</h4>
              {printableCarePlans.length === 0 ? (
                <p className="ch-empty">Sin planes de cuidados registrados.</p>
              ) : (
                <ul className="ch-compact-list">
                  {printableCarePlans.map((plan) => (
                    <li key={plan.planId}>
                      <strong>{plan.title}</strong> ·{" "}
                      {CARE_PLAN_STATUS_LABELS[plan.planStatus] ?? plan.planStatus}
                      {plan.purpose ? ` — ${plan.purpose}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}

      {canReadDiagnosticReports && (
        <section className="ch-section" aria-label="Informes diagnósticos">
          <h3 className="ch-section-title">{sectionNum()}. Informes diagnósticos</h3>
          {printableReports.length === 0 ? (
            <p className="ch-empty">Sin informes diagnósticos registrados.</p>
          ) : (
            <table className="ch-table">
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">Estudio / Fuente</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Resumen</th>
                </tr>
              </thead>
              <tbody>
                {printableReports.map((rep) => (
                  <tr key={rep.reportId}>
                    <td className="tabular">
                      {rep.issuedDate || rep.sampleDate
                        ? formatClinicalShortDate(rep.issuedDate ?? rep.sampleDate, zone)
                        : "—"}
                    </td>
                    <td>{REPORT_KIND_LABELS[rep.reportKind] ?? rep.reportKind}</td>
                    <td>{rep.sourceName || "—"}</td>
                    <td>{REPORT_STATUS_LABELS[rep.reportStatus] ?? rep.reportStatus}</td>
                    <td>{rep.clinicalSummary || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {(canReadEncounters || canReadNotes) && (
        <section className="ch-section" aria-label="Evolución clínica">
          <h3 className="ch-section-title">
            {sectionNum()}. Evolución clínica: Atenciones y notas
          </h3>
          {canReadEncounters && (
            <div className="ch-subsection">
              <h4>
                Atenciones ({displayedEncounters.length}
                {encounterLimit !== null && allPrintableEncounters.length > displayedEncounters.length
                  ? ` de ${allPrintableEncounters.length}`
                  : ""}
                )
              </h4>
              {displayedEncounters.length === 0 ? (
                <p className="ch-empty">Sin atenciones registradas.</p>
              ) : (
                <div className="ch-encounter-list">
                  {displayedEncounters.map((enc) => (
                    <div key={enc.encounterId} className="ch-encounter-card">
                      <div className="ch-encounter-head">
                        <strong className="tabular">
                          {formatSheetDateTime(enc.occurredAt, zone)}
                        </strong>
                        <span>
                          {ENCOUNTER_KIND_LABELS[enc.encounterKind ?? "general"] ?? "Atención"}
                        </span>
                      </div>
                      {enc.reason && (
                        <p>
                          <strong>Motivo:</strong> {enc.reason}
                        </p>
                      )}
                      {enc.historyPresentIllness && (
                        <p>
                          <strong>Enfermedad actual:</strong> {enc.historyPresentIllness}
                        </p>
                      )}
                      {enc.findings && (
                        <p>
                          <strong>Hallazgos:</strong> {enc.findings}
                        </p>
                      )}
                      {enc.assessment && (
                        <p>
                          <strong>Valoración:</strong> {enc.assessment}
                        </p>
                      )}
                      {enc.indications && (() => {
                        const parsedInd = parseEncounterIndications(enc.indications);
                        return (
                          <>
                            {parsedInd.generalIndications && (
                              <p>
                                <strong>Indicaciones:</strong> {parsedInd.generalIndications}
                              </p>
                            )}
                            {parsedInd.medicationInstructions.length > 0 && (
                              <p>
                                <strong>Indicaciones de medicación:</strong>{" "}
                                {parsedInd.medicationInstructions
                                  .map((m) => `${m.name}: ${m.instructions}`)
                                  .join(" · ")}
                              </p>
                            )}
                          </>
                        );
                      })()}
                      {enc.informantContactId && (
                        <p>
                          <strong>Informante:</strong> Contacto registrado
                        </p>
                      )}
                      {(enc.iceIdeas || enc.iceConcerns || enc.iceExpectations) && (
                        <p>
                          <strong>ICE:</strong>{" "}
                          {[
                            enc.iceIdeas ? `Ideas: ${enc.iceIdeas}` : null,
                            enc.iceConcerns ? `Preocupaciones: ${enc.iceConcerns}` : null,
                            enc.iceExpectations ? `Expectativas: ${enc.iceExpectations}` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                      {enc.whyNowNote && (
                        <p>
                          <strong>¿Por qué hoy?:</strong> {enc.whyNowNote}
                        </p>
                      )}
                      {enc.socratesSummary && (
                        <p>
                          <strong>SOCRATES:</strong> {enc.socratesSummary}
                        </p>
                      )}
                      {(() => {
                        const dxList = diagnosesByEncounter.get(enc.encounterId) ?? [];
                        if (dxList.length === 0) return null;
                        return (
                          <p>
                            <strong>Diagnósticos:</strong>{" "}
                            {dxList.map((dx, idx) => {
                              const rolePart = dx.diagnosisRole === "primary" ? " (Principal)" : "";
                              return (
                                <span key={dx.diagnosisId}>
                                  {idx > 0 ? "; " : ""}
                                  {dx.icd10Code ? (
                                    <>
                                      <span className="tabular">{dx.icd10Code}</span> —{" "}
                                    </>
                                  ) : null}
                                  {dx.label}
                                  {rolePart}
                                </span>
                              );
                            })}
                          </p>
                        );
                      })()}
                      {(() => {
                        const ex = generalExamByEncounter.get(enc.encounterId);
                        if (!ex) return null;
                        const evaluated = GENERAL_EXAM_SYSTEMS.filter(
                          (sys) => ex[sys.statusField] !== "not_examined",
                        );
                        const parts = [
                          ...evaluated.map((sys) => {
                            const statusLabel = GENERAL_EXAM_STATUS_LABELS[ex[sys.statusField]];
                            const note = ex[sys.noteField];
                            return `${sys.label}: ${statusLabel}${note ? ` (${note})` : ""}`;
                          }),
                          ex.summaryNotes ? `Resumen: ${ex.summaryNotes}` : null,
                        ].filter(Boolean);
                        if (parts.length === 0) return null;
                        return (
                          <p>
                            <strong>Examen físico adulto:</strong> {parts.join(" · ")}
                          </p>
                        );
                      })()}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {canReadNotes && (
            <div className="ch-subsection">
              <h4>Notas clínicas</h4>
              {printableNotes.length === 0 ? (
                <p className="ch-empty">Sin notas registradas.</p>
              ) : (
                <ul className="ch-compact-list">
                  {printableNotes.map((note) => (
                    <li key={note.noteId}>
                      <strong className="tabular">
                        {formatClinicalShortDate(note.capturedAtLocal, zone)}:
                      </strong>{" "}
                      {note.body}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}

      <footer className="ch-footer">
        <div className="ch-signature-grid">
          <div className="ch-signature-block">
            <div className="ch-signature-line" />
            <p>{prof?.publicName?.trim() || "Firma y sello del profesional tratante"}</p>
            {prof?.professionalSubtitle?.trim() && (
              <p className="ch-submeta">{prof.professionalSubtitle.trim()}</p>
            )}
          </div>
          <div className="ch-signature-block">
            <div className="ch-signature-line" />
            <p className="tabular">{profCredentialsLine || "Registro profesional / Colegiatura"}</p>
          </div>
        </div>
        <p className="ch-legal-foot">
          Documento clínico confidencial · Uso exclusivo del equipo de salud autorizado · Generado
          desde Nightingale.
        </p>
      </footer>
    </article>
  );
}
