import { useEffect, useRef, useState, type FormEvent } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import {
  createInventoryItem,
  updateInventoryItem,
  type CostCurrency,
  type CountingUnit,
  type InstrumentStatus,
  type InventoryItemView,
  type InventoryLocationView,
  type InventorySupplierView,
  type ItemCategory,
  type ItemKind,
} from "../../shared/api/inventory";
import {
  buildItemUpdatePatch,
  createEmptyItemForm,
  formValuesFromItem,
  validateItemForm,
  type ItemFormValues,
} from "./inventory-helpers";
import {
  COST_CURRENCY_OPTIONS,
  COUNTING_UNIT_OPTIONS,
  INSTRUMENT_STATUS_OPTIONS,
  ITEM_CATEGORY_OPTIONS,
  ITEM_KIND_OPTIONS,
  inventoryErrorMessage,
} from "./presentation";
import Select from "../../components/primitives/Select";

interface Props {
  open: boolean;
  item: InventoryItemView | null;
  locations: InventoryLocationView[];
  suppliers: InventorySupplierView[];
  timeZone?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export default function InventoryItemModal({
  open,
  item,
  locations,
  suppliers,
  timeZone,
  onClose,
  onSaved,
}: Props) {
  const mode = item ? "edit" : "create";
  const [values, setValues] = useState<ItemFormValues>(() => createEmptyItemForm());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const defaultLocId = locations.find((l) => l.status === "active")?.id ?? "";
    setValues(item ? formValuesFromItem(item) : createEmptyItemForm(defaultLocId));
    setErrors({});
    setSubmitError("");
    setSaving(false);
  }, [open, item, locations]);

  function setField<K extends keyof ItemFormValues>(key: K, value: ItemFormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const validation = validateItemForm(values, mode);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }
    setSaving(true);
    setSubmitError("");
    try {
      if (item) {
        await updateInventoryItem({
          id: item.id,
          expectedVersion: item.version,
          patch: buildItemUpdatePatch(item, values),
        });
        onSaved(`Artículo «${values.name.trim()}» actualizado.`);
      } else {
        await createInventoryItem({
          name: values.name.trim(),
          sku: values.sku.trim() || null,
          itemKind: values.itemKind,
          category: values.category,
          countingUnit: values.countingUnit,
          packSizeNote: values.packSizeNote.trim() || null,
          locationId: values.locationId || null,
          preferredSupplierId: values.preferredSupplierId || null,
          initialQty: Number(values.initialQty.trim()),
          minStock: Number(values.minStock.trim()),
          parLevel: Number(values.parLevel.trim()),
          instrumentStatus:
            values.itemKind === "reusable_instrument" ? values.instrumentStatus : null,
          maintenanceNotes:
            values.itemKind === "reusable_instrument"
              ? values.maintenanceNotes.trim() || null
              : null,
          nextMaintenanceDate:
            values.itemKind === "reusable_instrument"
              ? values.nextMaintenanceDate.trim() || null
              : null,
          lastUnitCost: values.lastUnitCost.trim() || null,
          costCurrency: values.costCurrency || null,
          notes: values.notes.trim() || null,
        });
        onSaved(`Artículo «${values.name.trim()}» creado.`);
      }
      onClose();
    } catch (err: unknown) {
      setSubmitError(inventoryErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const activeLocations = locations.filter((l) => l.status === "active" || l.id === values.locationId);
  const activeSuppliers = suppliers.filter((s) => s.status === "active" || s.id === values.preferredSupplierId);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item ? `Editar · ${item.name}` : "Nuevo artículo de inventario"}
      closedBy="closerequest"
      maxWidth={620}
      initialFocusRef={nameInputRef}
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)} noValidate>
        {submitError && (
          <p className="notice" role="alert">
            {submitError}
          </p>
        )}

        <div className="inv-two-col">
          <div className="field">
            <label htmlFor="inv-item-name">Nombre del artículo</label>
            <input
              ref={nameInputRef}
              id="inv-item-name"
              required
              value={values.name}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? "inv-item-name-err" : undefined}
              placeholder="Ej. Guantes de nitrilo M"
              onChange={(e) => setField("name", e.target.value)}
            />
            {errors.name && (
              <small id="inv-item-name-err" className="field-error">
                {errors.name}
              </small>
            )}
          </div>

          <div className="field">
            <label htmlFor="inv-item-kind">Naturaleza</label>
            <Select
              id="inv-item-kind"
              value={values.itemKind}
              disabled={mode === "edit"}
              onChange={(e) => {
                const nextKind = e.target.value as ItemKind;
                setField("itemKind", nextKind);
                if (nextKind === "expirable_consumable" && mode === "create") {
                  setField("initialQty", "0");
                }
              }}
            >
              {ITEM_KIND_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {values.itemKind === "expirable_consumable" && (
          <p className="small muted">
            Los lotes y fechas de vencimiento se registran al ingresar stock para descontar primero
            lo próximo a vencer (FEFO).
          </p>
        )}

        <div className="inv-two-col">
          <div className="field">
            <label htmlFor="inv-item-category">Categoría</label>
            <Select
              id="inv-item-category"
              value={values.category}
              onChange={(e) => setField("category", e.target.value as ItemCategory)}
            >
              {ITEM_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="field">
            <label htmlFor="inv-item-unit">Unidad de conteo</label>
            <Select
              id="inv-item-unit"
              value={values.countingUnit}
              onChange={(e) => setField("countingUnit", e.target.value as CountingUnit)}
            >
              {COUNTING_UNIT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="inv-two-col">
          <div className="field">
            <label htmlFor="inv-item-pack">Presentación (opcional)</label>
            <input
              id="inv-item-pack"
              value={values.packSizeNote}
              placeholder="Ej. Caja x 100"
              onChange={(e) => setField("packSizeNote", e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="inv-item-sku">Código o SKU (opcional)</label>
            <input
              id="inv-item-sku"
              value={values.sku}
              onChange={(e) => setField("sku", e.target.value)}
            />
          </div>
        </div>

        <div className="inv-two-col">
          <div className="field">
            <label htmlFor="inv-item-location">Ubicación</label>
            <Select
              id="inv-item-location"
              value={values.locationId}
              onChange={(e) => setField("locationId", e.target.value)}
            >
              <option value="">Sin ubicación</option>
              {activeLocations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="field">
            <label htmlFor="inv-item-supplier">Proveedor habitual</label>
            <Select
              id="inv-item-supplier"
              value={values.preferredSupplierId}
              onChange={(e) => setField("preferredSupplierId", e.target.value)}
            >
              <option value="">Sin proveedor asignado</option>
              {activeSuppliers.map((sup) => (
                <option key={sup.id} value={sup.id}>
                  {sup.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="inv-three-col">
          {mode === "create" && (
            <div className="field">
              <label htmlFor="inv-item-initial">Cantidad inicial</label>
              <input
                id="inv-item-initial"
                type="number"
                min={0}
                step={1}
                value={values.itemKind === "expirable_consumable" ? "0" : values.initialQty}
                disabled={values.itemKind === "expirable_consumable"}
                aria-invalid={Boolean(errors.initialQty)}
                aria-describedby={errors.initialQty ? "inv-item-initial-err" : undefined}
                onChange={(e) => setField("initialQty", e.target.value)}
              />
              {errors.initialQty && (
                <small id="inv-item-initial-err" className="field-error">
                  {errors.initialQty}
                </small>
              )}
            </div>
          )}

          <div className="field">
            <label htmlFor="inv-item-min">Stock mínimo</label>
            <input
              id="inv-item-min"
              type="number"
              min={0}
              step={1}
              value={values.minStock}
              aria-invalid={Boolean(errors.minStock)}
              aria-describedby={errors.minStock ? "inv-item-min-err" : undefined}
              onChange={(e) => setField("minStock", e.target.value)}
            />
            {errors.minStock && (
              <small id="inv-item-min-err" className="field-error">
                {errors.minStock}
              </small>
            )}
          </div>

          <div className="field">
            <label htmlFor="inv-item-par">Nivel ideal (par)</label>
            <input
              id="inv-item-par"
              type="number"
              min={0}
              step={1}
              value={values.parLevel}
              aria-invalid={Boolean(errors.parLevel)}
              aria-describedby={errors.parLevel ? "inv-item-par-err" : undefined}
              onChange={(e) => setField("parLevel", e.target.value)}
            />
            {errors.parLevel && (
              <small id="inv-item-par-err" className="field-error">
                {errors.parLevel}
              </small>
            )}
          </div>
        </div>

        {values.itemKind === "reusable_instrument" && (
          <div className="inv-two-col">
            <div className="field">
              <label htmlFor="inv-inst-status">Estado operativo</label>
              <Select
                id="inv-inst-status"
                value={values.instrumentStatus}
                disabled={mode === "edit"}
                onChange={(e) => setField("instrumentStatus", e.target.value as InstrumentStatus)}
              >
                {INSTRUMENT_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
              {mode === "edit" && (
                <small className="small muted">
                  Cambia el estado operativo desde la acción en el detalle del artículo.
                </small>
              )}
            </div>

            <div className="field">
              <label htmlFor="inv-inst-maint-date">Próximo mantenimiento (opcional)</label>
              <DatePicker
                id="inv-inst-maint-date"
                timeZone={timeZone}
                value={values.nextMaintenanceDate}
                aria-invalid={Boolean(errors.nextMaintenanceDate)}
                aria-describedby={errors.nextMaintenanceDate ? "inv-inst-maint-err" : undefined}
                onChange={(val) => setField("nextMaintenanceDate", val)}
              />
              {errors.nextMaintenanceDate && (
                <small id="inv-inst-maint-err" className="field-error">
                  {errors.nextMaintenanceDate}
                </small>
              )}
            </div>

            <div className="field inv-col-span">
              <label htmlFor="inv-inst-maint-notes">Notas de esterilización / mantenimiento</label>
              <input
                id="inv-inst-maint-notes"
                value={values.maintenanceNotes}
                onChange={(e) => setField("maintenanceNotes", e.target.value)}
              />
            </div>
          </div>
        )}

        <div className="inv-two-col">
          <div className="field">
            <label htmlFor="inv-item-cost">Costo referencial de compra (opcional)</label>
            <input
              id="inv-item-cost"
              inputMode="decimal"
              value={values.lastUnitCost}
              placeholder="Ej. 12.50"
              aria-invalid={Boolean(errors.lastUnitCost)}
              aria-describedby={errors.lastUnitCost ? "inv-item-cost-err" : undefined}
              onChange={(e) => setField("lastUnitCost", e.target.value)}
            />
            {errors.lastUnitCost && (
              <small id="inv-item-cost-err" className="field-error">
                {errors.lastUnitCost}
              </small>
            )}
          </div>

          <div className="field">
            <label htmlFor="inv-item-currency">Moneda referencial</label>
            <Select
              id="inv-item-currency"
              value={values.costCurrency}
              aria-invalid={Boolean(errors.costCurrency)}
              aria-describedby={errors.costCurrency ? "inv-item-curr-err" : undefined}
              onChange={(e) => setField("costCurrency", e.target.value as "" | CostCurrency)}
            >
              <option value="">Sin moneda</option>
              {COST_CURRENCY_OPTIONS.map((curr) => (
                <option key={curr} value={curr}>
                  {curr}
                </option>
              ))}
            </Select>
            {errors.costCurrency && (
              <small id="inv-item-curr-err" className="field-error">
                {errors.costCurrency}
              </small>
            )}
          </div>
        </div>

        <div className="field">
          <label htmlFor="inv-item-notes">Notas internas (opcional)</label>
          <textarea
            id="inv-item-notes"
            rows={2}
            value={values.notes}
            onChange={(e) => setField("notes", e.target.value)}
          />
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando..." : item ? "Guardar cambios" : "Crear artículo"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
