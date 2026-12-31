import { invoke } from "@tauri-apps/api/core";

export type AiProviderKind =
  | "none"
  | "openrouter_credits"
  | "acp"
  | "byok"
  | "ollama";

export type AiCreditProviderPreference = "openai" | "google" | "deepseek";
export type AiTaskKind = "fast" | "deep";
export type AcpAdapterId = "agy" | "gemini_cli" | "claude_code" | "codex";
export type ByokProviderId = "openai" | "anthropic" | "gemini" | "openrouter";
export type AiPrivacyBadgeKind = "none" | "local" | "zero_data_retention" | "external";

export interface AiError {
  code: string;
  message: string;
  correlationId?: string;
}

export type ByokKeysConfigured = Record<ByokProviderId, boolean>;

export interface AiConfigView {
  providerKind: AiProviderKind;
  creditsProvider: AiCreditProviderPreference;
  acpAdapter: AcpAdapterId;
  acpCustomPath: string | null;
  acpPrivacyConsentAccepted: boolean;
  byokProvider: ByokProviderId;
  byokModel: string;
  byokHasKey: boolean;
  byokKeysConfigured: ByokKeysConfigured;
  ollamaEndpoint: string;
  ollamaModel: string;
}

export interface AiStatusView {
  ready: boolean;
  privacyBadge: AiPrivacyBadgeKind;
  privacyLabel: string;
  acpConsentNotice: string;
  config: AiConfigView;
}

export interface AcpAdapterStatus {
  adapterId: AcpAdapterId;
  label: string;
  commandName: string;
  detectedPath: string | null;
  available: boolean;
  installUrl: string;
  mcpOnlyNote: string;
}

export interface AcpHandshakeResult {
  adapterId: AcpAdapterId;
  executablePath: string;
  protocolVersion: string | null;
  agentName: string | null;
  agentVersion: string | null;
  ok: boolean;
  message: string;
}

export interface OllamaModelInfo {
  name: string;
  sizeBytes?: number | null;
}

export interface AiCreditsBalanceView {
  accountId: string;
  balanceMicroUsd: number;
  reservedMicroUsd: number;
  availableMicroUsd: number;
  balanceUsd: string;
  availableUsd: string;
  totalCreditedMicroUsd: number;
  totalBilledMicroUsd: number;
  updatedAt: string | null;
  bcvRateVes?: string | null;
  bcvRateEur?: string | null;
  bcvRateDate?: string | null;
}

export interface AiCreditLedgerEntryView {
  entryId: string;
  entryKind: "topup" | "usage";
  status: "pending" | "settled" | "released" | "expired";
  requestId: string | null;
  topupReportId: string | null;
  providerPreference: AiCreditProviderPreference | null;
  taskKind: AiTaskKind | null;
  promptTokens: number;
  completionTokens: number;
  reservedMicroUsd: number;
  billedMicroUsd: number;
  billedUsd: string;
  creditMicroUsd: number;
  creditUsd: string;
  paymentCurrency: "USD" | "VES" | null;
  paidAmount: string | null;
  bcvRateVes: string | null;
  effectiveRateVes: string | null;
  fxSpreadBps: number | null;
  balanceAfterMicroUsd: number;
  balanceAfterUsd: string;
  createdAt: string;
  settledAt: string | null;
}

export interface AiCreditsPage<T> {
  items: T[];
  total: number;
}

export interface AiCreditsQuoteView {
  creditUsd: string;
  creditMicroUsd: number;
  currency: "USD" | "VES";
  amountDue: string;
  amountUsd: string | null;
  amountVes: string | null;
  amountEur?: string | null;
  bcvRateId: string | null;
  bcvRateVes: string | null;
  bcvRateEur?: string | null;
  bcvRateDate: string | null;
  bcvRateSource: string | null;
  bcvRateFetchedAt: string | null;
  fxSpreadBps: number;
  effectiveRateVes: string | null;
  quotedAt: string;
}

export interface AiCreditTopupEvidenceView {
  evidenceId: string;
  contentType: "image/jpeg" | "image/png" | "application/pdf";
  sizeBytes: number;
  sha256: string;
  uploadedAt: string;
}

export interface AiCreditTopupReportView {
  reportId: string;
  accountId: string;
  status: "pending" | "approved" | "rejected";
  creditUsd: string;
  creditMicroUsd: number;
  paymentCurrency: "USD" | "VES";
  expectedAmount: string;
  bcvRateId: string | null;
  bcvRateVes: string | null;
  bcvRateDate: string | null;
  bcvRateFetchedAt: string | null;
  fxSpreadBps: number;
  effectiveRateVes: string | null;
  declaredPaidOn: string;
  declaredAmount: string;
  declaredMethod: string;
  declaredReferenceLast4: string | null;
  declaredNote: string | null;
  evidence: AiCreditTopupEvidenceView | null;
  reviewedAt: string | null;
  verifiedPaidOn: string | null;
  verifiedAmount: string | null;
  rejectionReason: string | null;
  createdAt: string;
  version: number;
}

export interface AiCreditsBinaryContent {
  bytes: number[];
  contentType: string;
  fileName: string;
}

export interface AiPrivacyReport {
  privacyBadge: AiPrivacyBadgeKind;
  pseudonymizedFields: number;
  redactedSpans: number;
  excludedConfidentialRecords: number;
  bestEffortFreeTextScrubbed: boolean;
}

export interface AiEncounterDraft {
  reason: string | null;
  hpi: string | null;
  findings: string | null;
  assessment: string | null;
  indications: string | null;
}

export interface AiAddendumDraft {
  note: string;
}

export interface AiMeasurementDraft {
  kind: string;
  label: string;
  value: number | null;
  systolicValue?: number | null;
  diastolicValue?: number | null;
  unit: string;
}

export interface AiDiagnosisDraft {
  icd10Code: string;
  display: string;
  mentionedByClinician: boolean;
}

export interface AiPrescriptionItemDraft {
  medicationName: string;
  presentation: string | null;
  dosage: string | null;
  frequency: string | null;
  duration: string | null;
  instructions: string | null;
}

export interface AiPrescriptionDraft {
  items: AiPrescriptionItemDraft[];
  generalIndications: string | null;
}

export interface AiDiagnosticOrderItemDraft {
  examName: string;
  instructions: string | null;
}

export interface AiDiagnosticOrderDraft {
  items: AiDiagnosticOrderItemDraft[];
  clinicalIndication: string | null;
}

export interface AiFollowUpDraft {
  suggestedDays: number | null;
  preferredDate: string | null;
  preferredTime: string | null;
  reason: string | null;
}

export interface AiDraftBundle {
  mode: "encounter" | "addendum";
  encounterClosed: boolean;
  encounterDraft: AiEncounterDraft | null;
  addendumDraft: AiAddendumDraft | null;
  measurements: AiMeasurementDraft[];
  diagnoses: AiDiagnosisDraft[];
  prescriptionDraft: AiPrescriptionDraft | null;
  diagnosticOrderDraft: AiDiagnosticOrderDraft | null;
  followUpDraft: AiFollowUpDraft | null;
  warnings: string[];
  rawFallbackText: string | null;
  privacyReport: AiPrivacyReport;
  billedMicroUsd: number | null;
  balanceAfterMicroUsd: number | null;
}

export interface AiBriefingSummary {
  summaryBullets: string[];
  activeAlerts: string[];
  privacyReport: AiPrivacyReport;
  billedMicroUsd: number | null;
  balanceAfterMicroUsd: number | null;
}

export interface AiCommandIntent {
  action: "book_appointment" | "open_patient" | "record_vitals" | "unknown";
  summary: string;
  patientQuery: string | null;
  date: string | null;
  time: string | null;
  reason: string | null;
  measurements: AiMeasurementDraft[];
  warnings: string[];
  privacyReport: AiPrivacyReport;
}

export function parseAiError(error: unknown): AiError {
  if (error && typeof error === "object" && "message" in error) {
    const rec = error as { code?: unknown; message?: unknown; correlationId?: unknown };
    return {
      code: typeof rec.code === "string" ? rec.code : "AI_ERROR",
      message:
        typeof rec.message === "string" && rec.message.trim()
          ? rec.message
          : "No se pudo completar la operación de IA.",
      correlationId: typeof rec.correlationId === "string" ? rec.correlationId : undefined,
    };
  }
  return {
    code: "AI_ERROR",
    message: typeof error === "string" && error.trim() ? error : "No se pudo completar la operación de IA.",
  };
}

export function formatMicroUsd(microUsd: number): string {
  const safe = Number.isFinite(microUsd) ? microUsd : 0;
  return `$${(safe / 1_000_000).toFixed(2)}`;
}

/** Approximate consultation estimate using average ~1.4 cents per structured note. */
export function estimateConsultationsFromMicroUsd(availableMicroUsd: number): number {
  if (!Number.isFinite(availableMicroUsd) || availableMicroUsd <= 0) return 0;
  return Math.max(0, Math.floor(availableMicroUsd / 14_000));
}

export function privacyBadgeMeta(kind: AiPrivacyBadgeKind): {
  label: string;
  tone: "green" | "amber" | "neutral";
} {
  switch (kind) {
    case "local":
      return { label: "En este equipo", tone: "green" };
    case "zero_data_retention":
      return { label: "Privacidad protegida", tone: "green" };
    case "external":
      return { label: "Tu propia IA", tone: "amber" };
    default:
      return { label: "Desactivada", tone: "neutral" };
  }
}

export async function getAiStatus(): Promise<AiStatusView> {
  return invoke<AiStatusView>("ai_get_status");
}

export async function saveAiConfig(request: {
  providerKind: AiProviderKind;
  creditsProvider: AiCreditProviderPreference;
  acpAdapter: AcpAdapterId;
  acpCustomPath: string | null;
  acpPrivacyConsentAccepted: boolean;
  byokProvider: ByokProviderId;
  byokModel: string;
  ollamaEndpoint: string;
  ollamaModel: string;
}): Promise<AiStatusView> {
  return invoke<AiStatusView>("ai_save_config", { request });
}

export async function setByokKey(request: {
  provider: ByokProviderId;
  apiKey: string | null;
}): Promise<AiStatusView> {
  return invoke<AiStatusView>("ai_set_byok_key", { request });
}

export async function detectAcpAdapters(request?: {
  adapterId?: AcpAdapterId;
  customPath?: string | null;
}): Promise<AcpAdapterStatus[]> {
  return invoke<AcpAdapterStatus[]>("ai_detect_acp_adapters", { request: request ?? null });
}

export async function testAcpAdapter(request: {
  adapterId: AcpAdapterId;
  customPath?: string | null;
  privacyConsentAccepted?: boolean;
}): Promise<AcpHandshakeResult> {
  return invoke<AcpHandshakeResult>("ai_test_acp_adapter", { request });
}

export async function listOllamaModels(endpoint: string): Promise<OllamaModelInfo[]> {
  return invoke<OllamaModelInfo[]>("ai_list_ollama_models", { request: { endpoint } });
}

export async function getAiCreditsBalance(): Promise<AiCreditsBalanceView> {
  return invoke<AiCreditsBalanceView>("ai_credits_get_balance");
}

export async function listAiCreditLedger(request?: {
  page?: number;
  shows?: number;
  entryKind?: string;
  status?: string;
}): Promise<AiCreditsPage<AiCreditLedgerEntryView>> {
  return invoke<AiCreditsPage<AiCreditLedgerEntryView>>("ai_credits_list_ledger", {
    request: request ?? null,
  });
}

export async function getAiCreditsQuote(request: {
  creditUsd: string;
  currency: "USD" | "VES";
}): Promise<AiCreditsQuoteView> {
  return invoke<AiCreditsQuoteView>("ai_credits_get_quote", { request });
}

export async function submitAiCreditTopupReport(request: {
  operationId?: string;
  creditUsd: string;
  paymentCurrency: "USD" | "VES";
  declaredPaidOn: string;
  declaredAmount: string;
  declaredMethod: string;
  declaredReferenceLast4?: string;
  declaredNote?: string;
}): Promise<AiCreditTopupReportView> {
  return invoke<AiCreditTopupReportView>("ai_credits_submit_topup_report", { request });
}

export async function listAiCreditTopupReports(request?: {
  page?: number;
  shows?: number;
  status?: string;
}): Promise<AiCreditsPage<AiCreditTopupReportView>> {
  return invoke<AiCreditsPage<AiCreditTopupReportView>>("ai_credits_list_topup_reports", {
    request: request ?? null,
  });
}

export async function uploadAiCreditTopupEvidence(request: {
  reportId: string;
  fileName: string;
  bytes: number[];
}): Promise<AiCreditTopupEvidenceView> {
  return invoke<AiCreditTopupEvidenceView>("ai_credits_upload_topup_evidence", { request });
}

export async function downloadAiCreditTopupEvidence(
  reportId: string,
): Promise<AiCreditsBinaryContent> {
  return invoke<AiCreditsBinaryContent>("ai_credits_download_topup_evidence", {
    request: { reportId },
  });
}

export async function generateConsultationDraft(request: {
  patientId: string;
  encounterId: string | null;
  clinicianInput: string;
  taskKind?: AiTaskKind;
}): Promise<AiDraftBundle> {
  return invoke<AiDraftBundle>("ai_generate_consultation_draft", { request });
}

export async function generatePreVisitBriefing(
  patientId: string,
): Promise<AiBriefingSummary> {
  return invoke<AiBriefingSummary>("ai_generate_pre_visit_briefing", {
    request: { patientId },
  });
}

export async function interpretAiCommand(request: {
  query: string;
  todayCivil: string;
}): Promise<AiCommandIntent> {
  return invoke<AiCommandIntent>("ai_interpret_command", { request });
}

export interface SoapDraftOverrides {
  reason?: string;
  hpi?: string;
  findings?: string;
  assessment?: string;
  indications?: string;
}

const VALID_AI_MEASUREMENT_KINDS = new Set([
  "weight",
  "temperature",
  "oxygen_saturation",
  "heart_rate",
  "blood_pressure",
  "length",
  "height",
  "head_circumference",
  "respiratory_rate",
  "mid_upper_arm_circumference",
  "abdominal_circumference",
  "thoracic_circumference",
  "anterior_fontanelle",
]);

export function normalizeMeasurementUcumUnit(kind: string, rawUnit: string): string {
  const clean = rawUnit.trim().toLowerCase();
  switch (kind.trim()) {
    case "weight":
      return "kg";
    case "temperature":
      return "Cel";
    case "oxygen_saturation":
      return "%";
    case "heart_rate":
    case "respiratory_rate":
      return "/min";
    case "blood_pressure":
      return "mm[Hg]";
    case "length":
    case "height":
    case "head_circumference":
    case "mid_upper_arm_circumference":
    case "abdominal_circumference":
    case "thoracic_circumference":
    case "anterior_fontanelle":
      return "cm";
    default:
      return clean || "cm";
  }
}

export function buildMeasurementBatchInputs<Kind extends string>(
  patientId: string,
  encounterId: string | null,
  measurements: AiMeasurementDraft[],
) {
  return measurements
    .filter((m) => {
      if (!VALID_AI_MEASUREMENT_KINDS.has(m.kind)) return false;
      return m.kind === "blood_pressure"
        ? m.systolicValue !== null &&
            m.systolicValue !== undefined &&
            m.diastolicValue !== null &&
            m.diastolicValue !== undefined
        : m.value !== null && m.value !== undefined;
    })
    .map((m) => {
      const isBp = m.kind === "blood_pressure";
      return {
        patientId,
        encounter: encounterId ? { encounterId, operationId: null } : null,
        kind: m.kind as Kind,
        measuredAt: null,
        capturedAtLocal: null,
        method: null,
        bodySite: null,
        value: isBp ? null : m.value,
        systolicValue: isBp ? (m.systolicValue ?? null) : null,
        diastolicValue: isBp ? (m.diastolicValue ?? null) : null,
        unit: normalizeMeasurementUcumUnit(m.kind, m.unit),
      };
    });
}
