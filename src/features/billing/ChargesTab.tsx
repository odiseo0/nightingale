import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle,
  CircleNotch,
  Eye,
  Money,
  PencilSimple,
  Plus,
  Receipt,
  Trash,
  Warning,
  WarningCircle,
} from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import { normalizeSearchText } from "../../components/primitives/picker-utils";
import { useKeyboardShortcuts } from "../../shared/ui/useKeyboardShortcuts";
import {
  discardLocalDraft,
  getRemoteCharge,
  listLocalCharges,
  listLocalDrafts,
  listRemoteCharges,
  syncAndIssueBillingCharge,
  type BillingAccessView,
  type BillingCurrency,
  type ChargeStatus,
  type ChargeView,
  type LocalChargeDraftView,
} from "../../shared/api/billing";
import { getPatient, listPatients, visibleOf } from "../../shared/api/patients";
import {
  ATTENTION_STATUS_LABELS,
  BALANCE_STATE_LABELS,
  billingErrorMessage,
  CHARGE_STATUS_LABELS,
  formatIsoDate,
  formatMoney,
  generateUuidV7,
  isOfflineConnectivityError,
} from "./presentation";
import ChargeFormModal from "./ChargeFormModal";
import ChargeDetailDrawer from "./ChargeDetailDrawer";
import DirectPaymentModal from "./DirectPaymentModal";
import ReceiptPreviewModal from "./ReceiptPreviewModal";

const PAGE_SIZE = 50;

interface Props {
  access: BillingAccessView;
  patientId?: string | null;
  headingLevel?: "h2" | "h3";
}

export default function ChargesTab({ access, patientId = null, headingLevel = "h3" }: Props) {
  const [charges, setCharges] = useState<ChargeView[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [drafts, setDrafts] = useState<LocalChargeDraftView[]>([]);
  const [patientNames, setPatientNames] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<"" | ChargeStatus>("");
  const [currencyFilter, setCurrencyFilter] = useState<"" | BillingCurrency>("");
  const [onlyWithBalance, setOnlyWithBalance] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<LocalChargeDraftView | null>(null);
  const [editingCharge, setEditingCharge] = useState<ChargeView | null>(null);
  const [selectedCharge, setSelectedCharge] = useState<ChargeView | null>(null);
  const [directPaymentTarget, setDirectPaymentTarget] = useState<ChargeView | null>(null);
  const [receiptPaymentId, setReceiptPaymentId] = useState<string | null>(null);
  const [loadingReceiptId, setLoadingReceiptId] = useState<string | null>(null);
  const [busyDraftId, setBusyDraftId] = useState<string | null>(null);
  const reqRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const namesCacheRef = useRef<Record<string, string>>({});
  const issueDraftOpRef = useRef<Record<string, { key: string; id: string }>>({});
  const Heading = headingLevel;

  useKeyboardShortcuts(
    [
      {
        key: "/",
        handler: () => searchInputRef.current?.focus(),
      },
    ],
    !patientId,
  );

  useEffect(() => {
    setPage(1);
    setStatusFilter("");
    setCurrencyFilter("");
    setOnlyWithBalance(false);
    setSearchQuery("");
    setNotice(null);
    setError(null);
    setSelectedCharge(null);
    setDirectPaymentTarget(null);
    setReceiptPaymentId(null);
  }, [patientId]);

  const load = useCallback(async () => {
    const reqId = ++reqRef.current;
    setLoading(true);
    setError(null);
    try {
      const [localDrafts, patientsPage] = await Promise.all([
        listLocalDrafts(patientId ?? undefined).catch(() => []),
        patientId
          ? Promise.resolve({ items: [], total: 0 })
          : listPatients({ page: 1, shows: 100 }).catch(() => ({ items: [], total: 0 })),
      ]);
      if (reqRef.current !== reqId) return;

      if (!patientId) {
        for (const row of patientsPage.items) {
          const p = visibleOf(row);
          if (p?.fullName) namesCacheRef.current[p.patientId] = p.fullName;
        }
        setPatientNames({ ...namesCacheRef.current });
      }
      setDrafts(localDrafts);

      let loadedCharges: ChargeView[] = [];
      let loadedTotal = 0;
      let usedOffline = false;
      if (access.billingRead) {
        try {
          const remote = await listRemoteCharges({
            page,
            shows: PAGE_SIZE,
            patientId: patientId ?? null,
            status: statusFilter || null,
            currency: currencyFilter || null,
          });
          if (reqRef.current !== reqId) return;
          loadedCharges = remote.items;
          loadedTotal = remote.total;
        } catch (remoteErr: unknown) {
          if (reqRef.current !== reqId) return;
          if (!isOfflineConnectivityError(remoteErr)) {
            setCharges([]);
            setTotal(0);
            setOfflineFallback(false);
            setError(billingErrorMessage(remoteErr));
            return;
          }
          const local = await listLocalCharges(patientId ?? undefined);
          if (reqRef.current !== reqId) return;
          const filtered = local.filter(
            (c) =>
              (!statusFilter || c.status === statusFilter) &&
              (!currencyFilter || c.currency === currencyFilter),
          );
          loadedCharges = filtered;
          loadedTotal = filtered.length;
          usedOffline = true;
        }

        if (!usedOffline && loadedCharges.length === 0 && page > 1 && loadedTotal > 0) {
          setPage(Math.max(1, Math.ceil(loadedTotal / PAGE_SIZE)));
          return;
        }
      }

      setCharges(loadedCharges);
      setTotal(loadedTotal);
      setOfflineFallback(usedOffline);
      setSelectedCharge((prev) =>
        prev ? loadedCharges.find((c) => c.chargeId === prev.chargeId) ?? prev : null,
      );

      if (!patientId) {
        const missingIds = Array.from(
          new Set(
            [...localDrafts.map((d) => d.patientId), ...loadedCharges.map((c) => c.patientId)].filter(
              (id) => !namesCacheRef.current[id],
            ),
          ),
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
      }
    } catch (err: unknown) {
      if (reqRef.current === reqId) setError(billingErrorMessage(err));
    } finally {
      if (reqRef.current === reqId) setLoading(false);
    }
  }, [access.billingRead, page, patientId, statusFilter, currencyFilter]);

  useEffect(() => {
    void load();
    return () => {
      reqRef.current += 1;
    };
  }, [load]);

  async function handleIssueDraft(draft: LocalChargeDraftView) {
    if (busyDraftId) return;
    const payloadKey = `${draft.chargeId}:${draft.operationId}`;
    const existingOp = issueDraftOpRef.current[draft.chargeId];
    const opId = existingOp && existingOp.key === payloadKey ? existingOp.id : generateUuidV7();
    issueDraftOpRef.current[draft.chargeId] = { key: payloadKey, id: opId };
    setBusyDraftId(draft.chargeId);
    setError(null);
    setNotice(null);
    try {
      const result = await syncAndIssueBillingCharge(
        draft.chargeId,
        draft.acceptedVersion !== null && draft.acceptedVersion >= 1 ? draft.acceptedVersion : null,
        opId,
      );
      if (result.status === "accepted") {
        delete issueDraftOpRef.current[draft.chargeId];
        setNotice("Cargo emitido correctamente.");
        await load();
      } else {
        if (result.status !== "retryable_failure") {
          delete issueDraftOpRef.current[draft.chargeId];
        }
        setError(
          result.status === "retryable_failure"
            ? "No se pudo confirmar la emisión temporalmente. Puedes reintentar con seguridad."
            : result.code === "SUBSCRIPTION_SUSPENDED"
              ? "La cuenta se encuentra suspendida comercialmente. Regulariza la suscripción para continuar."
              : result.code === "CHARGE_NOT_DRAFT"
                ? "El cargo ya fue emitido o cancelado."
                : result.code === "VERSION_CONFLICT"
                  ? "El cargo cambió en el servidor. Actualiza la vista e inténtalo de nuevo."
                  : "No se pudo emitir el cargo. Verifica el estado e inténtalo nuevamente.",
        );
      }
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setBusyDraftId(null);
    }
  }

  async function handleOpenReceipt(charge: ChargeView) {
    if (loadingReceiptId) return;
    setLoadingReceiptId(charge.chargeId);
    setError(null);
    try {
      const detail = await getRemoteCharge(charge.chargeId);
      const sorted = [...detail.payments].sort((a, b) => {
        if (a.paidOn !== b.paidOn) return b.paidOn.localeCompare(a.paidOn);
        const aTime = a.createdAt ?? "";
        const bTime = b.createdAt ?? "";
        if (aTime !== bTime) return bTime.localeCompare(aTime);
        return b.paymentId.localeCompare(a.paymentId);
      });
      const latestActive = sorted.find((p) => p.status === "active");
      if (!latestActive) {
        setError("Este cargo no tiene pagos activos con recibo disponible.");
        return;
      }
      setReceiptPaymentId(latestActive.paymentId);
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setLoadingReceiptId(null);
    }
  }

  async function handleDiscardDraft(draft: LocalChargeDraftView) {
    if (busyDraftId) return;
    setBusyDraftId(draft.chargeId);
    setError(null);
    setNotice(null);
    try {
      const removed = await discardLocalDraft(draft.chargeId);
      if (removed) {
        delete issueDraftOpRef.current[draft.chargeId];
        setNotice("Borrador local descartado.");
        await load();
      } else {
        setError("El borrador ya no existe localmente.");
        await load();
      }
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setBusyDraftId(null);
    }
  }

  const acceptedIds = new Set(charges.map((c) => c.chargeId));
  const needle = normalizeSearchText(searchQuery);
  const visibleDrafts = drafts.filter((d) => {
    const isAttention = Boolean(ATTENTION_STATUS_LABELS[d.syncStatus]);
    if (d.syncStatus === "accepted" && access.billingRead && !offlineFallback) return false;
    if (
      acceptedIds.has(d.chargeId) &&
      !isAttention &&
      !(d.action === "UpdatePatientCharge" && d.syncStatus !== "accepted")
    ) {
      return false;
    }
    if ((statusFilter === "issued" || statusFilter === "cancelled" || onlyWithBalance) && !isAttention) {
      return false;
    }
    if (currencyFilter && d.currency && d.currency !== currencyFilter) {
      return false;
    }
    if (needle) {
      const hay = normalizeSearchText(
        [
          patientNames[d.patientId] ?? "",
          d.description ?? "",
          d.amount ?? "",
          d.currency ?? "",
          ATTENTION_STATUS_LABELS[d.syncStatus] ?? "",
        ].join(" "),
      );
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  const filteredCharges = charges.filter((c) => {
    if (onlyWithBalance && (c.status !== "issued" || c.balance.state === "paid")) {
      return false;
    }
    if (needle) {
      const hay = normalizeSearchText(
        [
          patientNames[c.patientId] ?? "",
          c.description,
          c.amount,
          c.currency,
          CHARGE_STATUS_LABELS[c.status],
          BALANCE_STATE_LABELS[c.balance.state],
        ].join(" "),
      );
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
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
      {!access.billingRead && (
        <div className="billing-notice">
          <Warning size={18} aria-hidden="true" />
          <span>
            Tu permiso permite crear y editar borradores; para consultar cargos remotos solicita
            lectura de facturación.
          </span>
        </div>
      )}
      {offlineFallback && (
        <div className="billing-notice billing-notice--warn">
          <Warning size={18} aria-hidden="true" />
          <span>
            Mostrando la copia local sincronizada. Puedes crear o editar borradores de cargos; para
            emitir, cancelar o registrar pagos necesitas conexión.
          </span>
        </div>
      )}

      <div className="billing-filters">
        <div className="field">
          <label htmlFor="billing-filter-search">Filtrar página actual</label>
          <input
            ref={searchInputRef}
            id="billing-filter-search"
            type="search"
            className="input-text"
            placeholder={
              patientId
                ? "Concepto o monto en esta página"
                : "Paciente, concepto o monto en esta página"
            }
            autoComplete="off"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="billing-filter-status">Estado</label>
          <Select
            id="billing-filter-status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "" | ChargeStatus);
              setPage(1);
            }}
          >
            <option value="">Todos</option>
            <option value="draft">Borrador</option>
            {access.billingRead && (
              <>
                <option value="issued">Emitido</option>
                <option value="cancelled">Cancelado</option>
              </>
            )}
          </Select>
        </div>
        <div className="field">
          <label htmlFor="billing-filter-currency">Moneda</label>
          <Select
            id="billing-filter-currency"
            value={currencyFilter}
            onChange={(e) => {
              setCurrencyFilter(e.target.value as "" | BillingCurrency);
              setPage(1);
            }}
          >
            <option value="">Todas</option>
            <option value="USD">USD</option>
            <option value="VES">VES</option>
          </Select>
        </div>
        {access.billingRead && (
          <label className="billing-filter-check">
            <input
              type="checkbox"
              checked={onlyWithBalance}
              onChange={(e) => setOnlyWithBalance(e.target.checked)}
            />
            <span>Con saldo pendiente</span>
          </label>
        )}
        {access.billingCharges && (
          <div className="billing-actions-row">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setEditingDraft(null);
                setEditingCharge(null);
                setFormOpen(true);
              }}
            >
              <Plus size={16} aria-hidden="true" /> Nuevo cargo
            </button>
          </div>
        )}
      </div>

      {visibleDrafts.length > 0 && (
        <div className="billing-stack">
          <Heading className="billing-section-title">Borradores locales</Heading>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Borradores locales">
            <table className="data-table data-table--cards">
              <thead>
                <tr>
                  <th scope="col">{patientId ? "Descripción" : "Paciente"}</th>
                  {!patientId && <th scope="col">Descripción</th>}
                  <th scope="col">Monto</th>
                  {access.billingCharges && <th scope="col">Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {visibleDrafts.map((draft) => {
                  const attentionLabel = ATTENTION_STATUS_LABELS[draft.syncStatus];
                  const pendingUpdate =
                    draft.action === "UpdatePatientCharge" &&
                    acceptedIds.has(draft.chargeId) &&
                    !attentionLabel;
                  return (
                    <tr key={draft.operationId}>
                      <th scope="row" data-label={patientId ? "Descripción" : "Paciente"}>
                        {patientId
                          ? draft.description ?? "Desde catálogo"
                          : patientNames[draft.patientId] ?? draft.patientId}
                      </th>
                      {!patientId && (
                        <td data-label="Descripción">
                          {draft.description ?? "Desde catálogo"}
                        </td>
                      )}
                      <td data-label="Monto" className="tabular-nums">
                        {draft.amount && draft.currency
                          ? formatMoney(draft.amount, draft.currency)
                          : "Según catálogo"}
                        {attentionLabel ? ` · ${attentionLabel}` : ""}
                        {pendingUpdate ? " · Edición pendiente" : ""}
                      </td>
                      {access.billingCharges && (
                        <td data-label="Acciones">
                          <div className="billing-actions-row">
                            {!attentionLabel && (
                              <button
                                type="button"
                                className="btn btn--subtle"
                                disabled={busyDraftId !== null || loadingReceiptId !== null}
                                onClick={() => {
                                  setEditingCharge(null);
                                  setEditingDraft(draft);
                                  setFormOpen(true);
                                }}
                              >
                                <PencilSimple size={14} aria-hidden="true" /> Editar
                              </button>
                            )}
                            {!attentionLabel && (
                              <button
                                type="button"
                                className="btn btn--subtle"
                                disabled={busyDraftId !== null || loadingReceiptId !== null}
                                onClick={() => void handleIssueDraft(draft)}
                              >
                                {busyDraftId === draft.chargeId ? (
                                  <CircleNotch size={14} className="spin" aria-hidden="true" />
                                ) : (
                                  <CheckCircle size={14} aria-hidden="true" />
                                )}{" "}
                                Emitir
                              </button>
                            )}
                            {attentionLabel && draft.syncStatus !== "pending" && (
                              <button
                                type="button"
                                className="btn btn--subtle"
                                disabled={busyDraftId !== null || loadingReceiptId !== null}
                                onClick={() => void handleDiscardDraft(draft)}
                              >
                                <Trash size={14} aria-hidden="true" /> Descartar
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {loading ? (
        <p className="muted" role="status">
          <CircleNotch size={16} className="spin" aria-hidden="true" /> Cargando cargos…
        </p>
      ) : !access.billingRead ? (
        visibleDrafts.length === 0 ? (
          <p className="muted">No hay borradores locales de cargos para mostrar.</p>
        ) : null
      ) : filteredCharges.length === 0 ? (
        <p className="muted">
          {needle || onlyWithBalance
            ? "No hay coincidencias en esta página. Prueba otro filtro o cambia de página."
            : "No hay cargos para mostrar con los filtros seleccionados."}
        </p>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Cargos de pacientes">
          <table className="data-table data-table--cards">
            <thead>
              <tr>
                <th scope="col">{patientId ? "Descripción" : "Paciente"}</th>
                {!patientId && <th scope="col">Descripción</th>}
                <th scope="col">Fecha</th>
                <th scope="col">Total</th>
                <th scope="col">Pendiente</th>
                <th scope="col">Estado</th>
                <th scope="col">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filteredCharges.map((charge) => (
                <tr key={charge.chargeId}>
                  <th scope="row" data-label={patientId ? "Descripción" : "Paciente"}>
                    {patientId
                      ? charge.description
                      : patientNames[charge.patientId] ?? charge.patientId}
                  </th>
                  {!patientId && <td data-label="Descripción">{charge.description}</td>}
                  <td data-label="Fecha" className="tabular-nums">
                    {formatIsoDate(charge.issuedAt ?? charge.createdAt)}
                  </td>
                  <td data-label="Total" className="tabular-nums">
                    {formatMoney(charge.amount, charge.currency)}
                  </td>
                  <td data-label="Pendiente" className="tabular-nums">
                    {formatMoney(charge.balance.outstanding, charge.currency)}
                  </td>
                  <td data-label="Estado">
                    {CHARGE_STATUS_LABELS[charge.status]} ·{" "}
                    {BALANCE_STATE_LABELS[charge.balance.state]}
                  </td>
                  <td data-label="Acciones">
                    <div className="billing-actions-row">
                      {access.billingCharges && charge.status === "draft" && (
                        <button
                          type="button"
                          className="btn btn--subtle"
                          onClick={() => {
                            setEditingDraft(null);
                            setEditingCharge(charge);
                            setFormOpen(true);
                          }}
                        >
                          <PencilSimple size={14} aria-hidden="true" /> Editar
                        </button>
                      )}
                      {access.billingReview &&
                        !offlineFallback &&
                        charge.status === "issued" &&
                        charge.balance.state !== "paid" && (
                          <button
                            type="button"
                            className="btn btn--subtle"
                            onClick={() => setDirectPaymentTarget(charge)}
                          >
                            <Money size={14} aria-hidden="true" /> Cobrar
                          </button>
                        )}
                      {!offlineFallback &&
                        charge.status === "issued" &&
                        charge.balance.state !== "unpaid" && (
                          <button
                            type="button"
                            className="btn btn--subtle"
                            disabled={loadingReceiptId !== null || busyDraftId !== null}
                            onClick={() => void handleOpenReceipt(charge)}
                          >
                            {loadingReceiptId === charge.chargeId ? (
                              <CircleNotch size={14} className="spin" aria-hidden="true" />
                            ) : (
                              <Receipt size={14} aria-hidden="true" />
                            )}{" "}
                            Recibo
                          </button>
                        )}
                      <button
                        type="button"
                        className="btn btn--subtle"
                        onClick={() => setSelectedCharge(charge)}
                      >
                        <Eye size={14} aria-hidden="true" /> Ver
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && access.billingRead && !offlineFallback && totalPages > 1 && (
        <div className="billing-pagination">
          <span className="small muted tabular-nums">
            Página {page} de {totalPages} ({total} cargos)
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

      <ChargeFormModal
        open={formOpen}
        initialPatientId={patientId}
        editingDraft={editingDraft}
        editingCharge={editingCharge}
        onClose={() => {
          setFormOpen(false);
          setEditingDraft(null);
          setEditingCharge(null);
        }}
        onSaved={(msg) => {
          setNotice(msg);
          void load();
        }}
      />

      <ChargeDetailDrawer
        open={selectedCharge !== null}
        charge={selectedCharge}
        access={access}
        onClose={() => setSelectedCharge(null)}
        onChanged={(msg) => {
          setNotice(msg);
          void load();
        }}
      />

      <DirectPaymentModal
        open={directPaymentTarget !== null}
        charge={directPaymentTarget}
        onClose={() => setDirectPaymentTarget(null)}
        onSaved={(msg) => {
          setNotice(msg);
          void load();
        }}
      />

      <ReceiptPreviewModal
        open={receiptPaymentId !== null}
        paymentId={receiptPaymentId}
        onClose={() => setReceiptPaymentId(null)}
      />
    </div>
  );
}
