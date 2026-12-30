import { useCallback, useEffect, useRef, useState } from "react";
import { CircleNotch, Eye, WarningCircle } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import {
  listBillingReports,
  type BillingAccessView,
  type ReportStatus,
  type ReviewItemView,
} from "../../shared/api/billing";
import { getPatient, visibleOf } from "../../shared/api/patients";
import {
  billingErrorMessage,
  formatIsoDate,
  formatIsoDateTime,
  formatMoney,
  REPORT_STATUS_LABELS,
} from "./presentation";
import ReviewDetailModal from "./ReviewDetailModal";

const PAGE_SIZE = 50;

interface Props {
  access: BillingAccessView;
}

export default function ReviewsTab({ access }: Props) {
  const [statusFilter, setStatusFilter] = useState<"all" | ReportStatus>("pending");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<ReviewItemView[]>([]);
  const [patientNames, setPatientNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const reqRef = useRef(0);
  const namesCacheRef = useRef<Record<string, string>>({});

  const pendingIds = items.filter((i) => i.status === "pending").map((i) => i.reportId);
  const nextPendingReportId = selectedId
    ? pendingIds.find((id) => id !== selectedId) ?? null
    : null;

  const load = useCallback(async () => {
    const reqId = ++reqRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await listBillingReports({
        page,
        shows: PAGE_SIZE,
        status: statusFilter,
      });
      if (reqRef.current !== reqId) return;
      if (result.items.length === 0 && page > 1 && result.total > 0) {
        setPage(Math.max(1, Math.ceil(result.total / PAGE_SIZE)));
        return;
      }
      setItems(result.items);
      setTotal(result.total);

      const missingIds = Array.from(
        new Set(result.items.map((item) => item.patientId).filter((id) => !namesCacheRef.current[id])),
      );
      if (missingIds.length > 0) {
        const resolved = await Promise.all(
          missingIds.slice(0, PAGE_SIZE).map(async (id) => {
            const row = await getPatient(id).catch(() => null);
            const visible = row ? visibleOf(row) : null;
            return visible?.fullName ? ([id, visible.fullName] as const) : null;
          }),
        );
        if (reqRef.current !== reqId) return;
        let updated = false;
        for (const pair of resolved) {
          if (pair) {
            namesCacheRef.current[pair[0]] = pair[1];
            updated = true;
          }
        }
        if (updated) setPatientNames({ ...namesCacheRef.current });
      }
    } catch (err: unknown) {
      if (reqRef.current === reqId) setError(billingErrorMessage(err));
    } finally {
      if (reqRef.current === reqId) setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    void load();
    return () => {
      reqRef.current += 1;
    };
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="billing-stack">
      {notice && (
        <div className="billing-notice" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="billing-notice billing-notice--error" role="alert">
          <WarningCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      <div className="billing-filters">
        <div className="field">
          <label htmlFor="review-filter-status">Estado del reporte</label>
          <Select
            id="review-filter-status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "all" | ReportStatus);
              setPage(1);
            }}
          >
            <option value="pending">Pendientes</option>
            <option value="approved">Aprobados</option>
            <option value="rejected">Rechazados</option>
            <option value="all">Todos</option>
          </Select>
        </div>
      </div>

      {loading ? (
        <p className="muted" role="status">
          <CircleNotch size={16} className="spin" aria-hidden="true" /> Cargando reportes…
        </p>
      ) : items.length === 0 ? (
        <p className="muted">No hay reportes de pago en esta bandeja.</p>
      ) : (
        <>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Reportes de pago">
            <table className="data-table data-table--cards">
              <thead>
                <tr>
                  <th scope="col">Paciente</th>
                  <th scope="col">Recibido</th>
                  <th scope="col">Fecha declarada</th>
                  <th scope="col">Monto declarado</th>
                  <th scope="col">Método</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.reportId}>
                    <th scope="row" data-label="Paciente">
                      {patientNames[item.patientId] ?? `${item.patientId.slice(0, 8)}…`}
                    </th>
                    <td data-label="Recibido" className="tabular-nums">
                      {formatIsoDateTime(item.createdAt)}
                    </td>
                    <td data-label="Fecha declarada" className="tabular-nums">
                      {formatIsoDate(item.declared.paidOn)}
                    </td>
                    <td data-label="Monto declarado" className="tabular-nums">
                      {formatMoney(item.declared.amount, item.declared.currency)}
                    </td>
                    <td data-label="Método">
                      {item.declared.method}
                      {item.declared.referenceLast4 ? (
                        <span className="tabular-nums"> · ****{item.declared.referenceLast4}</span>
                      ) : null}
                    </td>
                    <td data-label="Estado">{REPORT_STATUS_LABELS[item.status]}</td>
                    <td data-label="Acciones">
                      <button
                        type="button"
                        className="btn btn--subtle"
                        onClick={() => setSelectedId(item.reportId)}
                      >
                        <Eye size={14} aria-hidden="true" />{" "}
                        {access.billingReview ? "Revisar" : "Ver"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="billing-pagination">
              <span className="small muted tabular-nums">
                Página {page} de {totalPages} ({total} reportes)
              </span>
              <div className="billing-actions-row">
                <button
                  type="button"
                  className="btn"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Anterior
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Siguiente
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <ReviewDetailModal
        open={selectedId !== null}
        reportId={selectedId}
        access={access}
        nextPendingReportId={nextPendingReportId}
        onClose={() => setSelectedId(null)}
        onDecided={(msg) => {
          setNotice(msg);
          void load();
        }}
        onApprovedAndNext={(msg, nextId) => {
          const approvedId = selectedId;
          if (approvedId) {
            setItems((prev) => prev.filter((item) => item.reportId !== approvedId));
          }
          setNotice(msg);
          setSelectedId(nextId);
          void load();
        }}
      />
    </div>
  );
}
