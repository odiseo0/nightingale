import type { DiagnosticResultKind, NewDiagnosticReportResultInput } from "../../shared/api/clinical";
import { validateDiagnosticResultDraft } from "./report-helpers.ts";

export interface InitialResultRowDraft {
  key: string;
  analyteName: string;
  resultKind: DiagnosticResultKind;
  value: string;
  unit: string;
  referenceLow: string;
  referenceHigh: string;
  referenceText: string;
  textValue: string;
}

export function createEmptyInitialResultRow(key: string): InitialResultRowDraft {
  return {
    key,
    analyteName: "",
    resultKind: "numeric",
    value: "",
    unit: "",
    referenceLow: "",
    referenceHigh: "",
    referenceText: "",
    textValue: "",
  };
}

export function isInitialResultRowBlank(row: InitialResultRowDraft): boolean {
  return (
    !row.analyteName.trim() &&
    !row.value.trim() &&
    !row.unit.trim() &&
    !row.textValue.trim() &&
    !row.referenceLow.trim() &&
    !row.referenceHigh.trim() &&
    !row.referenceText.trim()
  );
}

/** Valida las filas de analitos no vacías y construye entradas para `addDiagnosticReportResultsBatch`. */
export function buildInitialReportResultInputs(params: {
  rows: InitialResultRowDraft[];
  patientId: string;
  reportId: string;
}): { inputs: NewDiagnosticReportResultInput[]; error: string | null } {
  const { rows, patientId, reportId } = params;
  const inputs: NewDiagnosticReportResultInput[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (isInitialResultRowBlank(row)) continue;
    const check = validateDiagnosticResultDraft({
      resultId: "019a0000-0000-7000-8000-000000000001",
      analyteName: row.analyteName,
      resultKind: row.resultKind,
      value: row.value,
      unit: row.unit,
      referenceLow: row.referenceLow,
      referenceHigh: row.referenceHigh,
      referenceText: row.referenceText,
      textValue: row.textValue,
    });
    if (!check.ok) {
      return {
        inputs: [],
        error: `Analito ${i + 1}: ${check.message}`,
      };
    }
    inputs.push({
      patientId,
      reportId,
      analyteName: check.value.analyteName,
      resultKind: check.value.resultKind,
      value: check.value.value,
      unit: check.value.unit,
      referenceLow: check.value.referenceLow,
      referenceHigh: check.value.referenceHigh,
      referenceText: check.value.referenceText,
      textValue: check.value.textValue,
    });
  }

  return { inputs, error: null };
}
