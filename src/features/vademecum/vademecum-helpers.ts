import type {
  AdverseEffectType,
  AdverseFrequency,
  AlertSeverity,
  ExtractionMethod,
  IndicationType,
  IngredientLinkStatus,
  IngredientResolution,
  InteractionType,
  PopulationStatus,
  ReviewStatus,
  Trimester,
  VademecumCommandError,
} from "../../shared/api/vademecum";

export type BadgeTone = "neutral" | "info" | "success" | "warning" | "danger";

export type GlobalBadgeTone = "neutral" | "blue" | "green" | "amber" | "red";

const BADGE_DATA_TONE_MAP: Record<BadgeTone, GlobalBadgeTone> = {
  neutral: "neutral",
  info: "blue",
  success: "green",
  warning: "amber",
  danger: "red",
};

export function badgeDataTone(tone: BadgeTone): GlobalBadgeTone {
  return BADGE_DATA_TONE_MAP[tone];
}

export interface LabelMeta {
  label: string;
  tone: BadgeTone;
}

const DEFAULT_LABEL_META: LabelMeta = { label: "Desconocido", tone: "neutral" };

export function labelMetaOrFallback<K extends string>(
  table: Record<K, LabelMeta>,
  key: string | null | undefined,
  fallback?: string,
): LabelMeta {
  if (key && Object.prototype.hasOwnProperty.call(table, key)) {
    return table[key as K];
  }
  return fallback
    ? { label: fallback, tone: "neutral" }
    : key
      ? { label: key, tone: "neutral" }
      : DEFAULT_LABEL_META;
}

export function textMetaOrFallback<K extends string>(
  table: Record<K, string>,
  key: string | null | undefined,
  fallback = "Desconocido",
): string {
  if (key && Object.prototype.hasOwnProperty.call(table, key)) {
    return table[key as K];
  }
  return key || fallback;
}

export const INGREDIENT_LINK_STATUS_META: Record<IngredientLinkStatus, LabelMeta> = {
  complete: { label: "Vinculación completa", tone: "success" },
  unlinked: { label: "Sin vínculo a monografía", tone: "neutral" },
  missing_ingredient: { label: "Principio activo faltante", tone: "warning" },
  historical_complete: { label: "Vínculo histórico completo", tone: "info" },
  product_reference: { label: "Referencia por producto", tone: "info" },
  inferred_complete: { label: "Vínculo inferido completo", tone: "warning" },
  combination_only: { label: "Solo combinación", tone: "info" },
  historical_partial: { label: "Vínculo histórico parcial", tone: "warning" },
  inferred_partial: { label: "Vínculo inferido parcial", tone: "warning" },
  partial: { label: "Vinculación parcial", tone: "warning" },
};

export const INGREDIENT_RESOLUTION_META: Record<IngredientResolution, LabelMeta> = {
  source_text: { label: "Texto fuente del registro", tone: "success" },
  historical_product_match: { label: "Coincidencia histórica de producto", tone: "info" },
  unresolved: { label: "Sin resolver", tone: "warning" },
  product_name_inference: { label: "Inferencia por nombre comercial", tone: "warning" },
  product_reference: { label: "Referencia documental de producto", tone: "info" },
};

export const REVIEW_STATUS_META: Record<ReviewStatus, LabelMeta> = {
  pending_local_review: { label: "Pendiente de revisión local", tone: "warning" },
  reviewed: { label: "Revisada", tone: "success" },
};

export const ALERT_SEVERITY_META: Record<AlertSeverity, LabelMeta> = {
  informational: { label: "Informativa", tone: "info" },
  important: { label: "Importante", tone: "warning" },
  critical: { label: "Crítica", tone: "danger" },
};

export const INDICATION_TYPE_META: Record<IndicationType, LabelMeta> = {
  primary: { label: "Principal", tone: "info" },
  secondary: { label: "Secundaria", tone: "neutral" },
  off_label: { label: "Fuera de indicación", tone: "warning" },
};

export const ADVERSE_FREQUENCY_META: Record<AdverseFrequency, LabelMeta> = {
  very_common: { label: "Muy frecuente (≥ 1/10)", tone: "danger" },
  common: { label: "Frecuente (≥ 1/100 a < 1/10)", tone: "warning" },
  uncommon: { label: "Poco frecuente (≥ 1/1000 a < 1/100)", tone: "info" },
  rare: { label: "Rara (≥ 1/10 000 a < 1/1000)", tone: "neutral" },
  very_rare: { label: "Muy rara (< 1/10 000)", tone: "neutral" },
  unknown: { label: "Frecuencia no conocida", tone: "neutral" },
};

export const ADVERSE_EFFECT_TYPE_META: Record<AdverseEffectType, string> = {
  systemic: "Sistémico",
  localized: "Localizado",
  unspecified: "No especificado",
};

export const INTERACTION_TYPE_META: Record<InteractionType, LabelMeta> = {
  drug: { label: "Fármaco", tone: "info" },
  food: { label: "Alimento", tone: "warning" },
  laboratory: { label: "Laboratorio", tone: "neutral" },
  other: { label: "Otra", tone: "neutral" },
};

export const POPULATION_STATUS_META: Record<PopulationStatus, LabelMeta> = {
  contraindicated: { label: "Contraindicado", tone: "danger" },
  not_recommended: { label: "No recomendado", tone: "danger" },
  assess_risk_benefit: { label: "Evaluar riesgo / beneficio", tone: "warning" },
  dose_adjustment_required: { label: "Requiere ajuste de dosis", tone: "warning" },
  no_adjustment: { label: "Sin ajuste necesario", tone: "success" },
  no_data: { label: "Sin datos disponibles", tone: "neutral" },
  review_required: { label: "Requiere revisión", tone: "warning" },
};

export const TRIMESTER_META: Record<Trimester, string> = {
  "1T": "1.er trimestre",
  "2T": "2.º trimestre",
  "3T": "3.er trimestre",
};

export const EXTRACTION_METHOD_META: Record<ExtractionMethod, string> = {
  manual: "Curación manual",
  source_section: "Sección de fuente",
  source_summary: "Resumen de fuente",
  automated_table_extraction: "Extracción automática de tabla",
};

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const DATE_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

/**
 * Formats ISO dates (`YYYY-MM-DD` without UTC day drift) for display.
 */
export function formatVademecumDate(value: string | null | undefined): string {
  if (!value) return "—";
  const trimmed = value.trim();
  if (!trimmed) return "—";

  const dateOnly = DATE_ONLY_PATTERN.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]) - 1;
    const day = Number(dateOnly[3]);
    const localDate = new Date(year, month, day);
    if (!Number.isNaN(localDate.getTime())) {
      return DATE_FORMATTER.format(localDate);
    }
    return trimmed;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return DATE_FORMATTER.format(parsed);
  }
  return trimmed;
}

export interface VademecumErrorInfo {
  title: string;
  detail: string;
  retryable: boolean;
}

function isVademecumCommandError(error: unknown): error is VademecumCommandError {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code: unknown }).code === "string" &&
    "message" in error &&
    typeof (error as { message: unknown }).message === "string"
  );
}

/**
 * Maps online-only IPC errors to clear Spanish messages without hiding details.
 */
export function formatVademecumError(error: unknown): VademecumErrorInfo {
  if (isVademecumCommandError(error)) {
    const code = error.code.toLowerCase();
    const message = error.message.trim();

    if (code.includes("offline") || code.includes("network") || code.includes("connect")) {
      return {
        title: "Consulta en línea no disponible",
        detail:
          message ||
          "El Vademecum requiere conexión activa con Nightingale API. No se almacena copia local.",
        retryable: true,
      };
    }
    if (code.includes("timeout")) {
      return {
        title: "Tiempo de espera agotado",
        detail: message || "El servidor tardó demasiado en responder. Inténtalo nuevamente.",
        retryable: true,
      };
    }
    if (code.includes("unauth") || code.includes("session") || code.includes("token")) {
      return {
        title: "Sesión requerida o vencida",
        detail:
          message ||
          "Inicia sesión o reconecta tu dispositivo para consultar el Vademecum en línea.",
        retryable: false,
      };
    }
    if (code.includes("not_found")) {
      return {
        title: "Registro no encontrado",
        detail: message || "No se encontró el elemento solicitado en el catálogo vigente.",
        retryable: false,
      };
    }
    return {
      title: "No se pudo consultar el Vademecum",
      detail: message || `Error del servicio (${error.code}).`,
      retryable: true,
    };
  }

  if (error instanceof Error) {
    return {
      title: "No se pudo consultar el Vademecum",
      detail: error.message || "Error inesperado al consultar el catálogo en línea.",
      retryable: true,
    };
  }

  if (typeof error === "string" && error.trim()) {
    return {
      title: "No se pudo consultar el Vademecum",
      detail: error.trim(),
      retryable: true,
    };
  }

  return {
    title: "No se pudo consultar el Vademecum",
    detail: "Error inesperado al consultar el catálogo en línea.",
    retryable: true,
  };
}

export function monographDetailUrl(monographId: string): string {
  return `/vademecum/monografia/${encodeURIComponent(monographId)}`;
}

export function productDetailUrl(registrationNumber: string): string {
  return `/vademecum/producto?registro=${encodeURIComponent(registrationNumber)}`;
}

const REDUNDANT_POPULATION_NOTES = new Set([
  "nr",
  "no recomendado",
  "sin ajuste",
  "eval. r/b",
  "evaluar r/b",
  "contraindicado",
  "sin datos",
  "ajuste de dosis",
  "requiere ajuste",
  "requiere revisión",
]);

/**
 * Hides redundant short chips (e.g. "NR", "Sin ajuste", "Eval. R/B") when the
 * status badge already communicates the same label, preserving caveats such as
 * trimester specifics ("1T, 2T, 3T: Eval. R/B").
 */
export function isRedundantPopulationNote(
  status: PopulationStatus,
  rawLabel: string,
): boolean {
  const normalized = rawLabel.trim().toLowerCase();
  if (!normalized) return true;
  const statusLabel = POPULATION_STATUS_META[status]?.label.trim().toLowerCase();
  if (statusLabel && normalized === statusLabel) return true;
  return REDUNDANT_POPULATION_NOTES.has(normalized);
}

/**
 * Converts shouting ALL-CAPS SISMED alias strings to calm sentence case while
 * preserving mixed-case labels.
 */
export function formatAliasLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed === trimmed.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(trimmed)) {
    return trimmed.charAt(0) + trimmed.slice(1).toLowerCase();
  }
  return trimmed;
}

/**
 * Formats SISMED aliases and deduplicates case-insensitively while keeping
 * the first occurrence order so chips and React keys never collide.
 */
export function normalizeUniqueAliases(aliases: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of aliases) {
    const formatted = formatAliasLabel(raw);
    if (!formatted) continue;
    const key = formatted.toLocaleLowerCase("es");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(formatted);
  }
  return out;
}

const NUMBER_FORMATTER = new Intl.NumberFormat("es-ES");
const COMBINING_MARKS_PATTERN = /[\u0300-\u036f]/g;
const UPPERCASE_ABBREV_PATTERN =
  /\b(c\.a\.?|s\.a\.s\.?|s\.a\.?|s\.r\.l\.?|r\.l\.?|u\.i\.?)\b/gi;

/**
 * Formats integer catalog counts with locale grouping (`es-ES`).
 */
export function formatVademecumNumber(value: number): string {
  return NUMBER_FORMATTER.format(value);
}

/**
 * Normalizes a string (NFKD, diacritics removed, collapsed whitespace, lowercase)
 * to compare terms regardless of casing or accents.
 */
export function normalizeComparisonKey(value: string): string {
  return value
    .normalize("NFKD")
    .replace(COMBINING_MARKS_PATTERN, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/**
 * Returns normalized unique SISMED aliases excluding any alias identical
 * (ignoring accents and case) to the primary monograph name.
 */
export function filterDistinctAliases(primaryName: string, aliases: string[]): string[] {
  const primaryKey = normalizeComparisonKey(primaryName);
  return normalizeUniqueAliases(aliases).filter(
    (alias) => normalizeComparisonKey(alias) !== primaryKey,
  );
}

/**
 * Returns true when a therapeutic description adds information beyond the
 * monograph's primary name.
 */
export function isDistinctDescription(primaryName: string, description: string): boolean {
  const trimmed = description.trim();
  if (!trimmed) return false;
  return normalizeComparisonKey(trimmed) !== normalizeComparisonKey(primaryName);
}

/**
 * Converts a kebab-case `MonographId` slug (e.g. `cloruro-de-sodio`) into
 * a human-readable Spanish label (`Cloruro de sodio`).
 */
export function formatMonographIdLabel(monographId: string): string {
  const words = monographId.trim().replace(/-/g, " ").replace(/\s+/g, " ");
  if (!words) return monographId;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Calms pure ALL-CAPS sanitary registry strings while preserving mixed-case
 * product names, multi-ingredient lists, and legal/pharma acronyms.
 */
export function formatRegistryText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/[a-záéíóúñü]/.test(trimmed)) {
    return trimmed;
  }

  return trimmed
    .split(/\s+-\s+/)
    .map((segment) =>
      formatAliasLabel(segment).replace(UPPERCASE_ABBREV_PATTERN, (match) =>
        match.toUpperCase(),
      ),
    )
    .filter(Boolean)
    .join(" · ");
}

/**
 * Produces a concise one-line preview trimmed cleanly at a word boundary
 * for collapsed progressive-disclosure summaries.
 */
export function summarizeText(raw: string | null | undefined, maxChars = 110): string {
  if (!raw) return "";
  const collapsed = raw.trim().replace(/\s+/g, " ");
  if (collapsed.length <= maxChars) return collapsed;
  const slice = collapsed.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(maxChars * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[.,;:—-]+$/, "")}…`;
}
