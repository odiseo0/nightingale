import type {
  CorrectionInput,
  CorrectionResultInput,
  DentalImagingModality,
  DiagnosticReportKind,
  DiagnosticReportState,
  DiagnosticReportStatus,
  DiagnosticResultKind,
  DiagnosticResultState,
  EntityView,
  ReportAttachmentState,
  SourceType,
} from "../../shared/api/clinical.ts";

export const REPORT_KIND_LABELS: Record<DiagnosticReportKind, string> = {
  laboratory: "Laboratorio",
  imaging: "Imagen",
  pathology: "Patología",
  other: "Otro estudio",
};

export const DENTAL_IMAGING_MODALITY_LABELS: Record<DentalImagingModality, string> = {
  periapical: "Radiografía periapical",
  bitewing: "Radiografía bite-wing",
  panoramic: "Panorámica",
  cbct: "CBCT (tomografía volumétrica)",
  intraoral_photo: "Fotografía intraoral",
  extraoral_photo: "Fotografía extraoral",
};

const VALID_FDI_SET = new Set<number>([
  11, 12, 13, 14, 15, 16, 17, 18,
  21, 22, 23, 24, 25, 26, 27, 28,
  31, 32, 33, 34, 35, 36, 37, 38,
  41, 42, 43, 44, 45, 46, 47, 48,
  51, 52, 53, 54, 55,
  61, 62, 63, 64, 65,
  71, 72, 73, 74, 75,
  81, 82, 83, 84, 85,
]);

export function parseTeethFdiInput(
  raw: string,
): { ok: true; teeth: number[] | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, teeth: null };
  const tokens = trimmed.split(/[\s,;]+/).filter(Boolean);
  const parsed: number[] = [];
  const seen = new Set<number>();
  for (const token of tokens) {
    if (!/^\d{2}$/.test(token)) {
      return { ok: false, error: `Pieza FDI inválida: "${token}".` };
    }
    const num = Number(token);
    if (!VALID_FDI_SET.has(num)) {
      return { ok: false, error: `Pieza FDI fuera de rango: ${token}.` };
    }
    if (seen.has(num)) {
      return { ok: false, error: `Pieza FDI duplicada: ${token}.` };
    }
    seen.add(num);
    parsed.push(num);
  }
  return { ok: true, teeth: parsed };
}

export const REPORT_STATUS_LABELS: Record<DiagnosticReportStatus, string> = {
  preliminary: "Preliminar",
  final: "Final",
};

export const RESULT_KIND_LABELS: Record<DiagnosticResultKind, string> = {
  numeric: "Numérico",
  text: "Texto",
};

export const REPORT_SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  patient: "Paciente",
  related_person: "Persona relacionada",
  professional: "Profesional",
  external_document: "Documento externo",
  unknown: "No especificado",
};

export const ALLOWED_ATTACHMENT_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "text/plain",
] as const;

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

const DECIMAL_PATTERN = /^-?\d+(?:\.\d+)?$/;
const UUID_V7_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function visibleOf<T>(row: EntityView<T>): T | null {
  return row.provisional?.state ?? row.accepted?.state ?? null;
}

export function partitionDiagnosticReports(
  rows: EntityView<DiagnosticReportState>[],
): {
  valid: EntityView<DiagnosticReportState>[];
  invalidated: EntityView<DiagnosticReportState>[];
} {
  const valid: EntityView<DiagnosticReportState>[] = [];
  const invalidated: EntityView<DiagnosticReportState>[] = [];
  for (const row of rows) {
    const state = visibleOf(row);
    if (!state) continue;
    if (state.recordStatus === "entered-in-error") {
      invalidated.push(row);
    } else {
      valid.push(row);
    }
  }
  const byDateDesc = (
    a: EntityView<DiagnosticReportState>,
    b: EntityView<DiagnosticReportState>,
  ): number => {
    const sa = visibleOf(a);
    const sb = visibleOf(b);
    const da = sa?.issuedDate ?? sa?.sampleDate ?? sa?.capturedAtLocal ?? "";
    const db = sb?.issuedDate ?? sb?.sampleDate ?? sb?.capturedAtLocal ?? "";
    if (da !== db) return db.localeCompare(da);
    return (sa?.sourceName ?? "").localeCompare(sb?.sourceName ?? "", "es");
  };
  valid.sort(byDateDesc);
  invalidated.sort(byDateDesc);
  return { valid, invalidated };
}

export function partitionDiagnosticResults(
  rows: EntityView<DiagnosticResultState>[],
): {
  valid: EntityView<DiagnosticResultState>[];
  invalidated: EntityView<DiagnosticResultState>[];
} {
  const valid: EntityView<DiagnosticResultState>[] = [];
  const invalidated: EntityView<DiagnosticResultState>[] = [];
  for (const row of rows) {
    const state = visibleOf(row);
    if (!state) continue;
    if (state.recordStatus === "entered-in-error") {
      invalidated.push(row);
    } else {
      valid.push(row);
    }
  }
  const byName = (
    a: EntityView<DiagnosticResultState>,
    b: EntityView<DiagnosticResultState>,
  ): number =>
    (visibleOf(a)?.analyteName ?? "").localeCompare(
      visibleOf(b)?.analyteName ?? "",
      "es",
    );
  valid.sort(byName);
  invalidated.sort(byName);
  return { valid, invalidated };
}

export function attachmentRowId(row: EntityView<ReportAttachmentState>): string {
  const state = visibleOf(row);
  return state?.attachmentId ?? row.provisional?.operationId ?? "";
}

export function partitionReportAttachments(
  rows: EntityView<ReportAttachmentState>[],
  fallbackAttachment?: EntityView<ReportAttachmentState> | null,
): {
  valid: EntityView<ReportAttachmentState>[];
  invalidated: EntityView<ReportAttachmentState>[];
} {
  const byId = new Map<string, EntityView<ReportAttachmentState>>();
  for (const row of rows) {
    const state = visibleOf(row);
    if (!state) continue;
    const key = attachmentRowId(row) || `${state.fileName}:${state.sha256}`;
    byId.set(key, row);
  }
  if (fallbackAttachment) {
    const state = visibleOf(fallbackAttachment);
    if (state) {
      const key =
        attachmentRowId(fallbackAttachment) || `${state.fileName}:${state.sha256}`;
      if (!byId.has(key)) {
        byId.set(key, fallbackAttachment);
      }
    }
  }
  const valid: EntityView<ReportAttachmentState>[] = [];
  const invalidated: EntityView<ReportAttachmentState>[] = [];
  for (const row of byId.values()) {
    const state = visibleOf(row);
    if (!state) continue;
    if (state.recordStatus === "entered-in-error") {
      invalidated.push(row);
    } else {
      valid.push(row);
    }
  }
  return { valid, invalidated };
}

export function isValidDecimalString(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.length > 0 && DECIMAL_PATTERN.test(trimmed);
}

/** Formats exact numeric ("0" preserved) or text value without interpreting normality. */
export function formatDiagnosticResultValue(
  result: Pick<DiagnosticResultState, "resultKind" | "value" | "unit" | "textValue">,
): string {
  if (result.resultKind === "numeric") {
    if (result.value === null || result.value === "") return "—";
    const unit = result.unit?.trim() ?? "";
    return unit ? `${result.value} ${unit}` : result.value;
  }
  const text = result.textValue?.trim() ?? "";
  return text || "—";
}

/** Descriptive reference text only; never evaluates whether a value is normal or out of range. */
export function formatDiagnosticReference(
  result: Pick<
    DiagnosticResultState,
    "referenceLow" | "referenceHigh" | "referenceText" | "unit"
  >,
): string | null {
  const low = result.referenceLow?.trim() ?? "";
  const high = result.referenceHigh?.trim() ?? "";
  const text = result.referenceText?.trim() ?? "";
  const unit = result.unit?.trim() ?? "";
  const parts: string[] = [];
  if (low && high) {
    parts.push(unit ? `${low} – ${high} ${unit}` : `${low} – ${high}`);
  } else if (low) {
    parts.push(unit ? `≥ ${low} ${unit}` : `≥ ${low}`);
  } else if (high) {
    parts.push(unit ? `≤ ${high} ${unit}` : `≤ ${high}`);
  }
  if (text) {
    parts.push(text);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export interface DiagnosticResultDraft {
  resultId: string;
  analyteName: string;
  resultKind: DiagnosticResultKind;
  value: string;
  unit: string;
  referenceLow: string;
  referenceHigh: string;
  referenceText: string;
  textValue: string;
}

export type ResultValidationOutcome =
  | { ok: true; value: CorrectionResultInput }
  | {
      ok: false;
      field: "analyteName" | "value" | "unit" | "referenceLow" | "referenceHigh" | "textValue";
      message: string;
    };

export function validateDiagnosticResultDraft(
  draft: DiagnosticResultDraft,
): ResultValidationOutcome {
  const analyteName = draft.analyteName.trim();
  if (!analyteName) {
    return {
      ok: false,
      field: "analyteName",
      message: "Indique el nombre del analito o parámetro.",
    };
  }

  const referenceLowRaw = draft.referenceLow.trim();
  const referenceHighRaw = draft.referenceHigh.trim();
  if (referenceLowRaw && !isValidDecimalString(referenceLowRaw)) {
    return {
      ok: false,
      field: "referenceLow",
      message: "La referencia inferior debe ser un número decimal válido.",
    };
  }
  if (referenceHighRaw && !isValidDecimalString(referenceHighRaw)) {
    return {
      ok: false,
      field: "referenceHigh",
      message: "La referencia superior debe ser un número decimal válido.",
    };
  }

  const referenceText = draft.referenceText.trim() || null;

  if (draft.resultKind === "numeric") {
    const valueRaw = draft.value.trim();
    if (!isValidDecimalString(valueRaw)) {
      return {
        ok: false,
        field: "value",
        message: "Indique un valor numérico válido (use punto decimal, p. ej. 0 o 12.5).",
      };
    }
    const unit = draft.unit.trim();
    if (!unit) {
      return {
        ok: false,
        field: "unit",
        message: "Indique la unidad del resultado numérico.",
      };
    }
    return {
      ok: true,
      value: {
        resultId: draft.resultId,
        analyteName,
        resultKind: "numeric",
        value: valueRaw,
        unit,
        referenceLow: referenceLowRaw || null,
        referenceHigh: referenceHighRaw || null,
        referenceText,
        textValue: null,
      },
    };
  }

  const textValue = draft.textValue.trim();
  if (!textValue) {
    return {
      ok: false,
      field: "textValue",
      message: "Indique el texto del resultado.",
    };
  }

  return {
    ok: true,
    value: {
      resultId: draft.resultId,
      analyteName,
      resultKind: "text",
      value: null,
      unit: null,
      referenceLow: referenceLowRaw || null,
      referenceHigh: referenceHighRaw || null,
      referenceText,
      textValue,
    },
  };
}

export function isCanonicalUuidV7(id: string): boolean {
  return UUID_V7_PATTERN.test(id);
}

/** RFC 9562 canonical lowercase UUIDv7 matching Rust `canonical_uuid_v7`. */
export function generateUuidV7(nowMs = Date.now()): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);

  const ts = BigInt(Math.max(0, Math.floor(nowMs)));
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);

  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface AtomicCorrectionDiff {
  added: number;
  modified: number;
  removed: number;
  unchanged: number;
}

function sameResultContent(a: CorrectionResultInput, b: DiagnosticResultState): boolean {
  return (
    a.analyteName === b.analyteName &&
    a.resultKind === b.resultKind &&
    (a.value ?? null) === (b.value ?? null) &&
    (a.unit ?? null) === (b.unit ?? null) &&
    (a.referenceLow ?? null) === (b.referenceLow ?? null) &&
    (a.referenceHigh ?? null) === (b.referenceHigh ?? null) &&
    (a.referenceText ?? null) === (b.referenceText ?? null) &&
    (a.textValue ?? null) === (b.textValue ?? null)
  );
}

export function buildAtomicCorrectionPayload(
  reason: string,
  draftRows: DiagnosticResultDraft[],
  existingValidResults: DiagnosticResultState[],
):
  | { ok: true; payload: CorrectionInput; diff: AtomicCorrectionDiff }
  | {
      ok: false;
      rowIndex: number | null;
      field: string;
      message: string;
    } {
  const correctionReason = reason.trim();
  if (!correctionReason) {
    return {
      ok: false,
      rowIndex: null,
      field: "correctionReason",
      message: "Indique el motivo de la corrección.",
    };
  }
  if (draftRows.length === 0) {
    return {
      ok: false,
      rowIndex: null,
      field: "results",
      message:
        "La corrección atómica debe incluir al menos un resultado vigente. Para anular el estudio completo use Anular estudio.",
    };
  }

  const seen = new Set<string>();
  const results: CorrectionResultInput[] = [];
  for (let i = 0; i < draftRows.length; i += 1) {
    const row = draftRows[i];
    if (!isCanonicalUuidV7(row.resultId) || seen.has(row.resultId)) {
      return {
        ok: false,
        rowIndex: i,
        field: "analyteName",
        message: `El resultado ${i + 1} no tiene un identificador válido único.`,
      };
    }
    seen.add(row.resultId);
    const check = validateDiagnosticResultDraft(row);
    if (!check.ok) {
      return {
        ok: false,
        rowIndex: i,
        field: check.field,
        message: `Resultado ${i + 1}: ${check.message}`,
      };
    }
    results.push(check.value);
  }

  const existingById = new Map(existingValidResults.map((r) => [r.resultId, r]));
  let added = 0;
  let modified = 0;
  let unchanged = 0;
  for (const r of results) {
    const prev = existingById.get(r.resultId);
    if (!prev) {
      added += 1;
    } else if (sameResultContent(r, prev)) {
      unchanged += 1;
    } else {
      modified += 1;
    }
  }
  let removed = 0;
  for (const prev of existingValidResults) {
    if (!seen.has(prev.resultId)) {
      removed += 1;
    }
  }

  return {
    ok: true,
    payload: { correctionReason, results },
    diff: { added, modified, removed, unchanged },
  };
}

const EXTENSION_TO_MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".txt": "text/plain",
};

export function resolveAttachmentContentType(file: {
  type?: string;
  name?: string;
}): string {
  const mime = (file.type ?? "").split(";")[0].trim().toLowerCase();
  if (mime) return mime;
  const name = (file.name ?? "").trim().toLowerCase();
  const dot = name.lastIndexOf(".");
  if (dot >= 0) {
    const ext = name.slice(dot);
    if (ext in EXTENSION_TO_MIME) return EXTENSION_TO_MIME[ext];
  }
  return "";
}

export function validateAttachmentFile(input: {
  fileName: string;
  contentType: string;
  byteSize: number;
}): { ok: true } | { ok: false; message: string } {
  if (!input.fileName.trim()) {
    return { ok: false, message: "Seleccione un archivo con nombre válido." };
  }
  if (
    !ALLOWED_ATTACHMENT_TYPES.includes(
      input.contentType as (typeof ALLOWED_ATTACHMENT_TYPES)[number],
    )
  ) {
    return {
      ok: false,
      message: "Formato no admitido. Solo se permiten archivos PDF, PNG, JPEG o TXT.",
    };
  }
  if (input.byteSize < 1) {
    return { ok: false, message: "El archivo está vacío." };
  }
  if (input.byteSize > MAX_ATTACHMENT_BYTES) {
    return {
      ok: false,
      message: "El archivo supera el límite máximo de 15 MB.",
    };
  }
  return { ok: true };
}

const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Strict RFC 4648 base64 without whitespace, chunked for 15 MiB attachments without O(n^2) string concats. */
export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  // Chunk size MUST be a multiple of 3 bytes so intermediate chunks emit zero '=' padding.
  const CHUNK_BYTES = 24_576;
  const parts: string[] = [];
  if (typeof globalThis.btoa === "function") {
    for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
      const slice = bytes.subarray(offset, Math.min(offset + CHUNK_BYTES, bytes.length));
      let binary = "";
      for (let i = 0; i < slice.length; i += 4096) {
        const sub = slice.subarray(i, Math.min(i + 4096, slice.length));
        binary += String.fromCharCode(...sub);
      }
      parts.push(globalThis.btoa(binary));
    }
    return parts.join("");
  }
  for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
    const end = Math.min(offset + CHUNK_BYTES, bytes.length);
    const chars: string[] = [];
    for (let i = offset; i < end; i += 3) {
      const b0 = bytes[i];
      const has1 = i + 1 < bytes.length;
      const has2 = i + 2 < bytes.length;
      const b1 = has1 ? bytes[i + 1] : 0;
      const b2 = has2 ? bytes[i + 2] : 0;
      const n = (b0 << 16) | (b1 << 8) | b2;
      chars.push(
        BASE64_ALPHABET[(n >> 18) & 63],
        BASE64_ALPHABET[(n >> 12) & 63],
        has1 ? BASE64_ALPHABET[(n >> 6) & 63] : "=",
        has2 ? BASE64_ALPHABET[n & 63] : "=",
      );
    }
    parts.push(chars.join(""));
  }
  return parts.join("");
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return `${kb.toFixed(1)} KB`;
}
