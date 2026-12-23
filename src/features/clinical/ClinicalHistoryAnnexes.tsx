import type {
  AnteriorFontanelleStatus,
  DentalFindingState,
  DentalLabOrderState,
  DentalPeriodontalChartState,
  DentalSessionNoteState,
  ImmunizationState,
  MeningealSignsStatus,
  OrtolaniBarlowStatus,
  PediatricAdolescentAssessmentState,
  PediatricDevelopmentState,
  PediatricPhysicalExamState,
  PediatricScreeningState,
  PhysicalExamAgeStage,
  PrimitiveReflexStatus,
  SystemExamStatus,
} from "../../shared/api/clinical";
import {
  SCREENING_INSTRUMENTS,
  SCREENING_RISK_BAND_LABELS,
  SPHERE_STATUS_LABELS,
} from "./pediatric-helpers";
import { formatClinicalShortDate } from "./record-helpers";
import {
  DENTAL_BRANCH_LABELS,
  DENTAL_FINDING_KIND_LABELS,
  DENTAL_FINDING_STATUS_LABELS,
  DENTAL_SURFACE_LABELS,
  ISOLATION_KIND_LABELS,
  LAB_ORDER_STATUS_LABELS,
  ODONTOGRAM_LAYER_LABELS,
} from "./specialty-helpers";
import { IMMUNIZATION_KIND_LABELS } from "./visit-helpers";

const EXAM_STAGE_LABELS: Record<PhysicalExamAgeStage, string> = {
  newborn_0_2m: "Recién nacido (0–2 m)",
  infant_2_24m: "Lactante (2–24 m)",
  preschool_2_5y: "Preescolar (2–5 a)",
  school_6_11y: "Escolar (6–11 a)",
  adolescent_12_18y: "Adolescente (12–18 a)",
};

const EXAM_SYSTEM_STATUS_LABELS: Record<SystemExamStatus, string> = {
  not_examined: "No examinado",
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

function focalExamFindings(exam: PediatricPhysicalExamState): string[] {
  const items: string[] = [];
  if (exam.anteriorFontanelleStatus !== "not_examined") {
    items.push(`Fontanela anterior: ${FONTANELLE_LABELS[exam.anteriorFontanelleStatus]}`);
  }
  if (exam.ortolaniBarlowStatus !== "not_examined") {
    items.push(`Ortolani/Barlow: ${ORTOLANI_LABELS[exam.ortolaniBarlowStatus]}`);
  }
  if (exam.meningealSignsStatus !== "not_examined") {
    items.push(`Signos meníngeos: ${MENINGEAL_LABELS[exam.meningealSignsStatus]}`);
  }
  if (exam.reflexRootingStatus !== "not_examined") {
    items.push(`Reflejo de búsqueda: ${REFLEX_LABELS[exam.reflexRootingStatus]}`);
  }
  if (exam.reflexSuckingStatus !== "not_examined") {
    items.push(`Reflejo de succión: ${REFLEX_LABELS[exam.reflexSuckingStatus]}`);
  }
  if (exam.reflexMoroStatus !== "not_examined") {
    items.push(`Reflejo de Moro: ${REFLEX_LABELS[exam.reflexMoroStatus]}`);
  }
  if (exam.reflexPalmarGraspStatus !== "not_examined") {
    items.push(`Prensión palmar: ${REFLEX_LABELS[exam.reflexPalmarGraspStatus]}`);
  }
  return items;
}

function examSystemRows(exam: PediatricPhysicalExamState) {
  return [
    { label: "Aspecto general", status: exam.generalAppearanceStatus, note: exam.generalAppearanceNote },
    { label: "Piel y faneras", status: exam.skinStatus, note: exam.skinNote },
    { label: "Cabeza y ORL", status: exam.headEntStatus, note: exam.headEntNote },
    { label: "Cardiopulmonar", status: exam.cardiopulmonaryStatus, note: exam.cardiopulmonaryNote },
    { label: "Abdomen", status: exam.abdomenStatus, note: exam.abdomenNote },
    { label: "Genitourinario", status: exam.genitourinaryStatus, note: exam.genitourinaryNote },
    { label: "Osteomuscular", status: exam.musculoskeletalStatus, note: exam.musculoskeletalNote },
    { label: "Neurológico", status: exam.neurologicalStatus, note: exam.neurologicalNote },
  ];
}

function screeningInstrumentLabel(code: string): string {
  return SCREENING_INSTRUMENTS.find((item) => item.code === code)?.label ?? code;
}

interface PediatricAnnexProps {
  zone: string;
  sectionNumber: number;
  canReadImmunizations: boolean;
  canReadEncounters: boolean;
  immunizations: ImmunizationState[];
  latestExam: PediatricPhysicalExamState | null;
  latestDevelopment: PediatricDevelopmentState | null;
  screenings: PediatricScreeningState[];
  adolescentAssessments: PediatricAdolescentAssessmentState[];
}

export function ClinicalHistoryPediatricAnnex({
  zone,
  sectionNumber,
  canReadImmunizations,
  canReadEncounters,
  immunizations,
  latestExam,
  latestDevelopment,
  screenings,
  adolescentAssessments,
}: PediatricAnnexProps) {
  const focalFindings = latestExam ? focalExamFindings(latestExam) : [];
  return (
    <section className="ch-section" aria-label="Anexo pediátrico">
      <h3 className="ch-section-title">{sectionNumber}. Anexo pediátrico</h3>
      {canReadImmunizations && (
        <div className="ch-subsection">
          <h4>Esquema de inmunizaciones registrado</h4>
          {immunizations.length === 0 ? (
            <p className="ch-empty">Sin dosis de vacunas registradas.</p>
          ) : (
            <table className="ch-table">
              <thead>
                <tr>
                  <th scope="col">Vacuna</th>
                  <th scope="col">Dosis</th>
                  <th scope="col">Fecha</th>
                  <th scope="col">Lote</th>
                  <th scope="col">Vía / Sitio</th>
                  <th scope="col">Registro</th>
                </tr>
              </thead>
              <tbody>
                {immunizations.map((vac) => (
                  <tr key={vac.immunizationId}>
                    <td>{vac.vaccineName}</td>
                    <td>{vac.doseDescription || "—"}</td>
                    <td className="tabular">{formatClinicalShortDate(vac.occurrenceDate, zone)}</td>
                    <td className="tabular">{vac.lotNumber || "—"}</td>
                    <td>{[vac.route, vac.bodySite].filter(Boolean).join(" / ") || "—"}</td>
                    <td>{IMMUNIZATION_KIND_LABELS[vac.recordKind] ?? vac.recordKind}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {canReadEncounters && latestExam && (
        <div className="ch-subsection">
          <h4>
            Último examen físico pediátrico (
            <span className="tabular">{formatClinicalShortDate(latestExam.examinedAt, zone)}</span>
            {latestExam.ageStage ? ` · ${EXAM_STAGE_LABELS[latestExam.ageStage]}` : ""})
          </h4>
          <table className="ch-table">
            <thead>
              <tr>
                <th scope="col">Sistema</th>
                <th scope="col">Estado</th>
                <th scope="col">Hallazgos</th>
              </tr>
            </thead>
            <tbody>
              {examSystemRows(latestExam).map((sys) => (
                <tr key={sys.label}>
                  <td>{sys.label}</td>
                  <td>{EXAM_SYSTEM_STATUS_LABELS[sys.status] ?? sys.status}</td>
                  <td>{sys.note || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {focalFindings.length > 0 && (
            <p className="ch-note-line">
              <strong>Hallazgos focales:</strong> {focalFindings.join(" · ")}
            </p>
          )}
          {latestExam.summaryNotes && (
            <p className="ch-note-line">
              <strong>Resumen:</strong> {latestExam.summaryNotes}
            </p>
          )}
        </div>
      )}
      {canReadEncounters && (latestDevelopment || screenings.length > 0) && (
        <div className="ch-subsection">
          <h4>Neurodesarrollo y tamizajes</h4>
          {latestDevelopment && (
            <>
              <p className="ch-note-line">
                <strong>
                  Evaluación (
                  <span className="tabular">
                    {formatClinicalShortDate(latestDevelopment.assessedAt, zone)}
                  </span>
                  , <span className="tabular">{latestDevelopment.ageMonthsAtAssessment} m</span>):
                </strong>{" "}
                Motor grueso: {SPHERE_STATUS_LABELS[latestDevelopment.grossMotorStatus]} · Motor
                fino: {SPHERE_STATUS_LABELS[latestDevelopment.fineMotorStatus]} · Lenguaje/audición:{" "}
                {SPHERE_STATUS_LABELS[latestDevelopment.languageHearingStatus]} · Social/adaptativo:{" "}
                {SPHERE_STATUS_LABELS[latestDevelopment.socialAdaptiveStatus]}
                {latestDevelopment.regressionDetected ? " · Regresión de hitos reportada" : ""}
                {latestDevelopment.redFlagSignal ? " · Señal de alerta" : ""}
              </p>
              {latestDevelopment.milestonesAchievedCodes &&
                latestDevelopment.milestonesAchievedCodes.length > 0 && (
                  <p className="ch-note-line">
                    <strong>Hitos logrados:</strong>{" "}
                    {latestDevelopment.milestonesAchievedCodes.join(", ")}
                  </p>
                )}
              {latestDevelopment.milestonesPendingCodes &&
                latestDevelopment.milestonesPendingCodes.length > 0 && (
                  <p className="ch-note-line">
                    <strong>Hitos pendientes:</strong>{" "}
                    {latestDevelopment.milestonesPendingCodes.join(", ")}
                  </p>
                )}
              {latestDevelopment.executiveFunctionNotes && (
                <p className="ch-note-line">
                  <strong>Funciones ejecutivas:</strong> {latestDevelopment.executiveFunctionNotes}
                </p>
              )}
            </>
          )}
          {screenings.length > 0 && (
            <table className="ch-table">
              <thead>
                <tr>
                  <th scope="col">Instrumento</th>
                  <th scope="col">Fecha</th>
                  <th scope="col">Puntaje</th>
                  <th scope="col">Resultado / Alertas</th>
                </tr>
              </thead>
              <tbody>
                {screenings.map((scr) => {
                  const asqParts = [
                    scr.asq3CommunicationScore != null ? `Com: ${scr.asq3CommunicationScore}` : null,
                    scr.asq3GrossMotorScore != null ? `MG: ${scr.asq3GrossMotorScore}` : null,
                    scr.asq3FineMotorScore != null ? `MF: ${scr.asq3FineMotorScore}` : null,
                    scr.asq3ProblemSolvingScore != null ? `Res: ${scr.asq3ProblemSolvingScore}` : null,
                    scr.asq3PersonalSocialScore != null ? `PS: ${scr.asq3PersonalSocialScore}` : null,
                  ].filter(Boolean);
                  const details = [
                    scr.selfHarmIdeationPositive ? "Alerta autolesión (+)" : null,
                    asqParts.length > 0 ? `ASQ-3 (${asqParts.join(" · ")})` : null,
                    scr.domainSummary ?? null,
                    scr.followUpNote ? `Seg.: ${scr.followUpNote}` : null,
                  ].filter(Boolean);
                  return (
                    <tr key={scr.screeningId}>
                      <td>{screeningInstrumentLabel(scr.instrumentCode)}</td>
                      <td className="tabular">{formatClinicalShortDate(scr.screenedAt, zone)}</td>
                      <td className="tabular">{scr.rawScore ?? "—"}</td>
                      <td>
                        {SCREENING_RISK_BAND_LABELS[scr.riskBand] ?? scr.riskBand}
                        {details.length > 0 && (
                          <div className="ch-note-line tabular">{details.join(" · ")}</div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
      {canReadEncounters && adolescentAssessments.length > 0 && (
        <div className="ch-subsection">
          <h4>Evaluaciones adolescentes</h4>
          <ul className="ch-compact-list">
            {adolescentAssessments.map((ado) => (
              <li key={ado.assessmentId}>
                <strong className="tabular">{formatClinicalShortDate(ado.assessedAt, zone)}</strong>
                {ado.tannerBreastGenital != null ? ` · Tanner M/G: ${ado.tannerBreastGenital}` : ""}
                {ado.tannerPubicHair != null ? ` · Vello púbico: ${ado.tannerPubicHair}` : ""}
                {ado.tannerTesticularVolumeMl != null
                  ? ` · Volumen testicular: ${ado.tannerTesticularVolumeMl} ml`
                  : ""}
                {ado.thelarcheAgeYears != null ? ` · Telarquia: ${ado.thelarcheAgeYears} a` : ""}
                {ado.pubarcheAgeYears != null ? ` · Pubarquia: ${ado.pubarcheAgeYears} a` : ""}
                {ado.menarcheAgeYears != null ? ` · Menarquia: ${ado.menarcheAgeYears} a` : ""}
                {ado.lastMenstrualPeriodDate != null
                  ? ` · FUM: ${ado.lastMenstrualPeriodDate}`
                  : ""}
                {ado.menstrualCycleNotes ? ` · Ciclo: ${ado.menstrualCycleNotes}` : ""}
                {ado.headsssHome ? ` · Hogar: ${ado.headsssHome}` : ""}
                {ado.headsssEducation ? ` · Educación: ${ado.headsssEducation}` : ""}
                {ado.headsssActivities ? ` · Actividades: ${ado.headsssActivities}` : ""}
                {ado.headsssDrugs ? ` · Sustancias: ${ado.headsssDrugs}` : ""}
                {ado.headsssSexuality ? ` · Sexualidad: ${ado.headsssSexuality}` : ""}
                {ado.headsssSuicideMood ? ` · Ánimo/Riesgo: ${ado.headsssSuicideMood}` : ""}
                {ado.headsssSafety ? ` · Seguridad: ${ado.headsssSafety}` : ""}
                {ado.summaryNotes ? ` — ${ado.summaryNotes}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

interface DentalAnnexProps {
  zone: string;
  sectionNumber: number;
  findings: DentalFindingState[];
  latestPerioChart: DentalPeriodontalChartState | null;
  sessions: DentalSessionNoteState[];
  labOrders: DentalLabOrderState[];
}

export function ClinicalHistoryDentalAnnex({
  zone,
  sectionNumber,
  findings,
  latestPerioChart,
  sessions,
  labOrders,
}: DentalAnnexProps) {
  return (
    <section className="ch-section" aria-label="Anexo odontológico">
      <h3 className="ch-section-title">{sectionNumber}. Anexo odontológico</h3>
      <div className="ch-subsection">
        <h4>Odontograma — Hallazgos registrados (FDI)</h4>
        {findings.length === 0 ? (
          <p className="ch-empty">Sin hallazgos odontológicos registrados.</p>
        ) : (
          <table className="ch-table">
            <thead>
              <tr>
                <th scope="col">Pieza</th>
                <th scope="col">Capa</th>
                <th scope="col">Hallazgo</th>
                <th scope="col">Superficie</th>
                <th scope="col">Estado</th>
                <th scope="col">Fecha</th>
                <th scope="col">Nota</th>
              </tr>
            </thead>
            <tbody>
              {findings.map((f) => (
                <tr key={f.findingId}>
                  <td className="tabular">{f.toothFdi}</td>
                  <td>{f.layer ? ODONTOGRAM_LAYER_LABELS[f.layer] : "—"}</td>
                  <td>{DENTAL_FINDING_KIND_LABELS[f.findingKind] ?? f.findingKind}</td>
                  <td>{f.surface ? DENTAL_SURFACE_LABELS[f.surface] : "—"}</td>
                  <td>{DENTAL_FINDING_STATUS_LABELS[f.findingStatus] ?? f.findingStatus}</td>
                  <td className="tabular">
                    {f.recordedDate ? formatClinicalShortDate(f.recordedDate, zone) : "—"}
                  </td>
                  <td>{f.note || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {latestPerioChart && (
        <div className="ch-subsection">
          <h4>
            Resumen periodontal (
            <span className="tabular">{formatClinicalShortDate(latestPerioChart.chartedAt, zone)}</span>
            )
          </h4>
          <dl className="ch-id-grid">
            <div>
              <dt>Piezas / Sitios</dt>
              <dd className="tabular">
                {latestPerioChart.summary.chartedTeethCount} piezas ·{" "}
                {latestPerioChart.summary.totalSites} sitios
              </dd>
            </div>
            <div>
              <dt>Sangrado al sondaje (BOP)</dt>
              <dd className="tabular">{latestPerioChart.summary.bopPercent}%</dd>
            </div>
            <div>
              <dt>Bolsas ≥ 4 mm</dt>
              <dd className="tabular">{latestPerioChart.summary.pocketsGe4MmCount}</dd>
            </div>
            <div>
              <dt>Profundidad / NIC máx.</dt>
              <dd className="tabular">
                {latestPerioChart.summary.maxProbingDepthMm ?? "—"} mm /{" "}
                {latestPerioChart.summary.maxNicMm ?? "—"} mm
              </dd>
            </div>
          </dl>
          {latestPerioChart.notes && (
            <p className="ch-note-line">
              <strong>Notas periodontales:</strong> {latestPerioChart.notes}
            </p>
          )}
        </div>
      )}

      {sessions.length > 0 && (
        <div className="ch-subsection">
          <h4>Sesiones técnicas odontológicas</h4>
          <table className="ch-table">
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                <th scope="col">Rama</th>
                <th scope="col">Piezas FDI</th>
                <th scope="col">Anestesia / Aislamiento</th>
                <th scope="col">Indicaciones</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((sess) => (
                <tr key={sess.sessionId}>
                  <td className="tabular">{formatClinicalShortDate(sess.sessionAt, zone)}</td>
                  <td>{DENTAL_BRANCH_LABELS[sess.branch] ?? sess.branch}</td>
                  <td className="tabular">{sess.teethFdi.join(", ") || "—"}</td>
                  <td>
                    {[
                      sess.anestheticDrug,
                      sess.anesthesiaTechnique,
                      sess.isolationKind
                        ? ISOLATION_KIND_LABELS[sess.isolationKind] ?? sess.isolationKind
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </td>
                  <td>{sess.postOpNotes || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {labOrders.length > 0 && (
        <div className="ch-subsection">
          <h4>Órdenes de laboratorio dental</h4>
          <table className="ch-table">
            <thead>
              <tr>
                <th scope="col">Laboratorio</th>
                <th scope="col">Trabajo</th>
                <th scope="col">Piezas FDI</th>
                <th scope="col">Material / Color</th>
                <th scope="col">Comprometida</th>
                <th scope="col">Estado</th>
              </tr>
            </thead>
            <tbody>
              {labOrders.map((ord) => (
                <tr key={ord.orderId}>
                  <td>{ord.laboratoryName}</td>
                  <td>{ord.workType}</td>
                  <td className="tabular">{ord.teethFdi.join(", ") || "—"}</td>
                  <td>{[ord.material, ord.shadeSpec].filter(Boolean).join(" / ") || "—"}</td>
                  <td className="tabular">
                    {ord.promisedDate ? formatClinicalShortDate(ord.promisedDate, zone) : "—"}
                  </td>
                  <td>{LAB_ORDER_STATUS_LABELS[ord.orderStatus] ?? ord.orderStatus}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
