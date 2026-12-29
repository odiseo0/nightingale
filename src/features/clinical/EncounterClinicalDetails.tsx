import { useEffect, useState } from "react";
import { CheckCircle, WarningCircle } from "@phosphor-icons/react";
import type { ProfessionalProfileView } from "../../shared/api/account";
import {
  listEncounterAddenda,
  listEncounterDiagnoses,
  listGeneralPhysicalExams,
  visibleClinical,
  type EncounterAddendumState,
  type EncounterDiagnosisState,
  type EncounterState,
  type EntityView,
  type GeneralPhysicalExamState,
} from "../../shared/api/clinical";
import {
  GENERAL_EXAM_STATUS_LABELS,
  GENERAL_EXAM_SYSTEMS,
} from "./consultation-helpers";
import EncounterAddendaPanel from "./EncounterAddendaPanel";

interface EncounterClinicalDetailsProps {
  patientId: string;
  encounterId: string;
  encounter?: EncounterState | null;
  zone?: string;
  canWriteEncounters?: boolean;
  isOwner?: boolean;
  professional?: ProfessionalProfileView | null;
  onChanged?: () => void | Promise<void>;
}

/**
 * Muestra diagnósticos de consulta (`encounter_diagnoses`), examen físico
 * adulto (`general_physical_exams`) y adendas de cierre dentro de "Atenciones"
 * respetando la regla "Cero datos ocultos" y lectura histórica `D31`.
 */
export default function EncounterClinicalDetails({
  patientId,
  encounterId,
  encounter = null,
  zone = "UTC",
  canWriteEncounters = false,
  isOwner = false,
  professional = null,
  onChanged,
}: EncounterClinicalDetailsProps) {
  const [diagnoses, setDiagnoses] = useState<EncounterDiagnosisState[]>([]);
  const [exam, setExam] = useState<GeneralPhysicalExamState | null>(null);
  const [addenda, setAddenda] = useState<EntityView<EncounterAddendumState>[]>([]);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setDiagnoses([]);
    setExam(null);
    setAddenda([]);
    void Promise.all([
      listEncounterDiagnoses(patientId, encounterId, false).catch(() => []),
      listGeneralPhysicalExams(patientId, false).catch(() => []),
      listEncounterAddenda(patientId, encounterId, false).catch(() => []),
    ]).then(([dxRows, examRows, addendumRows]) => {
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
      setAddenda(addendumRows as EntityView<EncounterAddendumState>[]);
    });
    return () => {
      cancelled = true;
    };
  }, [patientId, encounterId, reloadNonce, encounter?.clinicalLockStatus]);

  const evaluatedSystems = exam
    ? GENERAL_EXAM_SYSTEMS.filter((sys) => exam[sys.statusField] !== "not_examined")
    : [];
  const summaryNotes = exam?.summaryNotes?.trim() ?? "";
  const hasExam = Boolean(exam && (evaluatedSystems.length > 0 || summaryNotes));
  const showAddendaPanel = Boolean(
    encounter &&
      (encounter.clinicalLockStatus === "closed" || addenda.length > 0) &&
      encounter.recordStatus === "valid",
  );

  if (diagnoses.length === 0 && !hasExam && !showAddendaPanel) return null;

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

      {showAddendaPanel && encounter && (
        <EncounterAddendaPanel
          key={encounter.encounterId}
          encounter={encounter}
          addenda={addenda}
          zone={zone}
          canWriteEncounters={canWriteEncounters}
          isOwner={isOwner}
          professional={professional}
          headingLevel="h4"
          onChanged={async () => {
            setReloadNonce((n) => n + 1);
            await onChanged?.();
          }}
        />
      )}
    </>
  );
}
