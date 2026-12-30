import { Link } from "react-router-dom";
import {
  ArrowRight,
  CalendarBlank,
  Package,
  Receipt,
  Users,
  WarningCircle,
} from "@phosphor-icons/react";
import type { BillingMetricsView } from "../../shared/api/billing";
import type { InventorySummaryView } from "../../shared/api/inventory";
import { amountByCurrency, formatMoney } from "../billing/presentation";
import {
  formatHours,
  formatPercent,
  type AppointmentAnalytics,
  type InventoryAnalytics,
  type PatientAnalytics,
} from "./analytics-helpers";

interface BarItem {
  key: string;
  label: string;
  valueLabel: string;
  count: number;
  meta?: string;
}

function AnalyticsBarList({
  items,
  emptyText,
}: {
  items: BarItem[];
  emptyText: string;
}) {
  if (items.length === 0) {
    return <p className="muted small">{emptyText}</p>;
  }
  const max = Math.max(1, ...items.map((item) => item.count));

  return (
    <ul className="analytics-bar-list">
      {items.map((item) => {
        const widthPct = Math.round((item.count / max) * 100);
        return (
          <li key={item.key} className="analytics-bar-row">
            <div className="analytics-bar-head">
              <span className="analytics-bar-label">{item.label}</span>
              <span className="analytics-bar-value tabular-nums">
                {item.valueLabel}
              </span>
            </div>
            <div className="analytics-bar-track" aria-hidden="true">
              <div
                className="analytics-bar-fill"
                style={{ inlineSize: `${widthPct}%` }}
              />
            </div>
            {item.meta && (
              <span className="small muted tabular-nums">{item.meta}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function formatInventoryValuationLabel(analytics: InventoryAnalytics): string | null {
  const parts: string[] = [];
  if (analytics.valuation.usd !== "0.00") {
    parts.push(formatMoney(analytics.valuation.usd, "USD"));
  }
  if (analytics.valuation.ves !== "0.00") {
    parts.push(formatMoney(analytics.valuation.ves, "VES"));
  }
  if (parts.length > 0) {
    return parts.join(" · ");
  }
  if (analytics.valuation.valuedItemsCount > 0) {
    return formatMoney("0.00", "USD");
  }
  return null;
}

export function AnalyticsOverviewSection({
  appointments,
  appointmentsError = null,
  patients,
  patientsError = null,
  canReadBilling,
  billingMetrics,
  billingError,
  canReadInventory,
  inventorySummary,
  inventoryAnalytics,
  inventoryError = null,
  onSelectTab,
}: {
  appointments: AppointmentAnalytics;
  appointmentsError?: string | null;
  patients: PatientAnalytics;
  patientsError?: string | null;
  canReadBilling: boolean;
  billingMetrics: BillingMetricsView | null;
  billingError: string | null;
  canReadInventory: boolean;
  inventorySummary: InventorySummaryView | null;
  inventoryAnalytics: InventoryAnalytics | null;
  inventoryError?: string | null;
  onSelectTab: (tab: "overview" | "appointments" | "patients" | "billing" | "inventory") => void;
}) {
  const inventoryValuationLabel = inventoryAnalytics
    ? formatInventoryValuationLabel(inventoryAnalytics)
    : null;

  return (
    <div className="analytics-stack">
      <div className="analytics-kpi-grid">
        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <Link to="/agenda" className="analytics-kpi-link">
              Citas del periodo
            </Link>
            <CalendarBlank size={16} aria-hidden="true" />
          </div>
          {appointmentsError ? (
            <p className="analytics-kpi-sub">{appointmentsError}</p>
          ) : (
            <>
              <strong className="analytics-kpi-value tabular-nums">
                {appointments.total}
              </strong>
              <p className="analytics-kpi-sub tabular-nums">
                {appointments.completed} completadas · Asistencia{" "}
                {formatPercent(appointments.attendanceRatePct)}
              </p>
            </>
          )}
        </article>

        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <Link to="/pacientes" className="analytics-kpi-link">
              Pacientes activos
            </Link>
            <Users size={16} aria-hidden="true" />
          </div>
          {patientsError ? (
            <p className="analytics-kpi-sub">{patientsError}</p>
          ) : (
            <>
              <strong className="analytics-kpi-value tabular-nums">
                {patients.active}
              </strong>
              <p className="analytics-kpi-sub tabular-nums">
                {patients.attendedInPeriod} atendidos en el periodo ·{" "}
                {formatPercent(patients.completionRatePct)} fichas completas
              </p>
            </>
          )}
        </article>

        {canReadBilling && (
          <article className="analytics-kpi-card">
            <div className="analytics-kpi-head">
              <Link to="/facturacion" className="analytics-kpi-link">
                Recaudado del periodo
              </Link>
              <Receipt size={16} aria-hidden="true" />
            </div>
            {billingError ? (
              <p className="analytics-kpi-sub">{billingError}</p>
            ) : billingMetrics ? (
              <>
                <strong className="analytics-kpi-value tabular-nums">
                  {formatMoney(amountByCurrency(billingMetrics.collected, "USD"), "USD")}
                </strong>
                <p className="analytics-kpi-sub tabular-nums">
                  {formatMoney(amountByCurrency(billingMetrics.collected, "VES"), "VES")} ·{" "}
                  {billingMetrics.pendingReview} reportes por revisar
                </p>
              </>
            ) : (
              <p className="analytics-kpi-sub">Sin datos financieros en el rango.</p>
            )}
          </article>
        )}

        {canReadInventory && (
          <article className="analytics-kpi-card">
            <div className="analytics-kpi-head">
              <Link to="/inventario" className="analytics-kpi-link">
                Inventario activo
              </Link>
              <Package size={16} aria-hidden="true" />
            </div>
            {inventoryError ? (
              <p className="analytics-kpi-sub">{inventoryError}</p>
            ) : inventorySummary ? (
              <>
                <strong className="analytics-kpi-value tabular-nums">
                  {inventorySummary.activeItemsCount}
                </strong>
                <p className="analytics-kpi-sub tabular-nums">
                  {inventorySummary.lowStockCount + inventorySummary.outOfStockCount} alertas de stock ·{" "}
                  {inventoryValuationLabel ?? `${inventorySummary.expiring30DCount} por vencer`}
                </p>
              </>
            ) : (
              <p className="analytics-kpi-sub">Sin datos de inventario disponibles.</p>
            )}
          </article>
        )}
      </div>

      <div className="analytics-panels-grid">
        <section className="analytics-card" aria-label="Estado de citas">
          <div className="analytics-card-head">
            <h2>Citas por estado</h2>
            <button
              type="button"
              className="btn btn--subtle small-button"
              onClick={() => onSelectTab("appointments")}
            >
              Ver detalle
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
          <AnalyticsBarList
            items={appointments.byStatus.map((row) => ({
              key: row.status,
              label: row.label,
              valueLabel: String(row.count),
              count: row.count,
            }))}
            emptyText="Sin citas registradas en este periodo."
          />
        </section>

        <section className="analytics-card" aria-label="Servicios más solicitados">
          <div className="analytics-card-head">
            <h2>Servicios más solicitados</h2>
            <button
              type="button"
              className="btn btn--subtle small-button"
              onClick={() => onSelectTab("appointments")}
            >
              Agenda y citas
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
          <AnalyticsBarList
            items={appointments.byService.slice(0, 5).map((row) => ({
              key: row.name,
              label: row.name,
              valueLabel: `${row.count} (${formatHours(row.hours)})`,
              count: row.count,
            }))}
            emptyText="Sin servicios agendados en este periodo."
          />
        </section>
      </div>
    </div>
  );
}

export function AnalyticsAppointmentsSection({
  appointments,
  error = null,
}: {
  appointments: AppointmentAnalytics;
  error?: string | null;
}) {
  return (
    <div className="analytics-stack">
      {error && (
        <div className="billing-notice billing-notice--error" role="alert">
          <WarningCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      <div className="analytics-kpi-grid">
        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <span>Total de citas</span>
          </div>
          <strong className="analytics-kpi-value tabular-nums">
            {appointments.total}
          </strong>
          <p className="analytics-kpi-sub tabular-nums">
            {appointments.uniquePatients} pacientes distintos
          </p>
        </article>

        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <span>Tasa de asistencia</span>
          </div>
          <strong className="analytics-kpi-value tabular-nums">
            {formatPercent(appointments.attendanceRatePct)}
          </strong>
          <p className="analytics-kpi-sub tabular-nums">
            {appointments.completed} completadas vs {appointments.noShow} inasistencias
          </p>
        </article>

        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <span>Tasa de cancelación</span>
          </div>
          <strong className="analytics-kpi-value tabular-nums">
            {formatPercent(appointments.cancellationRatePct)}
          </strong>
          <p className="analytics-kpi-sub tabular-nums">
            {appointments.cancelled} canceladas · Confirmación{" "}
            {formatPercent(appointments.confirmationRatePct)}
          </p>
        </article>

        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <span>Horas clínicas agendadas</span>
          </div>
          <strong className="analytics-kpi-value tabular-nums">
            {formatHours(appointments.scheduledHours)}
          </strong>
          <p className="analytics-kpi-sub tabular-nums">
            {formatHours(appointments.completedHours)} completadas
          </p>
        </article>
      </div>

      <div className="analytics-panels-grid">
        <section className="analytics-card" aria-label="Distribución por estado">
          <h2>Distribución por estado</h2>
          <AnalyticsBarList
            items={appointments.byStatus.map((row) => ({
              key: row.status,
              label: row.label,
              valueLabel: String(row.count),
              count: row.count,
            }))}
            emptyText="Sin citas en el rango seleccionado."
          />
        </section>

        <section className="analytics-card" aria-label="Carga por día de la semana">
          <h2>Carga por día de la semana</h2>
          <AnalyticsBarList
            items={appointments.byWeekday.map((row) => ({
              key: String(row.dayIndex),
              label: row.label,
              valueLabel: String(row.count),
              count: row.count,
            }))}
            emptyText="Sin citas activas en el rango."
          />
        </section>

        <section className="analytics-card" aria-label="Servicios solicitados">
          <h2>Servicios</h2>
          <AnalyticsBarList
            items={appointments.byService.slice(0, 8).map((row) => ({
              key: row.name,
              label: row.name,
              valueLabel: `${row.count}`,
              count: row.count,
              meta: `${row.completed} completadas · ${formatHours(row.hours)}`,
            }))}
            emptyText="Sin servicios en el rango seleccionado."
          />
        </section>

        <section className="analytics-card" aria-label="Actividad por profesional">
          <h2>Profesionales</h2>
          <AnalyticsBarList
            items={appointments.byProfessional.slice(0, 8).map((row) => ({
              key: row.name,
              label: row.name,
              valueLabel: `${row.count}`,
              count: row.count,
              meta: `${row.completed} completadas · ${row.noShow} inasistencias`,
            }))}
            emptyText="Sin profesionales con citas en el rango."
          />
        </section>
      </div>
    </div>
  );
}

export function AnalyticsPatientsSection({
  patients,
  error = null,
}: {
  patients: PatientAnalytics;
  error?: string | null;
}) {
  return (
    <div className="analytics-stack">
      {error && (
        <div className="billing-notice billing-notice--error" role="alert">
          <WarningCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      <div className="analytics-kpi-grid">
        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <span>Pacientes activos</span>
          </div>
          <strong className="analytics-kpi-value tabular-nums">
            {patients.active}
          </strong>
          <p className="analytics-kpi-sub tabular-nums">
            {patients.total} totales en directorio
          </p>
        </article>

        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <span>Atendidos en el periodo</span>
          </div>
          <strong className="analytics-kpi-value tabular-nums">
            {patients.attendedInPeriod}
          </strong>
          <p className="analytics-kpi-sub">Con al menos una cita completada</p>
        </article>

        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <span>Fichas completas</span>
          </div>
          <strong className="analytics-kpi-value tabular-nums">
            {formatPercent(patients.completionRatePct)}
          </strong>
          <p className="analytics-kpi-sub tabular-nums">
            {patients.completeProfiles} completas · {patients.incompleteProfiles} incompletas
          </p>
        </article>

        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <span>Pacientes inactivos</span>
          </div>
          <strong className="analytics-kpi-value tabular-nums">
            {patients.inactive}
          </strong>
          <p className="analytics-kpi-sub">Archivados en directorio</p>
        </article>
      </div>

      <section className="analytics-card" aria-label="Distribución etaria del directorio">
        <h2>Distribución por grupo etario</h2>
        <AnalyticsBarList
          items={patients.ageGroups.map((row) => ({
            key: row.id,
            label: row.label,
            valueLabel: String(row.count),
            count: row.count,
          }))}
          emptyText="No hay pacientes registrados en la cuenta."
        />
      </section>
    </div>
  );
}

export function AnalyticsInventorySection({
  summary,
  analytics,
  restockCount,
}: {
  summary: InventorySummaryView;
  analytics: InventoryAnalytics;
  restockCount: number;
}) {
  return (
    <div className="analytics-stack">
      <div className="analytics-kpi-grid">
        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <span>Artículos activos</span>
          </div>
          <strong className="analytics-kpi-value tabular-nums">
            {summary.activeItemsCount}
          </strong>
          <p className="analytics-kpi-sub tabular-nums">
            {analytics.valuation.valuedItemsCount} con costo unitario registrado
          </p>
        </article>

        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <span>Alertas de stock</span>
          </div>
          <strong className="analytics-kpi-value tabular-nums">
            {summary.outOfStockCount + summary.lowStockCount}
          </strong>
          <p className="analytics-kpi-sub tabular-nums">
            {summary.outOfStockCount} sin stock · {summary.lowStockCount} stock bajo
          </p>
        </article>

        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <span>Vencimientos</span>
          </div>
          <strong className="analytics-kpi-value tabular-nums">
            {summary.expiredCount + summary.expiring30DCount}
          </strong>
          <p className="analytics-kpi-sub tabular-nums">
            {summary.expiredCount} vencidos · {summary.expiring30DCount} por vencer (30 d)
          </p>
        </article>

        <article className="analytics-kpi-card">
          <div className="analytics-kpi-head">
            <span>Reposición sugerida</span>
          </div>
          <strong className="analytics-kpi-value tabular-nums">
            {restockCount}
          </strong>
          <p className="analytics-kpi-sub">
            <Link to="/inventario/reposicion">Ver lista de reposición</Link>
          </p>
        </article>
      </div>

      <div className="analytics-panels-grid">
        <section className="analytics-card" aria-label="Valoración de inventario por moneda">
          <h2>Valor estimado de stock por moneda</h2>
          <p className="small muted">
            Los montos en USD y VES se calculan por separado según el último costo unitario.
          </p>
          <div className="billing-kpi-row">
            <span className="billing-kpi-label">Stock valorado en USD</span>
            <span className="billing-kpi-value tabular-nums">
              {formatMoney(analytics.valuation.usd, "USD")}
            </span>
          </div>
          <div className="billing-kpi-row">
            <span className="billing-kpi-label">Stock valorado en VES</span>
            <span className="billing-kpi-value tabular-nums">
              {formatMoney(analytics.valuation.ves, "VES")}
            </span>
          </div>
          {analytics.valuation.unvaluedItemsCount > 0 && (
            <p className="small muted tabular-nums">
              {analytics.valuation.unvaluedItemsCount} artículos activos sin costo unitario.
            </p>
          )}
        </section>

        <section className="analytics-card" aria-label="Artículos por categoría">
          <div className="analytics-card-head">
            <h2>Artículos por categoría</h2>
            <Link to="/inventario" className="btn btn--subtle small-button">
              Ir a Inventario
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
          <AnalyticsBarList
            items={analytics.byCategory.map((row) => ({
              key: row.category,
              label: row.label,
              valueLabel: String(row.count),
              count: row.count,
              meta: row.lowOrOut > 0 ? `${row.lowOrOut} con alerta de stock` : undefined,
            }))}
            emptyText="Sin artículos activos en el inventario."
          />
        </section>
      </div>
    </div>
  );
}
