import type { ProfessionalProfileView } from "../../shared/api/account";
import type {
  EncounterAddendumState,
  EncounterDiagnosisState,
  EncounterState,
  GeneralPhysicalExamState,
} from "../../shared/api/clinical";
import { parseEncounterIndications } from "./care-helpers";
import { GENERAL_EXAM_STATUS_LABELS, GENERAL_EXAM_SYSTEMS } from "./consultation-helpers";
import { resolveEncounterAuthorLabel } from "./history-print-helpers";

const ENCOUNTER_KIND_LABELS: Record<string, string> = {
  well_child: "Control Niño Sano",
  morbidity: "Morbilidad",
  general: "Atención general",
};

interface ClinicalHistoryEncounterBlockProps {
  encounters: EncounterState[];
  encounterLimit: number | null;
  totalEncounterCount: number;
  diagnosesByEncounter: Map<string, EncounterDiagnosisState[]>;
  generalExamByEncounter: Map<string, GeneralPhysicalExamState>;
  addendaByEncounter: Map<string, EncounterAddendumState[]>;
  professional?: ProfessionalProfileView | null;
  formatDateTime: (instant: string | null | undefined) => string;
}

/** Subsección imprimible de Atenciones (incluye CIE-10, examen físico adulto, cierre formal y adendas). */
export function ClinicalHistoryEncounterBlock({
  encounters,
  encounterLimit,
  totalEncounterCount,
  diagnosesByEncounter,
  generalExamByEncounter,
  addendaByEncounter,
  professional = null,
  formatDateTime,
}: ClinicalHistoryEncounterBlockProps) {
  return (
    <div className="ch-subsection">
      <h4>
        Atenciones (<span className="tabular">{encounters.length}</span>
        {encounterLimit !== null && totalEncounterCount > encounters.length ? (
          <>
            {" "}de <span className="tabular">{totalEncounterCount}</span>
          </>
        ) : null}
        )
      </h4>
      {encounters.length === 0 ? (
        <p className="ch-empty">Sin atenciones registradas.</p>
      ) : (
        <div className="ch-encounter-list">
          {encounters.map((enc) => {
            const dxList = diagnosesByEncounter.get(enc.encounterId) ?? [];
            const ex = generalExamByEncounter.get(enc.encounterId);
            const encAddenda = addendaByEncounter.get(enc.encounterId) ?? [];
            const parsedInd = enc.indications ? parseEncounterIndications(enc.indications) : null;
            const evaluated = ex
              ? GENERAL_EXAM_SYSTEMS.filter((sys) => ex[sys.statusField] !== "not_examined")
              : [];
            const examParts = ex
              ? [
                  ...evaluated.map((sys) => {
                    const statusLabel = GENERAL_EXAM_STATUS_LABELS[ex[sys.statusField]];
                    const note = ex[sys.noteField];
                    return `${sys.label}: ${statusLabel}${note ? ` (${note})` : ""}`;
                  }),
                  ex.summaryNotes ? `Resumen: ${ex.summaryNotes}` : null,
                ].filter(Boolean)
              : [];

            return (
              <div key={enc.encounterId} className="ch-encounter-card">
                <div className="ch-encounter-head">
                  <strong className="tabular">{formatDateTime(enc.occurredAt)}</strong>
                  <span>
                    {ENCOUNTER_KIND_LABELS[enc.encounterKind ?? "general"] ?? "Atención"}
                    {enc.clinicalLockStatus === "closed" ? (
                      <>
                        {" · Cerrada"}
                        {enc.closedAt ? (
                          <span className="tabular"> ({formatDateTime(enc.closedAt)})</span>
                        ) : null}
                      </>
                    ) : null}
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
                {parsedInd?.generalIndications && (
                  <p>
                    <strong>Indicaciones:</strong> {parsedInd.generalIndications}
                  </p>
                )}
                {parsedInd && parsedInd.medicationInstructions.length > 0 && (
                  <p>
                    <strong>Indicaciones de medicación:</strong>{" "}
                    {parsedInd.medicationInstructions
                      .map((m) => `${m.name}: ${m.instructions}`)
                      .join(" · ")}
                  </p>
                )}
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
                {dxList.length > 0 && (
                  <p>
                    <strong>Diagnósticos:</strong>{" "}
                    {dxList.map((dx, idx) => (
                      <span key={dx.diagnosisId}>
                        {idx > 0 ? "; " : ""}
                        {dx.icd10Code ? (
                          <>
                            <span className="tabular">{dx.icd10Code}</span> —{" "}
                          </>
                        ) : null}
                        {dx.label}
                        {dx.diagnosisRole === "primary" ? " (Principal)" : ""}
                      </span>
                    ))}
                  </p>
                )}
                {examParts.length > 0 && (
                  <p>
                    <strong>Examen físico adulto:</strong> {examParts.join(" · ")}
                  </p>
                )}
                {encAddenda.length > 0 && (
                  <div className="ch-addenda-block">
                    <p>
                      <strong>Adendas posteriores al cierre:</strong>
                    </p>
                    <ul className="ch-compact-list">
                      {encAddenda.map((add) => (
                        <li key={add.addendumId}>
                          <span className="tabular">{formatDateTime(add.createdAt)}</span>{" "}
                          · {resolveEncounterAuthorLabel(add.authorUserId, professional, "Profesional autorizado")}:{" "}
                          {add.body}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
