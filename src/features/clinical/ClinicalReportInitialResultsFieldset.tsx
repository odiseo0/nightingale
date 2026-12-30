import { Plus, Trash } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import type { DiagnosticResultKind } from "../../shared/api/clinical";
import { RESULT_KIND_LABELS } from "./report-helpers";
import {
  buildInitialReportResultInputs,
  createEmptyInitialResultRow,
  isInitialResultRowBlank,
  type InitialResultRowDraft,
} from "./report-results-helpers";

export {
  buildInitialReportResultInputs,
  createEmptyInitialResultRow,
  isInitialResultRowBlank,
  type InitialResultRowDraft,
};

interface Props {
  formId: string;
  rows: InitialResultRowDraft[];
  disabled?: boolean;
  onAddRow: () => void;
  onRemoveRow: (key: string) => void;
  onUpdateRow: (key: string, patch: Partial<InitialResultRowDraft>) => void;
}

/** Tabla multi-fila opcional para capturar múltiples analitos desde la creación del estudio (T17). */
export default function ClinicalReportInitialResultsFieldset({
  formId,
  rows,
  disabled = false,
  onAddRow,
  onRemoveRow,
  onUpdateRow,
}: Props) {
  return (
    <fieldset className="cd-fieldset">
      <legend>Resultados / analitos iniciales (opcional · guardado atómico en lote)</legend>
      <div className="clinical-history-head">
        <p className="small muted">
          Captura múltiples analitos en tabla al crear el estudio. Sin interpretación automática.
        </p>
        <button
          type="button"
          className="btn small-button"
          disabled={disabled || rows.length >= 50}
          onClick={onAddRow}
        >
          <Plus size={14} aria-hidden="true" />
          Agregar analito
        </button>
      </div>

      {rows.length > 0 && (
        <div
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Tabla de analitos iniciales"
        >
          <table className="data-table data-table--cards measurement-table">
            <thead>
              <tr>
                <th>Analito</th>
                <th>Tipo</th>
                <th>Valor</th>
                <th>Unidad / Referencia</th>
                <th>Acción</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr key={row.key}>
                  <td data-label="Analito">
                    <input
                      id={`${formId}-res-name-${idx}`}
                      aria-label={`Nombre del analito ${idx + 1}`}
                      type="text"
                      disabled={disabled}
                      value={row.analyteName}
                      placeholder="Ej. Hemoglobina"
                      onChange={(e) => onUpdateRow(row.key, { analyteName: e.target.value })}
                    />
                  </td>
                  <td data-label="Tipo">
                    <Select
                      id={`${formId}-res-kind-${idx}`}
                      aria-label={`Tipo del analito ${idx + 1}`}
                      disabled={disabled}
                      value={row.resultKind}
                      onChange={(e) =>
                        onUpdateRow(row.key, {
                          resultKind: e.target.value as DiagnosticResultKind,
                        })
                      }
                      options={(Object.keys(RESULT_KIND_LABELS) as DiagnosticResultKind[]).map(
                        (kind) => ({ value: kind, label: RESULT_KIND_LABELS[kind] }),
                      )}
                    />
                  </td>
                  <td data-label="Valor">
                    {row.resultKind === "numeric" ? (
                      <input
                        id={`${formId}-res-val-${idx}`}
                        aria-label={`Valor numérico ${idx + 1}`}
                        type="text"
                        inputMode="decimal"
                        className="tabular-nums"
                        disabled={disabled}
                        value={row.value}
                        placeholder="Ej. 13.4"
                        onChange={(e) => onUpdateRow(row.key, { value: e.target.value })}
                      />
                    ) : (
                      <input
                        id={`${formId}-res-text-${idx}`}
                        aria-label={`Resultado de texto ${idx + 1}`}
                        type="text"
                        disabled={disabled}
                        value={row.textValue}
                        placeholder="Ej. Negativo"
                        onChange={(e) => onUpdateRow(row.key, { textValue: e.target.value })}
                      />
                    )}
                  </td>
                  <td data-label="Unidad / Referencia">
                    {row.resultKind === "numeric" ? (
                      <div className="group">
                        <input
                          id={`${formId}-res-unit-${idx}`}
                          aria-label={`Unidad ${idx + 1}`}
                          type="text"
                          disabled={disabled}
                          value={row.unit}
                          placeholder="g/dL"
                          onChange={(e) => onUpdateRow(row.key, { unit: e.target.value })}
                        />
                        <input
                          id={`${formId}-res-ref-${idx}`}
                          aria-label={`Referencia ${idx + 1}`}
                          type="text"
                          disabled={disabled}
                          value={row.referenceText}
                          placeholder="Ref. 12–16"
                          onChange={(e) => onUpdateRow(row.key, { referenceText: e.target.value })}
                        />
                      </div>
                    ) : (
                      <input
                        id={`${formId}-res-ref-txt-${idx}`}
                        aria-label={`Referencia de texto ${idx + 1}`}
                        type="text"
                        disabled={disabled}
                        value={row.referenceText}
                        placeholder="Ref. opcional"
                        onChange={(e) => onUpdateRow(row.key, { referenceText: e.target.value })}
                      />
                    )}
                  </td>
                  <td data-label="Acción">
                    <button
                      type="button"
                      className="btn btn--subtle small-button"
                      aria-label={
                        row.analyteName.trim()
                          ? `Quitar analito ${row.analyteName.trim()}`
                          : `Quitar analito ${idx + 1}`
                      }
                      disabled={disabled}
                      onClick={() => onRemoveRow(row.key)}
                    >
                      <Trash size={14} aria-hidden="true" />
                      Quitar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </fieldset>
  );
}
