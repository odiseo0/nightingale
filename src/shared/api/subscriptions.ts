import { invoke } from "@tauri-apps/api/core";

export type SubscriptionPlanCode = "independent" | "small_practice" | "medical_center";
export type SubscriptionPeriodicity = "days_30" | "year_1";
export type SubscriptionStatus =
  | "pending_activation"
  | "active"
  | "grace"
  | "suspended"
  | "cancelled";
export type SubscriptionCurrency = "USD" | "VES";
export type SubscriptionReportStatus = "pending" | "approved" | "rejected";

export interface SubscriptionMoney {
  amount: string;
  currency: SubscriptionCurrency;
}

export interface SubscriptionGrantedPeriod {
  sequence: number;
  startsAt: string;
  endsAt: string;
  periodicity: SubscriptionPeriodicity;
}

export interface SubscriptionError {
  code: string;
  message: string;
  correlationId?: string;
}

export interface SubscriptionPage<T> {
  items: T[];
  total: number;
}

export interface SubscriptionStatusView {
  plan: { code: SubscriptionPlanCode; name: string };
  planVersion: {
    version: number;
    seatLimit: number;
    price30DUsd: string;
    priceYearUsd: string;
    currency: string;
  };
  status: SubscriptionStatus;
  currentPeriod: {
    startsAt: string;
    endsAt: string;
    periodicity: SubscriptionPeriodicity;
  } | null;
  graceEndsAt: string | null;
  seats: { used: number; limit: number };
  subscriptionVersion: number;
  updatedAt: string;
}

export interface SubscriptionQuoteView {
  quoteId: string;
  planCode: SubscriptionPlanCode;
  planVersion: number;
  periodicity: SubscriptionPeriodicity;
  amountUsd: string;
  bcvRate: string;
  bcvRateEur?: string | null;
  bcvRateDate: string;
  bcvRateSource: string;
  bcvRateFetchedAt: string;
  amountVes: string;
  amountEur?: string | null;
  quotedAt: string;
  roundingRule?: string | null;
}

export type PlatformPaymentMethodCode = "binance_usdt" | "pago_movil" | "bank_transfer";

export interface PlatformPaymentField {
  key: string;
  label: string;
  value: string;
  copyable: boolean;
}

export interface PlatformPaymentMethodView {
  code: PlatformPaymentMethodCode;
  label: string;
  currency: SubscriptionCurrency;
  displayOrder: number;
  isActive: boolean;
  isTestData: boolean;
  fields: PlatformPaymentField[];
  instructions: string | null;
  version: number;
  updatedAt: string;
}

export interface PlatformExchangeRateView {
  rateDate: string;
  rateVesPerUsd: string;
  rateVesPerEur?: string | null;
  source: string;
  fetchedAt: string;
}

export interface PlatformPaymentConfigView {
  methods: PlatformPaymentMethodView[];
  exchangeRate: PlatformExchangeRateView | null;
}

export interface SubscriptionDeclaredPayment {
  paidOn: string;
  amount: SubscriptionMoney;
  method: string;
  referenceLast4: string | null;
  note: string | null;
}

export interface SubscriptionEvidenceView {
  contentType: string;
  sizeBytes: number;
  sha256?: string | null;
  uploadedAt: string;
}

export interface SubscriptionReportView {
  reportId: string;
  planCode: SubscriptionPlanCode;
  periodicity: SubscriptionPeriodicity;
  status: SubscriptionReportStatus;
  declared: SubscriptionDeclaredPayment;
  evidence: SubscriptionEvidenceView | null;
  previousReportId: string | null;
  createdAt: string;
  version: number;
}

export interface SubscriptionReportDetailView extends SubscriptionReportView {
  review: {
    decision: "approved" | "rejected";
    reason: string | null;
    grantedPeriod?: SubscriptionGrantedPeriod | null;
    decidedAt: string;
  } | null;
}

export interface SubscriptionBinaryContent {
  bytes: number[];
  contentType: string;
  fileName: string;
}

export const getSubscriptionStatus = () =>
  invoke<SubscriptionStatusView>("subscriptions_get_status");

export const getPlatformPaymentConfig = () =>
  invoke<PlatformPaymentConfigView>("subscriptions_get_payment_config");

export const createSubscriptionQuote = (request: {
  operationId?: string | null;
  planCode: SubscriptionPlanCode;
  periodicity: SubscriptionPeriodicity;
}) => invoke<SubscriptionQuoteView>("subscriptions_create_quote", { request });

export const listSubscriptionReports = (request?: {
  page?: number;
  shows?: number;
  status?: SubscriptionReportStatus | "all" | null;
}) =>
  invoke<SubscriptionPage<SubscriptionReportView>>("subscriptions_list_reports", {
    request: request ?? null,
  });

export const getSubscriptionReport = (reportId: string) =>
  invoke<SubscriptionReportDetailView>("subscriptions_get_report", {
    request: { reportId },
  });

export const submitSubscriptionReport = (request: {
  operationId?: string | null;
  planCode: SubscriptionPlanCode;
  periodicity: SubscriptionPeriodicity;
  declaredPaidOn: string;
  declaredAmount: string;
  declaredCurrency: SubscriptionCurrency;
  declaredMethod: string;
  declaredReferenceLast4?: string | null;
  declaredNote?: string | null;
  previousReportId?: string | null;
}) => invoke<SubscriptionReportView>("subscriptions_submit_report", { request });

export const uploadSubscriptionReportEvidence = (request: {
  reportId: string;
  fileName: string;
  bytes: number[];
}) => invoke<void>("subscriptions_upload_report_evidence", { request });

export const downloadSubscriptionReportEvidence = (reportId: string) =>
  invoke<SubscriptionBinaryContent>("subscriptions_download_report_evidence", {
    request: { reportId },
  });

export const changeSubscriptionPlan = (request: {
  operationId?: string | null;
  expectedVersion: number;
  planCode: SubscriptionPlanCode;
}) => invoke<SubscriptionStatusView>("subscriptions_change_plan", { request });

export const cancelSubscription = (request: {
  operationId?: string | null;
  expectedVersion: number;
}) => invoke<SubscriptionStatusView>("subscriptions_cancel", { request });
