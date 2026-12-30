import { invoke } from "@tauri-apps/api/core";

export type BillingCurrency = "USD" | "VES";
export type ChargeStatus = "draft" | "issued" | "cancelled";
export type BalanceState = "unpaid" | "partially_paid" | "paid";
export type PriceSource = "offer" | "base" | "manual";
export type PaymentOrigin = "patient_report" | "staff_entry";
export type PaymentStatus = "active" | "annulled";
export type ReportStatus = "pending" | "approved" | "rejected";
export type GrantAction = "read_charge" | "submit_report" | "read_result" | "read_receipt";

export interface BillingError {
  code: string;
  message: string;
  correlationId?: string;
  operationId?: string;
}

export interface BillingAccessView {
  isOwner: boolean;
  billingRead: boolean;
  billingCharges: boolean;
  billingReview: boolean;
}

export interface BillingPage<T> {
  items: T[];
  total: number;
}

export interface BillingBalanceView {
  paid: string;
  outstanding: string;
  state: BalanceState;
}

export interface ChargeView {
  chargeId: string;
  patientId: string;
  appointmentId: string | null;
  encounterId: string | null;
  serviceId: string | null;
  description: string;
  amount: string;
  currency: BillingCurrency;
  priceSource: PriceSource;
  status: ChargeStatus;
  balance: BillingBalanceView;
  issuedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  version: number;
}

export interface ChargeHistoryEntry {
  entryId: string;
  action: string;
  chargeVersion: number;
  actorId: string;
  reason: string | null;
  createdAt: string;
}

export interface ChargePaymentEntry {
  paymentId: string;
  origin: PaymentOrigin;
  amount: string;
  currency: BillingCurrency;
  sourceAmount: string | null;
  exchangeRate: string | null;
  exchangeRateDate: string | null;
  exchangeRateSource: string | null;
  paidOn: string;
  method: string;
  referenceLast4: string | null;
  evidenceNote: string | null;
  status: PaymentStatus;
  registeredBy: string;
  annulledAt: string | null;
  annulmentReason: string | null;
  createdAt: string;
  version: number;
}

export interface ChargeDetailView extends ChargeView {
  history: ChargeHistoryEntry[];
  payments: ChargePaymentEntry[];
}

export interface LocalChargeDraftView {
  chargeId: string;
  operationId: string;
  patientId: string;
  appointmentId: string | null;
  encounterId: string | null;
  serviceId: string | null;
  description: string | null;
  amount: string | null;
  currency: BillingCurrency | null;
  adjustReason: string | null;
  expectedVersion: number;
  nextExpectedVersion: number;
  action: "CreatePatientCharge" | "UpdatePatientCharge";
  syncStatus: string;
  acceptedVersion: number | null;
  reviewCode: string | null;
  updatedAt: number;
}

export interface LocalPaymentView {
  paymentId: string;
  chargeId: string;
  patientId: string;
  origin: PaymentOrigin;
  amount: string;
  currency: BillingCurrency;
  status: PaymentStatus;
  paidOn: string;
  registeredBy: string;
  updatedAt: string;
  version: number;
}

export interface LocalDraftSaved {
  chargeId: string;
  operationId: string;
  syncStatus: string;
}

export interface ChargeMutationResult {
  operationId: string;
  status: string;
  entityVersion: number | null;
  code: string | null;
}

export interface PriceResolutionView {
  serviceId: string;
  source: PriceSource;
  amount: string;
  currency: BillingCurrency;
  resolvedAt: string;
}

export interface PaymentView {
  paymentId: string;
  chargeId: string;
  patientId: string;
  origin: PaymentOrigin;
  amount: string;
  currency: BillingCurrency;
  sourceAmount: string | null;
  exchangeRate: string | null;
  exchangeRateDate: string | null;
  exchangeRateSource: string | null;
  paidOn: string;
  method: string;
  referenceLast4: string | null;
  evidenceNote: string | null;
  status: PaymentStatus;
  registeredBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  balance: BillingBalanceView | null;
}

export interface BinaryContent {
  bytes: number[];
  contentType: string;
  fileName: string;
}

export interface DeclaredPaymentView {
  paidOn: string;
  amount: string;
  currency: BillingCurrency;
  method: string;
  referenceLast4: string | null;
  note: string | null;
}

export interface EvidenceMetaView {
  contentType: string;
  sizeBytes: number;
  sha256: string;
  uploadedAt: string;
}

export interface ReferenceWarningView {
  reportId: string;
  status: string;
  declaredPaidOn: string;
  declaredAmount: string;
}

export interface ReviewOutcomeView {
  decision: "approved" | "rejected";
  reviewerId: string;
  verifiedPaidOn: string | null;
  verifiedAmount: string | null;
  verifiedCurrency: BillingCurrency | null;
  reason: string | null;
  internalNote: string | null;
  decidedAt: string;
}

export interface ReviewItemView {
  reportId: string;
  chargeId: string;
  patientId: string;
  status: ReportStatus;
  declared: DeclaredPaymentView;
  evidence: EvidenceMetaView | null;
  previousReportId: string | null;
  createdAt: string;
  version: number;
}

export interface ReviewDetailView extends ReviewItemView {
  resubmissions: string[];
  referenceWarnings: ReferenceWarningView[];
  review: ReviewOutcomeView | null;
}

export interface ApprovalResultView {
  reportId: string;
  decision: "approved";
  paymentId: string;
  chargeId: string;
  patientId: string;
  amount: string;
  currency: BillingCurrency;
  sourceAmount: string | null;
  status: PaymentStatus;
  paidOn: string;
  registeredBy: string;
  updatedAt: string;
  version: number;
  balance: BillingBalanceView;
  duplicate: boolean;
}

export interface GrantView {
  grantId: string;
  patientId: string;
  chargeId: string | null;
  appointmentId: string | null;
  actions: GrantAction[];
  expiresAt: string;
  revokedAt: string | null;
  status: "active" | "expired" | "revoked";
}

export interface GrantIssuedView {
  grantId: string;
  secret: string | null;
  actions: GrantAction[];
  expiresAt: string;
  duplicate: boolean;
}

export interface BillingRateView {
  rateId: string;
  rateDate: string;
  rateVesPerUsd: string;
  source: string;
  registeredAt: string;
}

export interface CurrencyAmountView {
  currency: BillingCurrency;
  amount: string;
}

export interface BillingMetricsView {
  charged: CurrencyAmountView[];
  collected: CurrencyAmountView[];
  outstanding: CurrencyAmountView[];
  annulments: CurrencyAmountView[];
  pendingReview: number;
  partiallyPaid: number;
  paidCharges: number;
  basisChargedBy: string;
  basisCollectedBy: string;
  from: string;
  until: string;
}

export const getBillingAccess = () => invoke<BillingAccessView>("billing_get_access");
export const listLocalCharges = (patientId?: string) =>
  invoke<ChargeView[]>("billing_list_local_charges", {
    request: patientId ? { patientId } : null,
  });
export const listLocalDrafts = (patientId?: string) =>
  invoke<LocalChargeDraftView[]>("billing_list_local_drafts", {
    request: patientId ? { patientId } : null,
  });
export const getLocalCharge = (chargeId: string) =>
  invoke<ChargeView | null>("billing_get_local_charge", { request: { chargeId } });
export const listLocalPayments = (chargeId?: string) =>
  invoke<LocalPaymentView[]>("billing_list_local_payments", {
    request: chargeId ? { chargeId } : null,
  });
export const createChargeDraft = (request: {
  patientId: string;
  appointmentId?: string | null;
  encounterId?: string | null;
  serviceId?: string | null;
  description?: string | null;
  amount?: string | null;
  currency?: BillingCurrency | null;
  adjustReason?: string | null;
}) => invoke<LocalDraftSaved>("billing_create_charge_draft", { request });
export const updateChargeDraft = (request: {
  chargeId: string;
  patientId?: string | null;
  expectedVersion: number;
  description?: string | null;
  amount?: string | null;
  currency?: BillingCurrency | null;
  adjustReason?: string | null;
}) => invoke<LocalDraftSaved>("billing_update_charge_draft", { request });
export const discardLocalDraft = (chargeId: string) =>
  invoke<boolean>("billing_discard_local_draft", { request: { chargeId } });

export const resolveBillingPrice = (serviceId: string, professionalId: string) =>
  invoke<PriceResolutionView>("billing_resolve_price", {
    request: { serviceId, professionalId },
  });
export const listRemoteCharges = (request?: {
  page?: number;
  shows?: number;
  patientId?: string | null;
  appointmentId?: string | null;
  status?: ChargeStatus | null;
  currency?: BillingCurrency | null;
  from?: string | null;
  until?: string | null;
}) => invoke<BillingPage<ChargeView>>("billing_list_remote_charges", { request: request ?? null });
export const getRemoteCharge = (chargeId: string) =>
  invoke<ChargeDetailView>("billing_get_remote_charge", { request: { chargeId } });
export const issueBillingCharge = (
  chargeId: string,
  expectedVersion: number,
  operationId?: string | null,
) =>
  invoke<ChargeMutationResult>("billing_issue_charge", {
    request: { chargeId, expectedVersion, operationId: operationId ?? null },
  });
export const syncAndIssueBillingCharge = (
  chargeId: string,
  expectedVersion?: number | null,
  operationId?: string | null,
) =>
  invoke<ChargeMutationResult>("billing_sync_and_issue_charge", {
    request: {
      chargeId,
      expectedVersion: expectedVersion ?? null,
      operationId: operationId ?? null,
    },
  });
export const createAndIssueBillingCharge = (request: {
  operationId?: string | null;
  chargeId?: string | null;
  patientId: string;
  appointmentId?: string | null;
  encounterId?: string | null;
  serviceId?: string | null;
  description?: string | null;
  amount?: string | null;
  currency?: BillingCurrency | null;
  adjustReason?: string | null;
}) => invoke<ChargeMutationResult>("billing_create_and_issue_charge", { request });
export const cancelBillingCharge = (
  chargeId: string,
  expectedVersion: number,
  reason: string,
  operationId?: string | null,
) =>
  invoke<ChargeMutationResult>("billing_cancel_charge", {
    request: { chargeId, expectedVersion, reason, operationId: operationId ?? null },
  });
export const listRemotePayments = (request?: {
  page?: number;
  shows?: number;
  chargeId?: string | null;
  patientId?: string | null;
  status?: PaymentStatus | null;
  origin?: PaymentOrigin | null;
  from?: string | null;
  until?: string | null;
}) => invoke<BillingPage<PaymentView>>("billing_list_remote_payments", { request: request ?? null });
export const registerDirectPayment = (request: {
  chargeId: string;
  operationId?: string | null;
  expectedVersion: number;
  paidOn: string;
  amount: string;
  currency: BillingCurrency;
  method: string;
  referenceLast4?: string | null;
  evidenceNote: string;
}) => invoke<PaymentView>("billing_register_direct_payment", { request });
export const annulBillingPayment = (request: {
  paymentId: string;
  operationId?: string | null;
  expectedVersion: number;
  reason: string;
}) => invoke<PaymentView>("billing_annul_payment", { request });
export const downloadPaymentReceipt = (paymentId: string) =>
  invoke<BinaryContent>("billing_download_payment_receipt", { request: { paymentId } });
export const listBillingReports = (request?: {
  page?: number;
  shows?: number;
  status?: ReportStatus | "all" | null;
  chargeId?: string | null;
  patientId?: string | null;
  from?: string | null;
  until?: string | null;
}) => invoke<BillingPage<ReviewItemView>>("billing_list_reports", { request: request ?? null });
export const getBillingReport = (reportId: string) =>
  invoke<ReviewDetailView>("billing_get_report", { request: { reportId } });
export const downloadReportEvidence = (reportId: string) =>
  invoke<BinaryContent>("billing_download_report_evidence", { request: { reportId } });
export const approveBillingReport = (request: {
  reportId: string;
  operationId?: string | null;
  expectedVersion: number;
  verifiedPaidOn: string;
  verifiedAmount: string;
  verifiedCurrency: BillingCurrency;
  method: string;
  referenceLast4?: string | null;
  internalNote?: string | null;
}) => invoke<ApprovalResultView>("billing_approve_report", { request });
export const rejectBillingReport = (request: {
  reportId: string;
  operationId?: string | null;
  expectedVersion: number;
  reason: string;
  internalNote?: string | null;
}) => invoke<ReviewItemView>("billing_reject_report", { request });
export const issueBillingGrant = (request: {
  operationId?: string | null;
  patientId: string;
  chargeId?: string | null;
  appointmentId?: string | null;
  actions: GrantAction[];
}) => invoke<GrantIssuedView>("billing_issue_grant", { request });
export const listBillingGrants = (request?: {
  page?: number;
  shows?: number;
  patientId?: string | null;
  chargeId?: string | null;
  status?: "active" | "expired" | "revoked" | null;
}) => invoke<BillingPage<GrantView>>("billing_list_grants", { request: request ?? null });
export const revokeBillingGrant = (grantId: string) =>
  invoke<GrantView>("billing_revoke_grant", { request: { grantId } });
export const listBillingExchangeRates = (request?: {
  page?: number;
  shows?: number;
  from?: string | null;
  until?: string | null;
}) => invoke<BillingPage<BillingRateView>>("billing_list_exchange_rates", { request: request ?? null });
export const registerBillingExchangeRate = (request: {
  operationId?: string | null;
  rateDate: string;
  rateVesPerUsd: string;
  source: string;
}) => invoke<BillingRateView>("billing_register_exchange_rate", { request });
export const getBillingMetrics = (request?: {
  from?: string | null;
  until?: string | null;
  professionalId?: string | null;
  serviceId?: string | null;
  patientId?: string | null;
  currency?: BillingCurrency | null;
}) => invoke<BillingMetricsView>("billing_get_metrics", { request: request ?? null });
