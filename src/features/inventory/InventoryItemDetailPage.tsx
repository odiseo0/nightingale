import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Archive,
  ArrowCounterClockwise,
  ArrowLeft,
  CircleNotch,
  Minus,
  PencilSimple,
  Plus,
  ShieldSlash,
  ShieldWarning,
  Trash,
  Wrench,
} from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import { getAccountView } from "../../shared/api/account";
import { syncNow } from "../../shared/api/identity";
import {
  getInventoryAccess,
  getInventoryItem,
  listInventoryItems,
  listInventoryItemMovements,
  listInventoryLocations,
  listInventorySuppliers,
  recordInventoryUsage,
  setInventoryBatchQuarantine,
  setInventoryItemStatus,
  updateInventoryInstrumentStatus,
  type InstrumentStatus,
  type InventoryAccessView,
  type InventoryBatchView,
  type InventoryItemView,
  type InventoryLocationView,
  type InventoryMovementView,
  type InventorySupplierView,
} from "../../shared/api/inventory";
import { formatDisplayDate, safeFormatDateTime } from "../../shared/ui/format";
import InventoryItemModal from "./InventoryItemModal";
import InventoryQuickRestockModal from "./InventoryQuickRestockModal";
import {
  BatchStatusBadge,
  CatalogStatusBadge,
  ExpiryBandBadge,
  InstrumentStatusBadge,
  StockStatusBadge,
} from "./InventoryStatusBadge";
import InventoryWasteModal from "./InventoryWasteModal";
import { isCanonicalUuidV7, sortBatchesFefo, statusNextCatalogAction } from "./inventory-helpers";
import {
  INSTRUMENT_STATUS_OPTIONS,
  ITEM_CATEGORY_LABELS,
  ITEM_KIND_LABELS,
  MOVEMENT_KIND_LABELS,
  formatCost,
  formatQtyWithUnit,
  inventoryErrorMessage,
} from "./presentation";
import Select from "../../components/primitives/Select";

export default function InventoryItemDetailPage() {
  const { itemId = "" } = useParams();
  const navigate = useNavigate();
  const [access, setAccess] = useState<InventoryAccessView | null>(null);
  const [item, setItem] = useState<InventoryItemView | null>(null);
  const [movements, setMovements] = useState<InventoryMovementView[]>([]);
  const [locations, setLocations] = useState<InventoryLocationView[]>([]);
  const [suppliers, setSuppliers] = useState<InventorySupplierView[]>([]);
  const [timeZone, setTimeZone] = useState<string | undefined>(undefined);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [editOpen, setEditOpen] = useState(false);
  const [restockOpen, setRestockOpen] = useState(false);
  const [wasteOpen, setWasteOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  const [instStatus, setInstStatus] = useState<InstrumentStatus>("operational");
  const [instMaintDate, setInstMaintDate] = useState("");
  const [instMaintNotes, setInstMaintNotes] = useState("");
  const [instReason, setInstReason] = useState("");

  const generation = useRef(0);
  const syncAttemptedRef = useRef(false);
  const archiveCancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    syncAttemptedRef.current = false;
  }, [itemId]);

  const load = useCallback(async () => {
    if (!itemId) return;
    const req = ++generation.current;
    try {
      const [acc, loadedItem, kardex, locs, sups, accountScreen] = await Promise.all([
        getInventoryAccess(),
        getInventoryItem(itemId),
        listInventoryItemMovements(itemId),
        listInventoryLocations(),
        listInventorySuppliers(),
        getAccountView().catch(() => null),
      ]);
      if (req !== generation.current) return;
      if (accountScreen?.account?.timeZone) {
        setTimeZone(accountScreen.account.timeZone);
      }
      if (!isCanonicalUuidV7(loadedItem.id) && !syncAttemptedRef.current) {
        syncAttemptedRef.current = true;
        try {
          await syncNow();
          const refreshed = await listInventoryItems();
          if (req !== generation.current) return;
          const resolved = refreshed.find(
            (candidate) =>
              isCanonicalUuidV7(candidate.id) &&
              ((loadedItem.templateItemCode &&
                candidate.templateItemCode === loadedItem.templateItemCode) ||
                candidate.name === loadedItem.name),
          );
          if (resolved) {
            navigate(`/inventario/articulo/${resolved.id}`, { replace: true });
            return;
          }
        } catch {
          /* continúa con la vista local si no hay conexión */
        }
      }
      setAccess(acc);
      setItem(loadedItem);
      setMovements(kardex);
      setLocations(locs);
      setSuppliers(sups);
      setInstStatus(loadedItem.instrumentStatus ?? "operational");
      setInstMaintDate(loadedItem.nextMaintenanceDate ?? "");
      setInstMaintNotes(loadedItem.maintenanceNotes ?? "");
      setPhase("ready");
    } catch (err: unknown) {
      if (req !== generation.current) return;
      setError(inventoryErrorMessage(err));
      setPhase("error");
    }
  }, [itemId, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleConsumeOne() {
    if (!item || busy) return;
    setBusy(true);
    setError("");
    try {
      await recordInventoryUsage({ itemId: item.id, qty: 1 });
      setNotice(
        item.itemKind === "expirable_consumable"
          ? "Se descontó 1 unidad por orden FEFO."
          : "Se descontó 1 unidad del stock.",
      );
      await load();
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleQuarantine(batch: InventoryBatchView) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const nextQuarantined = batch.status !== "quarantined";
      await setInventoryBatchQuarantine({
        batchId: batch.id,
        expectedVersion: batch.version,
        quarantined: nextQuarantined,
        reason: nextQuarantined ? "Lote apartado a cuarentena" : "Lote liberado de cuarentena",
      });
      setNotice(
        nextQuarantined
          ? `Lote ${batch.batchCode} puesto en cuarentena (excluido de -1).`
          : `Lote ${batch.batchCode} reactivado para consumo.`,
      );
      await load();
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleStatus() {
    if (!item || busy) return;
    setBusy(true);
    setError("");
    try {
      const next = statusNextCatalogAction(item.status);
      await setInventoryItemStatus({
        id: item.id,
        expectedVersion: item.version,
        status: next,
      });
      setArchiveConfirmOpen(false);
      setNotice(next === "inactive" ? "Artículo archivado." : "Artículo reactivado.");
      await load();
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleInstrumentSubmit(event: FormEvent) {
    event.preventDefault();
    if (!item || busy || !isCanonicalUuidV7(item.id)) return;
    setBusy(true);
    setError("");
    try {
      await updateInventoryInstrumentStatus({
        itemId: item.id,
        expectedVersion: item.version,
        instrumentStatus: instStatus,
        maintenanceNotes: instMaintNotes.trim() || null,
        nextMaintenanceDate: instMaintDate.trim() || null,
        reason: instReason.trim() || null,
      });
      setInstReason("");
      setNotice("Estado operativo del instrumental actualizado.");
      await load();
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function handleSaved(message: string) {
    setError("");
    setNotice(message);
    void load();
  }

  if (phase === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando ficha de artículo...</p>
      </div>
    );
  }

  if (phase === "error" || !item || !access) {
    return (
      <div className="state-block" role="alert">
        <p>{error || "No se pudo cargar el artículo."}</p>
        <Link className="btn" to="/inventario">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Volver a Inventario</span>
        </Link>
      </div>
    );
  }

  const locationName = item.locationId
    ? (locations.find((l) => l.id === item.locationId)?.name ?? "—")
    : "Sin ubicación";
  const supplierName = item.preferredSupplierId
    ? (suppliers.find((s) => s.id === item.preferredSupplierId)?.name ?? "—")
    : "Sin proveedor";
  const sortedBatches = sortBatchesFefo(item.batches);

  return (
    <div className="od-stack">
      <div className="page-header">
        <Link className="btn profile-back-desktop" to="/inventario">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Volver a Inventario</span>
        </Link>

        <div className="group inv-header-actions">
          {access.canUse && item.itemKind !== "reusable_instrument" && item.status === "active" && (
            <button
              type="button"
              className="btn"
              disabled={busy || !isCanonicalUuidV7(item.id) || item.currentQty <= 0}
              onClick={() => void handleConsumeOne()}
            >
              <Minus size={16} aria-hidden="true" />
              <span>Descontar 1</span>
            </button>
          )}
          {access.canManage && item.status === "active" && (
            <>
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy || !isCanonicalUuidV7(item.id)}
                onClick={() => setRestockOpen(true)}
              >
                <Plus size={16} aria-hidden="true" />
                <span>Ingresar stock</span>
              </button>
              {item.itemKind !== "reusable_instrument" && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy || !isCanonicalUuidV7(item.id) || item.currentQty <= 0}
                  onClick={() => setWasteOpen(true)}
                >
                  <Trash size={16} aria-hidden="true" />
                  <span>Registrar merma</span>
                </button>
              )}
              <button
                type="button"
                className="btn"
                disabled={busy || !isCanonicalUuidV7(item.id)}
                onClick={() => setEditOpen(true)}
              >
                <PencilSimple size={16} aria-hidden="true" />
                <span>Editar</span>
              </button>
            </>
          )}
          {access.canManage && (
            <button
              type="button"
              className="btn"
              disabled={busy || !isCanonicalUuidV7(item.id)}
              onClick={() =>
                item.status === "active" ? setArchiveConfirmOpen(true) : void handleToggleStatus()
              }
            >
              {item.status === "active" ? (
                <>
                  <Archive size={16} aria-hidden="true" />
                  <span>Archivar</span>
                </>
              ) : (
                <>
                  <ArrowCounterClockwise size={16} aria-hidden="true" />
                  <span>Reactivar</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {notice && (
        <p className="notice" role="status" aria-live="polite">
          {notice}
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {!isCanonicalUuidV7(item.id) && (
        <div className="notice" role="status">
          <p>
            Este artículo de plantilla necesita conexión con el servidor antes de registrar movimientos o editarlo.
          </p>
          <button
            type="button"
            className="btn small-button"
            disabled={busy}
            onClick={() => {
              syncAttemptedRef.current = false;
              void load();
            }}
          >
            Reintentar
          </button>
        </div>
      )}

      <section className="detail-panel" aria-labelledby="inv-detail-title">
        <div className="detail-heading">
          <div>
            <h1 id="inv-detail-title" className="page-heading">
              {item.name}
            </h1>
            <p className="muted">
              {ITEM_KIND_LABELS[item.itemKind]} · {ITEM_CATEGORY_LABELS[item.category]}
              {item.sku ? ` · SKU ${item.sku}` : ""}
            </p>
          </div>
          <div className="group">
            {item.itemKind === "reusable_instrument" ? (
              <InstrumentStatusBadge status={item.instrumentStatus ?? "operational"} />
            ) : (
              <StockStatusBadge status={item.stockStatus} />
            )}
            <CatalogStatusBadge status={item.status} />
          </div>
        </div>

        <dl className="fact-grid">
          <div>
            <dt>Existencia actual</dt>
            <dd className="num">{formatQtyWithUnit(item.currentQty, item.countingUnit)}</dd>
          </div>
          <div>
            <dt>Umbrales (Mínimo / Ideal)</dt>
            <dd className="num">
              {item.minStock} / {item.parLevel}
            </dd>
          </div>
          <div>
            <dt>Sugerido de pedido</dt>
            <dd className="num">{item.suggestedReorderQty}</dd>
          </div>
          <div>
            <dt>Ubicación</dt>
            <dd>{locationName}</dd>
          </div>
          <div>
            <dt>Proveedor habitual</dt>
            <dd>{supplierName}</dd>
          </div>
          <div>
            <dt>Costo referencial de compra</dt>
            <dd className="num">{formatCost(item.lastUnitCost, item.costCurrency)}</dd>
          </div>
          {item.packSizeNote && (
            <div>
              <dt>Presentación</dt>
              <dd>{item.packSizeNote}</dd>
            </div>
          )}
          {item.notes && (
            <div>
              <dt>Notas</dt>
              <dd>{item.notes}</dd>
            </div>
          )}
        </dl>
      </section>

      {item.itemKind === "expirable_consumable" && (
        <section className="detail-panel" aria-labelledby="inv-batches-title">
          <div>
            <h2 id="inv-batches-title">Lotes y caducidad (orden FEFO)</h2>
            <p className="small muted">
              Los lotes vencidos o en cuarentena se excluyen automáticamente al descontar consumo.
            </p>
          </div>

          <div className="table-scroll" tabIndex={0} role="region" aria-label="Lotes registrados">
            <table className="data-table data-table--cards">
              <thead>
                <tr>
                  <th scope="col">Lote</th>
                  <th scope="col">Vencimiento</th>
                  <th scope="col">Disponible</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {sortedBatches.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted">
                      No hay lotes registrados todavía. Usa «Ingresar stock» para añadir el primer lote.
                    </td>
                  </tr>
                ) : (
                  sortedBatches.map((batch) => {
                    const isQuarantined = batch.status === "quarantined";
                    return (
                      <tr key={batch.id}>
                        <th scope="row">{batch.batchCode}</th>
                        <td className="num" data-label="Vencimiento">
                          {formatDisplayDate(batch.expiresAt) || batch.expiresAt}
                        </td>
                        <td className="num" data-label="Disponible">{batch.qtyRemaining}</td>
                        <td data-label="Estado">
                          <div className="group">
                            <ExpiryBandBadge band={batch.expiryBand} />
                            <BatchStatusBadge status={batch.status} />
                          </div>
                          {batch.quarantineReason && (
                            <p className="small muted">{batch.quarantineReason}</p>
                          )}
                        </td>
                        <td data-label="Acciones">
                          {access.canManage && batch.qtyRemaining > 0 && isCanonicalUuidV7(batch.id) ? (
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={busy}
                              onClick={() => void handleToggleQuarantine(batch)}
                            >
                              {isQuarantined ? (
                                <>
                                  <ShieldSlash size={14} aria-hidden="true" />
                                  <span>Liberar cuarentena</span>
                                </>
                              ) : (
                                <>
                                  <ShieldWarning size={14} aria-hidden="true" />
                                  <span>Poner en cuarentena</span>
                                </>
                              )}
                            </button>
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
      )}

      {item.itemKind === "reusable_instrument" && (
        <section className="detail-panel" aria-labelledby="inv-inst-panel-title">
          <div className="group">
            <Wrench size={18} aria-hidden="true" />
            <h2 id="inv-inst-panel-title">Estado operativo y mantenimiento</h2>
          </div>

          <form className="fields" onSubmit={(e) => void handleInstrumentSubmit(e)}>
            <div className="inv-two-col">
              <div className="field">
                <label htmlFor="detail-inst-status">Estado operativo</label>
                <Select
                  id="detail-inst-status"
                  value={instStatus}
                  disabled={!access.canManage || busy || !isCanonicalUuidV7(item.id)}
                  onChange={(e) => setInstStatus(e.target.value as InstrumentStatus)}
                >
                  {INSTRUMENT_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="field">
                <label htmlFor="detail-inst-date">Próximo mantenimiento</label>
                <DatePicker
                  id="detail-inst-date"
                  timeZone={timeZone}
                  value={instMaintDate}
                  disabled={!access.canManage || busy || !isCanonicalUuidV7(item.id)}
                  onChange={setInstMaintDate}
                />
              </div>
              <div className="field">
                <label htmlFor="detail-inst-notes">Notas de mantenimiento / esterilización</label>
                <input
                  id="detail-inst-notes"
                  value={instMaintNotes}
                  disabled={!access.canManage || busy || !isCanonicalUuidV7(item.id)}
                  onChange={(e) => setInstMaintNotes(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="detail-inst-reason">Motivo del cambio (Kardex)</label>
                <input
                  id="detail-inst-reason"
                  value={instReason}
                  disabled={!access.canManage || busy || !isCanonicalUuidV7(item.id)}
                  placeholder="Ej. Enviado a afilado o calibración"
                  onChange={(e) => setInstReason(e.target.value)}
                />
              </div>
            </div>
            {access.canManage && (
              <div className="dialog-actions">
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={busy || !isCanonicalUuidV7(item.id)}
                >
                  {busy ? "Guardando..." : "Actualizar estado operativo"}
                </button>
              </div>
            )}
          </form>
        </section>
      )}

      <section className="detail-panel" aria-labelledby="inv-kardex-title">
        <div>
          <h2 id="inv-kardex-title">Bitácora Kardex inmutable</h2>
          <p className="small muted">
            Registro cronológico de entradas, consumos, ajustes de conteo, mermas y cambios operativos.
          </p>
        </div>

        <div className="table-scroll" tabIndex={0} role="region" aria-label="Movimientos Kardex">
          <table className="data-table data-table--cards">
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                <th scope="col">Movimiento</th>
                <th scope="col">Variación</th>
                <th scope="col">Antes / Después</th>
                <th scope="col">Costo ref.</th>
                <th scope="col">Motivo</th>
              </tr>
            </thead>
            <tbody>
              {movements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">
                    Sin movimientos registrados para este artículo.
                  </td>
                </tr>
              ) : (
                movements.map((mov) => (
                  <tr key={mov.id}>
                    <td className="num" data-label="Fecha">
                      {safeFormatDateTime(mov.occurredAt, "es", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </td>
                    <td data-label="Movimiento">{MOVEMENT_KIND_LABELS[mov.movementKind]}</td>
                    <td className="num" data-label="Variación">
                      {mov.qtyDelta > 0 ? `+${mov.qtyDelta}` : String(mov.qtyDelta)}
                    </td>
                    <td className="num" data-label="Antes / Después">
                      {mov.qtyBefore} -&gt; {mov.qtyAfter}
                    </td>
                    <td className="num" data-label="Costo ref.">{formatCost(mov.unitCost, mov.costCurrency)}</td>
                    <td data-label="Motivo">{mov.reason ?? "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <InventoryItemModal
        open={editOpen}
        item={item}
        locations={locations}
        suppliers={suppliers}
        timeZone={timeZone}
        onClose={() => setEditOpen(false)}
        onSaved={handleSaved}
      />

      <InventoryQuickRestockModal
        open={restockOpen}
        item={item}
        defaultQty="1"
        timeZone={timeZone}
        onClose={() => setRestockOpen(false)}
        onSaved={handleSaved}
      />

      <InventoryWasteModal
        open={wasteOpen}
        item={item}
        onClose={() => setWasteOpen(false)}
        onSaved={handleSaved}
      />

      <Modal
        open={archiveConfirmOpen}
        title="Archivar artículo de inventario"
        alert
        initialFocusRef={archiveCancelRef}
        maxWidth={440}
        onClose={() => { if (!busy) setArchiveConfirmOpen(false); }}
      >
        <p className="muted">
          «{item.name}» dejará de mostrarse en el tablero diario y en nuevos pedidos, pero conservará
          todo su historial Kardex. Podrás reactivarlo cuando lo necesites.
        </p>
        <div className="dialog-actions">
          <button
            ref={archiveCancelRef}
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => setArchiveConfirmOpen(false)}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy}
            onClick={() => void handleToggleStatus()}
          >
            {busy ? "Archivando..." : "Archivar artículo"}
          </button>
        </div>
      </Modal>
    </div>
  );
}
