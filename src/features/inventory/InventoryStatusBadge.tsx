import {
  Archive,
  CalendarBlank,
  CalendarX,
  CheckCircle,
  ClockCountdown,
  FileText,
  MinusCircle,
  PaperPlaneTilt,
  Prohibit,
  ShieldWarning,
  WarningCircle,
  WarningOctagon,
  Wrench,
  XCircle,
} from "@phosphor-icons/react";
import type {
  BatchStatus,
  CatalogStatus,
  ExpiryBand,
  InstrumentStatus,
  RestockOrderStatus,
  StockStatus,
} from "../../shared/api/inventory";
import {
  BATCH_STATUS_LABELS,
  CATALOG_STATUS_LABELS,
  EXPIRY_BAND_LABELS,
  INSTRUMENT_STATUS_LABELS,
  STOCK_STATUS_LABELS,
} from "./presentation";

export function StockStatusBadge({ status }: { status: StockStatus }) {
  const tone = status === "out_of_stock" ? "red" : status === "low_stock" ? "amber" : "green";
  const Icon = status === "out_of_stock" ? Prohibit : status === "low_stock" ? WarningCircle : CheckCircle;
  return (
    <span className="badge" data-tone={tone}>
      <Icon size={14} aria-hidden="true" />
      <span>{STOCK_STATUS_LABELS[status]}</span>
    </span>
  );
}

export function ExpiryBandBadge({ band }: { band: ExpiryBand }) {
  const tone =
    band === "expired"
      ? "red"
      : band === "expiring_30d"
        ? "amber"
        : band === "expiring_60d"
          ? "blue"
          : band === "valid"
            ? "green"
            : "neutral";
  const Icon =
    band === "expired"
      ? CalendarX
      : band === "expiring_30d"
        ? ClockCountdown
        : band === "valid"
          ? CheckCircle
          : CalendarBlank;
  return (
    <span className="badge" data-tone={tone}>
      <Icon size={14} aria-hidden="true" />
      <span>{EXPIRY_BAND_LABELS[band]}</span>
    </span>
  );
}

export function BatchStatusBadge({ status }: { status: BatchStatus }) {
  const tone = status === "quarantined" ? "amber" : status === "depleted" ? "neutral" : "green";
  const Icon = status === "quarantined" ? ShieldWarning : status === "depleted" ? MinusCircle : CheckCircle;
  return (
    <span className="badge" data-tone={tone}>
      <Icon size={14} aria-hidden="true" />
      <span>{BATCH_STATUS_LABELS[status]}</span>
    </span>
  );
}

export function InstrumentStatusBadge({ status }: { status: InstrumentStatus }) {
  const tone =
    status === "operational"
      ? "green"
      : status === "in_sterilization" || status === "maintenance"
        ? "amber"
        : status === "damaged"
          ? "red"
          : "neutral";
  const Icon =
    status === "operational"
      ? CheckCircle
      : status === "in_sterilization"
        ? ClockCountdown
        : status === "maintenance"
          ? Wrench
          : status === "damaged"
            ? WarningOctagon
            : Archive;
  return (
    <span className="badge" data-tone={tone}>
      <Icon size={14} aria-hidden="true" />
      <span>{INSTRUMENT_STATUS_LABELS[status]}</span>
    </span>
  );
}

export function CatalogStatusBadge({ status }: { status: CatalogStatus }) {
  const tone = status === "active" ? "green" : "neutral";
  const Icon = status === "active" ? CheckCircle : Archive;
  return (
    <span className="badge" data-tone={tone}>
      <Icon size={14} aria-hidden="true" />
      <span>{CATALOG_STATUS_LABELS[status]}</span>
    </span>
  );
}

const RESTOCK_STATUS_META: Record<
  RestockOrderStatus,
  { tone: "neutral" | "blue" | "green" | "red"; label: string }
> = {
  draft: { tone: "neutral", label: "Borrador" },
  sent: { tone: "blue", label: "Enviado" },
  received: { tone: "green", label: "Recibido" },
  cancelled: { tone: "red", label: "Cancelado" },
};

export function RestockOrderStatusBadge({ status }: { status: RestockOrderStatus }) {
  const meta = RESTOCK_STATUS_META[status];
  const Icon =
    status === "sent"
      ? PaperPlaneTilt
      : status === "received"
        ? CheckCircle
        : status === "cancelled"
          ? XCircle
          : FileText;
  return (
    <span className="badge" data-tone={meta.tone}>
      <Icon size={14} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}
