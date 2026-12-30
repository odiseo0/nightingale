import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  CalendarX,
  CircleNotch,
  ClipboardText,
  ClockCountdown,
  ListChecks,
  Lock,
  Minus,
  Package,
  Plus,
  Prohibit,
  SlidersHorizontal,
  StackPlus,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { getAccountView } from "../../shared/api/account";
import { syncNow } from "../../shared/api/identity";
import { useKeyboardShortcuts } from "../../shared/ui/useKeyboardShortcuts";
import {
  getInventoryAccess,
  getInventorySummary,
  listInventoryItems,
  listInventoryLocations,
  listInventorySuppliers,
  recordInventoryRestockIn,
  recordInventoryUsage,
  type InventoryAccessView,
  type InventoryItemView,
  type InventoryLocationView,
  type InventorySummaryView,
  type InventorySupplierView,
  type ItemCategory,
  type ItemKind,
} from "../../shared/api/inventory";
import InventoryCatalogSettingsModal from "./InventoryCatalogSettingsModal";
import InventoryItemModal from "./InventoryItemModal";
import InventoryQuickRestockModal from "./InventoryQuickRestockModal";
import {
  BatchStatusBadge,
  ExpiryBandBadge,
  InstrumentStatusBadge,
  StockStatusBadge,
} from "./InventoryStatusBadge";
import InventoryTemplatesModal from "./InventoryTemplatesModal";
import {
  filterInventoryItems,
  isCanonicalUuidV7,
  nearestExpiringBatch,
  type InventoryAlertFilter,
  type InventoryFilters,
} from "./inventory-helpers";
import {
  ITEM_CATEGORY_LABELS,
  ITEM_CATEGORY_OPTIONS,
  ITEM_KIND_OPTIONS,
  formatQtyWithUnit,
  inventoryErrorMessage,
} from "./presentation";
import Select from "../../components/primitives/Select";

const DEFAULT_FILTERS: InventoryFilters = {
  query: "",
  category: "all",
  locationId: "all",
  itemKind: "all",
  alert: "all",
  showInactive: false,
};

export default function InventoryPage() {
  const [access, setAccess] = useState<InventoryAccessView | null>(null);
  const [summary, setSummary] = useState<InventorySummaryView | null>(null);
  const [items, setItems] = useState<InventoryItemView[]>([]);
  const [locations, setLocations] = useState<InventoryLocationView[]>([]);
  const [suppliers, setSuppliers] = useState<InventorySupplierView[]>([]);
  const [timeZone, setTimeZone] = useState<string | undefined>(undefined);
  const [phase, setPhase] = useState<"loading" | "ready" | "denied" | "error">("loading");
  const [filters, setFilters] = useState<InventoryFilters>(DEFAULT_FILTERS);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [syncingProvisional, setSyncingProvisional] = useState(false);

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [restockTarget, setRestockTarget] = useState<InventoryItemView | null>(null);

  const generation = useRef(0);
  const templateSyncAttemptedRef = useRef(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  useKeyboardShortcuts([
    {
      key: "/",
      handler: () => searchInputRef.current?.focus(),
    },
  ]);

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
      const [sum, allItems, locs, sups, accountScreen] = await Promise.all([
        getInventorySummary(),
        listInventoryItems(),
        listInventoryLocations(),
        listInventorySuppliers(),
        getAccountView().catch(() => null),
      ]);
      if (req !== generation.current) return;
      if (accountScreen?.account?.timeZone) {
        setTimeZone(accountScreen.account.timeZone);
      }
      if (allItems.some((item) => !isCanonicalUuidV7(item.id)) && !templateSyncAttemptedRef.current) {
        templateSyncAttemptedRef.current = true;
        setSyncingProvisional(true);
        void syncNow()
          .catch(() => {})
          .finally(() => {
            setSyncingProvisional(false);
            void load();
          });
      }
      setSummary(sum);
      setItems(allItems);
      setLocations(locs);
      setSuppliers(sups);
      setPhase("ready");
    } catch {
      if (req === generation.current) setPhase("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const locationMap = useMemo(
    () => new Map(locations.map((loc) => [loc.id, loc.name])),
    [locations],
  );

  const visibleItems = useMemo(() => filterInventoryItems(items, filters), [items, filters]);

  function toggleAlert(target: InventoryAlertFilter) {
    setFilters((prev) => ({
      ...prev,
      alert: prev.alert === target ? "all" : target,
    }));
  }

  async function handleQuickDelta(item: InventoryItemView, delta: -1 | 1) {
    if (busyItemId) return;
    setActionError("");
    setNotice("");
    if (delta === 1 && item.itemKind === "expirable_consumable") {
      setRestockTarget(item);
      return;
    }
    setBusyItemId(item.id);
    try {
      if (delta === -1) {
        await recordInventoryUsage({ itemId: item.id, qty: 1 });
        setNotice(`Se descontó 1 de «${item.name}».`);
      } else {
        await recordInventoryRestockIn({ itemId: item.id, qty: 1 });
        setNotice(`Se sumó 1 a «${item.name}».`);
      }
      await load();
    } catch (err: unknown) {
      setActionError(inventoryErrorMessage(err));
    } finally {
      setBusyItemId(null);
    }
  }

  function handleMutationDone(message: string) {
    setActionError("");
    setNotice(message);
    void load();
  }

  if (phase === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando inventario del consultorio...</p>
      </div>
    );
  }

  if (phase === "denied") {
    return (
      <div className="state-block" role="alert">
        <Lock size={24} aria-hidden="true" />
        <p>Tu cuenta no tiene permiso para consultar el inventario de este consultorio.</p>
      </div>
    );
  }

  if (phase === "error" || !access || !summary) {
    return (
      <div className="state-block" role="alert">
        <p>No se pudo cargar el inventario local.</p>
        <button type="button" className="btn" onClick={() => void load()}>
          Reintentar
        </button>
      </div>
    );
  }

  const canUse = access.canUse;
  const canManage = access.canManage;

  return (
    <div className="od-stack">
      <header className="page-header">
        <div>
          <h1 className="page-heading">Inventario del consultorio</h1>
          <p className="muted">
            Control diario de insumos, vencimientos FEFO e instrumental reutilizable.
          </p>
        </div>
        <div className="group inv-header-actions" data-onboarding-target="inventory-actions">
          {canUse && (
            <Link className="btn" to="/inventario/conteo">
              <ListChecks size={16} aria-hidden="true" />
              <span>Conteo rápido</span>
            </Link>
          )}
          <Link className="btn" to="/inventario/reposicion">
            <ClipboardText size={16} aria-hidden="true" />
            <span>Reposición</span>
          </Link>
          {canManage && (
            <>
              <button
                type="button"
                className="btn"
                onClick={() => setCatalogOpen(true)}
              >
                <SlidersHorizontal size={16} aria-hidden="true" />
                <span>Ubicaciones y proveedores</span>
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setTemplatesOpen(true)}
              >
                <StackPlus size={16} aria-hidden="true" />
                <span>Plantillas</span>
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setItemModalOpen(true)}
              >
                <Plus size={16} aria-hidden="true" />
                <span>Nuevo artículo</span>
              </button>
            </>
          )}
        </div>
      </header>

      {notice && (
        <p className="notice" role="status" aria-live="polite">
          {notice}
        </p>
      )}
      {actionError && (
        <p className="notice" role="alert">
          {actionError}
        </p>
      )}
      {!syncingProvisional && items.some((item) => !isCanonicalUuidV7(item.id)) && (
        <div className="notice" role="status">
          <p>
            Algunos artículos cargados desde plantilla necesitan conexión con el servidor para habilitar ajustes de stock y edición.
          </p>
          <button
            type="button"
            className="btn small-button"
            onClick={() => {
              templateSyncAttemptedRef.current = false;
              void load();
            }}
          >
            Reintentar
          </button>
        </div>
      )}

      <section
        className="inv-summary-grid"
        aria-label="Resumen diario de alertas"
        data-onboarding-target="inventory-summary"
      >
        <button
          type="button"
          className="inv-kpi-card"
          data-tone="red"
          aria-pressed={filters.alert === "out_of_stock"}
          onClick={() => toggleAlert("out_of_stock")}
        >
          <span className="inv-kpi-label">
            <Prohibit size={16} aria-hidden="true" />
            <span>Agotados</span>
          </span>
          <strong className="inv-kpi-value num">{summary.outOfStockCount}</strong>
        </button>

        <button
          type="button"
          className="inv-kpi-card"
          data-tone="amber"
          aria-pressed={filters.alert === "low_stock"}
          onClick={() => toggleAlert("low_stock")}
        >
          <span className="inv-kpi-label">
            <WarningCircle size={16} aria-hidden="true" />
            <span>Bajo mínimo</span>
          </span>
          <strong className="inv-kpi-value num">{summary.lowStockCount}</strong>
        </button>

        <button
          type="button"
          className="inv-kpi-card"
          data-tone="amber"
          aria-pressed={filters.alert === "expiring_30d"}
          onClick={() => toggleAlert("expiring_30d")}
        >
          <span className="inv-kpi-label">
            <ClockCountdown size={16} aria-hidden="true" />
            <span>Por vencer (30 d)</span>
          </span>
          <strong className="inv-kpi-value num">{summary.expiring30DCount}</strong>
        </button>

        <button
          type="button"
          className="inv-kpi-card"
          data-tone="red"
          aria-pressed={filters.alert === "expired"}
          onClick={() => toggleAlert("expired")}
        >
          <span className="inv-kpi-label">
            <CalendarX size={16} aria-hidden="true" />
            <span>Vencidos</span>
          </span>
          <strong className="inv-kpi-value num">{summary.expiredCount}</strong>
        </button>
      </section>

      <section className="card inv-filters-card" aria-label="Filtros de inventario">
        <div className="inv-filters-bar">
          <label className="field-label inv-filter-search">
            <span>Buscar</span>
            <input
              ref={searchInputRef}
              type="search"
              className="input-text"
              value={filters.query}
              placeholder="Nombre, SKU o presentación..."
              onChange={(e) => setFilters((prev) => ({ ...prev, query: e.target.value }))}
            />
          </label>

          <label className="field-label">
            <span>Categoría</span>
            <Select
              className="select"
              value={filters.category}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, category: e.target.value as ItemCategory | "all" }))
              }
            >
              <option value="all">Todas</option>
              {ITEM_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </label>

          <label className="field-label">
            <span>Ubicación</span>
            <Select
              className="select"
              value={filters.locationId}
              onChange={(e) => setFilters((prev) => ({ ...prev, locationId: e.target.value }))}
            >
              <option value="all">Todas</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </Select>
          </label>

          <label className="field-label">
            <span>Naturaleza</span>
            <Select
              className="select"
              value={filters.itemKind}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, itemKind: e.target.value as ItemKind | "all" }))
              }
            >
              <option value="all">Todas</option>
              {ITEM_KIND_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </label>
        </div>

        <div className="inv-filters-footer">
          <label className="group small muted">
            <input
              type="checkbox"
              checked={filters.showInactive}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, showInactive: e.target.checked }))
              }
            />
            <span>Mostrar archivados</span>
          </label>

          {filters.alert !== "all" && (
            <button
              type="button"
              className="btn small-button"
              onClick={() => setFilters((prev) => ({ ...prev, alert: "all" }))}
            >
              <X size={14} aria-hidden="true" />
              <span>Quitar filtro de alerta</span>
            </button>
          )}
        </div>
      </section>

      <div data-onboarding-target="inventory-list">
        {items.length === 0 ? (
        <div className="state-block">
          <Package size={24} aria-hidden="true" />
          <h2>Tu inventario aún está vacío</h2>
          <p className="muted">
            Carga una plantilla sugerida para tu especialidad en un clic o crea tu primer insumo
            manualmente.
          </p>
          {canManage && (
            <div className="group">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setTemplatesOpen(true)}
              >
                <StackPlus size={16} aria-hidden="true" />
                <span>Cargar plantilla inicial</span>
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setItemModalOpen(true)}
              >
                <Plus size={16} aria-hidden="true" />
                <span>Crear primer artículo</span>
              </button>
            </div>
          )}
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="state-block">
          <p>Ningún artículo coincide con los filtros actuales.</p>
          <button
            type="button"
            className="btn"
            onClick={() => setFilters(DEFAULT_FILTERS)}
          >
            Limpiar filtros
          </button>
        </div>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Listado de inventario">
          <table className="data-table inv-table">
            <thead>
              <tr>
                <th scope="col">Artículo</th>
                <th scope="col">Ubicación</th>
                <th scope="col">Existencia</th>
                <th scope="col">Estado</th>
                <th scope="col">Ajuste rápido</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((item) => {
                const nearest = item.itemKind === "expirable_consumable" ? nearestExpiringBatch(item) : null;
                const locName = item.locationId ? (locationMap.get(item.locationId) ?? "—") : "Sin ubicación";
                const rowBusy = busyItemId === item.id;
                return (
                  <tr key={item.id}>
                    <th scope="row">
                      <Link className="inv-item-link" to={`/inventario/articulo/${item.id}`}>
                        {item.name}
                      </Link>
                      <div className="small muted">
                        {ITEM_CATEGORY_LABELS[item.category]}
                        {item.packSizeNote ? ` · ${item.packSizeNote}` : ""}
                      </div>
                    </th>
                    <td data-label="Ubicación">{locName}</td>
                    <td className="num" data-label="Existencia">
                      <div className="inv-qty-stack">
                        <div>{formatQtyWithUnit(item.currentQty, item.countingUnit)}</div>
                        <div className="small muted">
                          mín. {item.minStock} / ideal {item.parLevel}
                        </div>
                      </div>
                    </td>
                    <td data-label="Estado">
                      <div className="group">
                        {item.itemKind === "reusable_instrument" ? (
                          <InstrumentStatusBadge status={item.instrumentStatus ?? "operational"} />
                        ) : (
                          <StockStatusBadge status={item.stockStatus} />
                        )}
                        {nearest && (nearest.expiryBand === "expired" || nearest.expiryBand === "expiring_30d") && (
                          <ExpiryBandBadge band={nearest.expiryBand} />
                        )}
                        {nearest?.status === "quarantined" && (
                          <BatchStatusBadge status="quarantined" />
                        )}
                      </div>
                    </td>
                    <td data-label="Ajuste rápido">
                      {item.itemKind === "reusable_instrument" ? (
                        <Link className="btn small-button" to={`/inventario/articulo/${item.id}`}>
                          Ver detalle
                        </Link>
                      ) : (
                        <div className="inv-qty-actions">
                          {canUse && (
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={
                                rowBusy ||
                                !isCanonicalUuidV7(item.id) ||
                                item.currentQty <= 0 ||
                                item.status !== "active"
                              }
                              aria-label={`Descontar 1 unidad de ${item.name}`}
                              onClick={() => void handleQuickDelta(item, -1)}
                            >
                              <Minus size={14} aria-hidden="true" />
                              <span>1</span>
                            </button>
                          )}
                          {canManage && (
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={
                                rowBusy || !isCanonicalUuidV7(item.id) || item.status !== "active"
                              }
                              aria-label={`Ingresar 1 unidad de ${item.name}`}
                              onClick={() => void handleQuickDelta(item, 1)}
                            >
                              <Plus size={14} aria-hidden="true" />
                              <span>1</span>
                            </button>
                          )}
                          {!canUse && !canManage && (
                            <span className="small muted">Solo lectura</span>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </div>

      <InventoryItemModal
        open={itemModalOpen}
        item={null}
        locations={locations}
        suppliers={suppliers}
        timeZone={timeZone}
        onClose={() => setItemModalOpen(false)}
        onSaved={handleMutationDone}
      />

      <InventoryTemplatesModal
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onApplied={(msg) => {
          templateSyncAttemptedRef.current = false;
          handleMutationDone(msg);
        }}
      />

      <InventoryCatalogSettingsModal
        open={catalogOpen}
        locations={locations}
        suppliers={suppliers}
        onClose={() => setCatalogOpen(false)}
        onChanged={handleMutationDone}
      />

      <InventoryQuickRestockModal
        open={restockTarget !== null}
        item={restockTarget}
        defaultQty="1"
        timeZone={timeZone}
        onClose={() => setRestockTarget(null)}
        onSaved={handleMutationDone}
      />
    </div>
  );
}
