import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  CircleNotch,
  Copy,
  Lock,
  Package,
  PaperPlaneTilt,
  Plus,
  Printer,
  Truck,
  XCircle,
} from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import { getAccountView } from "../../shared/api/account";
import {
  cancelInventoryRestockOrder,
  createInventoryRestockOrder,
  getInventoryAccess,
  getRestockOrder,
  listInventoryItems,
  listInventorySuppliers,
  listRestockOrders,
  listRestockSuggestions,
  markInventoryRestockOrderSent,
  type InventoryAccessView,
  type InventoryItemView,
  type InventorySupplierView,
  type RestockOrderView,
  type RestockSuggestionView,
} from "../../shared/api/inventory";
import { formatDisplayDate, safeFormatDateTime } from "../../shared/ui/format";
import InventoryReceiveOrderModal from "./InventoryReceiveOrderModal";
import { RestockOrderStatusBadge } from "./InventoryStatusBadge";
import { COUNTING_UNIT_LABELS, formatCost, inventoryErrorMessage } from "./presentation";
import {
  formatAccountLocalIsoDate,
  formatWhatsAppRestockMessage,
  groupSuggestionsBySupplier,
  type SupplierRestockGroup,
} from "./restock-helpers";

export default function InventoryRestockPage() {
  const [access, setAccess] = useState<InventoryAccessView | null>(null);
  const [practiceName, setPracticeName] = useState("Consultorio");
  const [timeZone, setTimeZone] = useState<string | undefined>(undefined);
  const [suggestions, setSuggestions] = useState<RestockSuggestionView[]>([]);
  const [suppliers, setSuppliers] = useState<InventorySupplierView[]>([]);
  const [orders, setOrders] = useState<RestockOrderView[]>([]);
  const [items, setItems] = useState<InventoryItemView[]>([]);
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState<"loading" | "ready" | "denied" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [receiveTarget, setReceiveTarget] = useState<RestockOrderView | null>(null);
  const [cancelTarget, setCancelTarget] = useState<RestockOrderView | null>(null);
  const [copyFallbackText, setCopyFallbackText] = useState<string | null>(null);

  const generation = useRef(0);
  const cancelOrderSafeRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    const req = ++generation.current;
    try {
      const acc = await getInventoryAccess();
      if (req !== generation.current) return;
      setAccess(acc);
      if (!acc.canRead) {
        setPhase("denied");
        return;
      }
      const [accountScreen, sug, sups, ord, allItems] = await Promise.all([
        getAccountView().catch(() => null),
        listRestockSuggestions(),
        listInventorySuppliers(),
        listRestockOrders(),
        listInventoryItems(),
      ]);
      if (req !== generation.current) return;
      if (accountScreen?.account?.displayName) {
        setPracticeName(accountScreen.account.displayName);
      }
      if (accountScreen?.account?.timeZone) {
        setTimeZone(accountScreen.account.timeZone);
      }
      setSuggestions(sug);
      setSuppliers(sups);
      setOrders(ord);
      setItems(allItems);
      setPhase("ready");
    } catch {
      if (req === generation.current) setPhase("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(
    () => groupSuggestionsBySupplier(suggestions, suppliers),
    [suggestions, suppliers],
  );

  const supplierMap = useMemo(
    () => new Map(suppliers.map((s) => [s.id, s.name])),
    [suppliers],
  );

  function effectiveQty(item: RestockSuggestionView): number {
    const raw = qtyOverrides[item.itemId];
    if (raw === undefined) return item.suggestedQty;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : item.suggestedQty;
  }

  async function handleCopyWhatsApp(group: SupplierRestockGroup) {
    const todayIso = formatAccountLocalIsoDate(timeZone);
    const lines = group.items
      .map((item) => ({
        name: item.name,
        qty: effectiveQty(item),
        countingUnit: item.countingUnit,
        packSizeNote: item.packSizeNote,
      }))
      .filter((l) => l.qty > 0);
    if (lines.length === 0) {
      setError("No hay cantidades mayores a 0 para copiar en este grupo.");
      return;
    }
    const text = formatWhatsAppRestockMessage({
      practiceName,
      supplierName: group.supplierName,
      dateLabel: formatDisplayDate(todayIso) || todayIso,
      lines,
    });
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setError("");
        setNotice(`Pedido para ${group.supplierName} copiado al portapapeles.`);
        return;
      }
    } catch {
      /* Respaldo manual debajo si el entorno restringe portapapeles */
    }
    setCopyFallbackText(text);
  }

  async function handleCreateOrder(group: SupplierRestockGroup) {
    if (busy) return;
    const lines = group.items
      .map((item) => ({ itemId: item.itemId, requestedQty: effectiveQty(item) }))
      .filter((l) => l.requestedQty >= 1);
    if (lines.length === 0) {
      setError("Indica al menos 1 unidad para crear la orden.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await createInventoryRestockOrder({
        supplierId: group.supplierId,
        lines,
      });
      setNotice(`Orden creada para ${group.supplierName}.`);
      await load();
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAndSendWhatsApp(group: SupplierRestockGroup) {
    if (busy) return;
    const lines = group.items
      .map((item) => ({
        itemId: item.itemId,
        name: item.name,
        qty: effectiveQty(item),
        countingUnit: item.countingUnit,
        packSizeNote: item.packSizeNote,
      }))
      .filter((l) => l.qty >= 1);
    if (lines.length === 0) {
      setError("Indica al menos 1 unidad para crear y enviar la orden.");
      return;
    }
    const todayIso = formatAccountLocalIsoDate(timeZone);
    const text = formatWhatsAppRestockMessage({
      practiceName,
      supplierName: group.supplierName,
      dateLabel: formatDisplayDate(todayIso) || todayIso,
      lines,
    });
    setBusy(true);
    setError("");
    let createdOrderId: string | null = null;
    let markedSent = false;
    try {
      const created = await createInventoryRestockOrder({
        supplierId: group.supplierId,
        lines: lines.map((l) => ({ itemId: l.itemId, requestedQty: l.qty })),
      });
      createdOrderId = created.entityKey;
      const order = await getRestockOrder(created.entityKey);
      await markInventoryRestockOrderSent({
        orderId: order.id,
        expectedVersion: order.version,
      });
      markedSent = true;
      const digits = (group.phoneDisplay ?? "").replace(/\D/g, "");
      if (digits.length >= 7) {
        const waUrl = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
        // Per WHATWG HTML spec, noopener always returns null even when WhatsApp opens.
        window.open(waUrl, "_blank", "noopener,noreferrer");
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
          }
        } catch {
          // Silent best-effort copy fallback; WhatsApp tab was already opened.
        }
        setNotice(`Orden creada, marcada como enviada y abierta en WhatsApp para ${group.supplierName}.`);
      } else {
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            setNotice(
              `Orden creada y marcada como enviada. Pedido para ${group.supplierName} copiado para WhatsApp.`,
            );
          } else {
            setCopyFallbackText(text);
            setNotice(`Orden creada y marcada como enviada para ${group.supplierName}.`);
          }
        } catch {
          setCopyFallbackText(text);
          setNotice(`Orden creada y marcada como enviada para ${group.supplierName}.`);
        }
      }
      await load();
    } catch (err: unknown) {
      if (markedSent) {
        setError(
          `La orden se creó y se marcó como enviada, pero ocurrió un error al abrir WhatsApp: ${inventoryErrorMessage(err)}.`,
        );
        await load();
      } else if (createdOrderId) {
        setError(
          `La orden se creó en borrador, pero no se pudo marcar como enviada: ${inventoryErrorMessage(err)}. Úsala desde la tabla de órdenes abajo para evitar duplicados.`,
        );
        await load();
      } else {
        setError(inventoryErrorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkSent(order: RestockOrderView) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await markInventoryRestockOrderSent({ orderId: order.id, expectedVersion: order.version });
      setNotice("Orden marcada como enviada.");
      await load();
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmCancel() {
    if (!cancelTarget || busy) return;
    setBusy(true);
    setError("");
    try {
      await cancelInventoryRestockOrder({
        orderId: cancelTarget.id,
        expectedVersion: cancelTarget.version,
      });
      setCancelTarget(null);
      setNotice("Orden cancelada.");
      await load();
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (phase === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando lista de reposición...</p>
      </div>
    );
  }

  if (phase === "denied") {
    return (
      <div className="state-block" role="alert">
        <Lock size={24} aria-hidden="true" />
        <p>Tu cuenta no tiene permiso para consultar la lista de reposición.</p>
      </div>
    );
  }

  if (phase === "error" || !access) {
    return (
      <div className="state-block" role="alert">
        <p>No se pudo cargar la reposición.</p>
        <button type="button" className="btn" onClick={() => void load()}>
          Reintentar
        </button>
      </div>
    );
  }

  return (
    <div className="od-stack">
      <header className="page-header no-print">
        <div>
          <h1 className="page-heading">Lista de reposición y pedidos</h1>
          <p className="muted">
            Artículos en o por debajo de su mínimo agrupados por proveedor habitual.
          </p>
        </div>
        <div className="group">
          <button type="button" className="btn" onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" />
            <span>Imprimir lista</span>
          </button>
          <Link className="btn profile-back-desktop" to="/inventario">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Volver al tablero</span>
          </Link>
        </div>
      </header>

      <div className="inv-print-header">
        <h1>Lista de reposición · {practiceName}</h1>
        <p className="num">Emitido: {formatDisplayDate(formatAccountLocalIsoDate(timeZone))}</p>
      </div>

      {notice && (
        <p className="notice no-print" role="status" aria-live="polite">
          {notice}
        </p>
      )}
      {error && (
        <p className="notice no-print" role="alert">
          {error}
        </p>
      )}

      {groups.length === 0 ? (
        <div className="state-block">
          <Package size={24} aria-hidden="true" />
          <p>Todo el inventario está por encima de su stock mínimo.</p>
        </div>
      ) : (
        <section className="fields" aria-label="Sugeridos agrupados por proveedor">
          {groups.map((group) => (
            <article key={group.supplierId ?? "unassigned"} className="detail-panel">
              <div className="page-header">
                <div>
                  <h2 className="group">
                    <Truck size={18} aria-hidden="true" />
                    <span>{group.supplierName}</span>
                  </h2>
                  {group.phoneDisplay && (
                    <p className="small muted num">WhatsApp: {group.phoneDisplay}</p>
                  )}
                </div>

                <div className="group no-print">
                  <button
                    type="button"
                    className="btn small-button"
                    onClick={() => void handleCopyWhatsApp(group)}
                  >
                    <Copy size={14} aria-hidden="true" />
                    <span>Copiar para WhatsApp</span>
                  </button>
                  {access.canManage && (
                    <>
                      <button
                        type="button"
                        className="btn small-button"
                        disabled={busy}
                        onClick={() => void handleCreateOrder(group)}
                      >
                        <Plus size={14} aria-hidden="true" />
                        <span>Crear orden</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn--primary small-button"
                        disabled={busy}
                        onClick={() => void handleCreateAndSendWhatsApp(group)}
                      >
                        <PaperPlaneTilt size={14} aria-hidden="true" />
                        <span>Crear orden y enviar por WhatsApp</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="table-scroll" tabIndex={0} role="region" aria-label={`Reposición ${group.supplierName}`}>
                <table className="data-table data-table--cards">
                  <thead>
                    <tr>
                      <th scope="col">Artículo</th>
                      <th scope="col">Actual / Mín. / Ideal</th>
                      <th scope="col">Unidad</th>
                      <th scope="col">Cantidad a pedir</th>
                      <th scope="col" className="no-print">Último costo ref.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.items.map((item) => (
                      <tr key={item.itemId}>
                        <th scope="row">
                          <div>{item.name}</div>
                          {item.packSizeNote && (
                            <div className="small muted">{item.packSizeNote}</div>
                          )}
                        </th>
                        <td className="num" data-label="Actual / Mín. / Ideal">
                          {item.currentQty} / {item.minStock} / {item.parLevel}
                        </td>
                        <td data-label="Unidad">{COUNTING_UNIT_LABELS[item.countingUnit].plural}</td>
                        <td className="num" data-label="Cantidad a pedir">
                          <input
                            type="number"
                            min={0}
                            step={1}
                            className="input-text inv-cycle-input num no-print"
                            aria-label={`Cantidad a pedir de ${item.name}`}
                            value={qtyOverrides[item.itemId] ?? String(item.suggestedQty)}
                            onChange={(e) =>
                              setQtyOverrides((prev) => ({
                                ...prev,
                                [item.itemId]: e.target.value,
                              }))
                            }
                          />
                          <span className="inv-print-only num">{effectiveQty(item)}</span>
                        </td>
                        <td className="num no-print" data-label="Último costo ref.">
                          {formatCost(item.lastUnitCost, item.costCurrency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          ))}
        </section>
      )}

      <section className="detail-panel no-print" aria-labelledby="inv-orders-title">
        <div>
          <h2 id="inv-orders-title">Órdenes de reposición</h2>
          <p className="small muted">
            Envía pedidos al proveedor y registra la recepción en un paso para actualizar stock y lotes.
          </p>
        </div>

        <div className="table-scroll" tabIndex={0} role="region" aria-label="Órdenes registradas">
          <table className="data-table data-table--cards">
            <thead>
              <tr>
                <th scope="col">Proveedor</th>
                <th scope="col">Estado</th>
                <th scope="col">Renglones</th>
                <th scope="col">Fecha</th>
                <th scope="col">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted">
                    No hay órdenes registradas todavía.
                  </td>
                </tr>
              ) : (
                orders.map((order) => {
                  const supName = order.supplierId
                    ? (supplierMap.get(order.supplierId) ?? "Proveedor")
                    : "Sin proveedor asignado";
                  const canEditOrder =
                    access.canManage &&
                    (order.status === "draft" || order.status === "sent");
                  return (
                    <tr key={order.id}>
                      <th scope="row">{supName}</th>
                      <td data-label="Estado">
                        <RestockOrderStatusBadge status={order.status} />
                      </td>
                      <td className="num" data-label="Renglones">{order.lines.length}</td>
                      <td className="num" data-label="Fecha">
                        {safeFormatDateTime(order.receivedAt ?? order.orderedAt ?? order.createdAt, "es", {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </td>
                      <td data-label="Acciones">
                        {canEditOrder ? (
                          <div className="group">
                            {order.status === "draft" && (
                              <button
                                type="button"
                                className="btn small-button"
                                disabled={busy}
                                onClick={() => void handleMarkSent(order)}
                              >
                                <PaperPlaneTilt size={14} aria-hidden="true" />
                                <span>Marcar enviada</span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn--primary small-button"
                              disabled={busy}
                              onClick={() => setReceiveTarget(order)}
                            >
                              <Package size={14} aria-hidden="true" />
                              <span>Recibir pedido</span>
                            </button>
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={busy}
                              onClick={() => setCancelTarget(order)}
                            >
                              <XCircle size={14} aria-hidden="true" />
                              <span>Cancelar</span>
                            </button>
                          </div>
                        ) : (
                          <span className="small muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <InventoryReceiveOrderModal
        open={receiveTarget !== null}
        order={receiveTarget}
        items={items}
        timeZone={timeZone}
        onClose={() => setReceiveTarget(null)}
        onReceived={(msg) => {
          setNotice(msg);
          void load();
        }}
      />

      <Modal
        open={cancelTarget !== null}
        title="Cancelar orden de reposición"
        alert
        initialFocusRef={cancelOrderSafeRef}
        maxWidth={440}
        onClose={() => { if (!busy) setCancelTarget(null); }}
      >
        <p className="muted">
          Esta orden pasará a estado cancelado y no sumará existencias al inventario.
        </p>
        <div className="dialog-actions">
          <button ref={cancelOrderSafeRef} type="button" className="btn" disabled={busy} onClick={() => setCancelTarget(null)}>
            Mantener orden
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy}
            onClick={() => void handleConfirmCancel()}
          >
            {busy ? "Cancelando..." : "Confirmar cancelación"}
          </button>
        </div>
      </Modal>

      <Modal
        open={copyFallbackText !== null}
        title="Mensaje listo para WhatsApp"
        maxWidth={520}
        onClose={() => setCopyFallbackText(null)}
      >
        <div className="fields">
          <p className="small muted">
            Copia este mensaje y pégalo en el chat del proveedor:
          </p>
          <textarea rows={6} readOnly value={copyFallbackText ?? ""} />
          <div className="dialog-actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setCopyFallbackText(null)}
            >
              Cerrar
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
