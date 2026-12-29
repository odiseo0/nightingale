import { useEffect, useState } from "react";
import { CheckCircle, WarningCircle } from "@phosphor-icons/react";
import {
  listEncounterDiagnoses,
  listGeneralPhysicalExams,
  visibleClinical,
  type EncounterDiagnosisState,
  type EntityView,
  type GeneralPhysicalExamState,
} from "../../shared/api/clinical";
import {
  GENERAL_EXAM_STATUS_LABELS,
  GENERAL_EXAM_SYSTEMS,
} from "./consultation-helpers";

interface EncounterClinicalDetailsProps {
  patientId: string;
  encounterId: string;
}

/**
 * Muestra diagnósticos de consulta (`encounter_diagnoses`) y examen físico
 * adulto (`general_physical_exams`) dentro del detalle de "Atenciones"
 * respetando la regla "Cero datos ocultos" y lectura histórica `D31`.
 */
export default function EncounterClinicalDetails({
  patientId,
  encounterId,
}: EncounterClinicalDetailsProps) {
  const [diagnoses, setDiagnoses] = useState<EncounterDiagnosisState[]>([]);
  const [exam, setExam] = useState<GeneralPhysicalExamState | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDiagnoses([]);
    setExam(null);
    void Promise.all([
      listEncounterDiagnoses(patientId, encounterId, false).catch(() => []),
      listGeneralPhysicalExams(patientId, false).catch(() => []),
    ]).then(([dxRows, examRows]) => {
      if (cancelled) return;
      const validDx = (dxRows as EntityView<EncounterDiagnosisState>[])
        .map((r) => visibleClinical(r))
        .filter(
          (d): d is EncounterDiagnosisState => d !== null && d.recordStatus === "valid",
        );
      setDiagnoses(validDx);
      const matched =
        (examRows as EntityView<GeneralPhysicalExamState>[])
          .map((r) => visibleClinical(r))
          .find(
            (e): e is GeneralPhysicalExamState =>
              e !== null && e.recordStatus === "valid" && e.encounterId === encounterId,
          ) ?? null;
      setExam(matched);
    });
    return () => {
      cancelled = true;
    };
  }, [patientId, encounterId]);

  const evaluatedSystems = exam
    ? GENERAL_EXAM_SYSTEMS.filter((sys) => exam[sys.statusField] !== "not_examined")
    : [];
  const summaryNotes = exam?.summaryNotes?.trim() ?? "";
  const hasExam = Boolean(exam && (evaluatedSystems.length > 0 || summaryNotes));

  if (diagnoses.length === 0 && !hasExam) return null;

  return (
    <>
      {diagnoses.length > 0 && (
        <section className="visit-subblock" aria-label="Diagnósticos de la atención">
          <h4 className="visit-subblock__title">Diagnósticos</h4>
          <ul className="visit-dx-list">
            {diagnoses.map((dx) => (
              <li key={dx.diagnosisId} className="visit-dx-item">
                <div className="visit-dx-item__badges">
                  <span
                    className="badge"
                    data-tone={dx.diagnosisRole === "primary" ? "blue" : "neutral"}
                  >
                    {dx.diagnosisRole === "primary" ? "Principal" : "Secundario"}
                  </span>
                  {dx.icd10Code && (
                    <span className="badge badge--plain tabular" data-tone="neutral">
                      {dx.icd10Code}
                    </span>
                  )}
                </div>
                <strong className="visit-dx-item__label">{dx.label}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}

      {hasExam && exam && (
        <section className="visit-subblock" aria-label="Examen físico adulto">
          <h4 className="visit-subblock__title">Examen físico adulto</h4>
          {evaluatedSystems.length > 0 && (
            <div className="visit-exam-grid">
              {evaluatedSystems.map((sys) => {
                const status = exam[sys.statusField];
                const note = exam[sys.noteField]?.trim() ?? "";
                const isNormal = status === "normal";
                return (
                  <div
                    key={sys.key}
                    className="visit-exam-card"
                    data-status={status}
                  >
                    <div className="visit-exam-card__head">
                      <span className="visit-exam-card__system">{sys.label}</span>
                      <span
                        className="badge visit-exam-card__badge"
                        data-tone={isNormal ? "green" : "amber"}
                      >
                        {isNormal ? (
                          <CheckCircle size={14} aria-hidden="true" />
                        ) : (
                          <WarningCircle size={14} aria-hidden="true" />
                        )}
                        {GENERAL_EXAM_STATUS_LABELS[status]}
                      </span>
                    </div>
                    {note && <p className="visit-exam-card__note">{note}</p>}
                  </div>
                );
              })}
            </div>
          )}
          {summaryNotes && (
            <div className="visit-exam-summary">
              <span className="visit-field__label">Resumen general</span>
              <p className="visit-field__value">{summaryNotes}</p>
            </div>
          )}
        </section>
      )}
    </>
  );
}
