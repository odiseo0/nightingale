import { useEffect, useRef, useState, type FormEvent } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import {
  createInventoryItem,
  recordInventoryRestockIn,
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
  const [addInitialBatch, setAddInitialBatch] = useState(false);
  const [batchQty, setBatchQty] = useState("");
  const [batchCode, setBatchCode] = useState("");
  const [batchExpiresAt, setBatchExpiresAt] = useState("");
  const [createdItemId, setCreatedItemId] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const defaultLocIdRef = useRef<string>("");
  defaultLocIdRef.current = locations.find((l) => l.status === "active")?.id ?? "";

  useEffect(() => {
    if (!open) return;
    setValues(item ? formValuesFromItem(item) : createEmptyItemForm(defaultLocIdRef.current));
    setAddInitialBatch(false);
    setBatchQty("");
    setBatchCode("");
    setBatchExpiresAt("");
    setCreatedItemId(null);
    setErrors({});
    setSubmitError("");
    setSaving(false);
  }, [open, item?.id]);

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
    const validation = createdItemId ? {} : validateItemForm(values, mode);
    const wantsInitialBatch =
      Boolean(createdItemId) ||
      (mode === "create" && values.itemKind === "expirable_consumable" && addInitialBatch);
    if (wantsInitialBatch) {
      const parsedBatchQty = Number(batchQty.trim());
      if (!Number.isInteger(parsedBatchQty) || parsedBatchQty < 1) {
        validation.batchQty = "Indica una cantidad entera >= 1 para el lote inicial.";
      }
      if (!batchCode.trim()) {
        validation.batchCode = "Indica el código del lote inicial.";
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(batchExpiresAt.trim())) {
        validation.batchExpiresAt = "Indica la fecha de vencimiento (AAAA-MM-DD).";
      }
    }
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
      } else if (createdItemId) {
        await recordInventoryRestockIn({
          itemId: createdItemId,
          qty: Number(batchQty.trim()),
          batchCode: batchCode.trim(),
          expiresAt: batchExpiresAt.trim(),
          unitCost: values.lastUnitCost.trim() || null,
          costCurrency: values.costCurrency || null,
          reason: "Lote inicial",
        });
        setCreatedItemId(null);
        onSaved(
          `Lote inicial ${batchCode.trim()} (+${Number(batchQty.trim())}) registrado para «${values.name.trim()}».`,
        );
      } else {
        const created = await createInventoryItem({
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
        if (wantsInitialBatch) {
          setCreatedItemId(created.entityKey);
          try {
            await recordInventoryRestockIn({
              itemId: created.entityKey,
              qty: Number(batchQty.trim()),
              batchCode: batchCode.trim(),
              expiresAt: batchExpiresAt.trim(),
              unitCost: values.lastUnitCost.trim() || null,
              costCurrency: values.costCurrency || null,
              reason: "Lote inicial",
            });
            setCreatedItemId(null);
            onSaved(
              `Artículo «${values.name.trim()}» creado con lote inicial ${batchCode.trim()} (+${Number(batchQty.trim())}).`,
            );
          } catch (batchErr: unknown) {
            onSaved(`Artículo «${values.name.trim()}» creado sin lote inicial.`);
            setSubmitError(
              `El artículo se creó, pero no se pudo registrar el lote inicial: ${inventoryErrorMessage(batchErr)}. Reintenta para registrar solo el lote inicial.`,
            );
            return;
          }
        } else {
          onSaved(`Artículo «${values.name.trim()}» creado.`);
        }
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
              disabled={Boolean(createdItemId)}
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
              disabled={mode === "edit" || Boolean(createdItemId)}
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
          <div className="fields">
            <p className="small muted">
              Los lotes y fechas de vencimiento se registran al ingresar stock para descontar
              primero lo próximo a vencer (FEFO).
            </p>
            {createdItemId && (
              <p className="notice" role="status">
                El artículo ya fue guardado. Completa y reintenta únicamente el lote inicial, o cierra con Cancelar para conservarlo sin lote.
              </p>
            )}
            {mode === "create" && (
              <>
                <label className="group small">
                  <input
                    type="checkbox"
                    checked={Boolean(createdItemId) || addInitialBatch}
                    disabled={Boolean(createdItemId)}
                    onChange={(e) => setAddInitialBatch(e.target.checked)}
                  />
                  <span>Registrar lote inicial ahora</span>
                </label>
                {(Boolean(createdItemId) || addInitialBatch) && (
                  <div className="inv-three-col">
                    <div className="field">
                      <label htmlFor="inv-item-batch-qty">Cantidad inicial</label>
                      <input
                        id="inv-item-batch-qty"
                        type="number"
                        min={1}
                        step={1}
                        className="tabular-nums num"
                        value={batchQty}
                        aria-invalid={Boolean(errors.batchQty)}
                        onChange={(e) => setBatchQty(e.target.value)}
                      />
                      {errors.batchQty && (
                        <small className="field-error">{errors.batchQty}</small>
                      )}
                    </div>
                    <div className="field">
                      <label htmlFor="inv-item-batch-code">Código de lote</label>
                      <input
                        id="inv-item-batch-code"
                        value={batchCode}
                        placeholder="Ej. L-2026-01"
                        aria-invalid={Boolean(errors.batchCode)}
                        onChange={(e) => setBatchCode(e.target.value)}
                      />
                      {errors.batchCode && (
                        <small className="field-error">{errors.batchCode}</small>
                      )}
                    </div>
                    <div className="field">
                      <label htmlFor="inv-item-batch-exp">Vencimiento</label>
                      <DatePicker
                        id="inv-item-batch-exp"
                        timeZone={timeZone}
                        value={batchExpiresAt}
                        aria-invalid={Boolean(errors.batchExpiresAt)}
                        onChange={(val) => setBatchExpiresAt(val)}
                      />
                      {errors.batchExpiresAt && (
                        <small className="field-error">{errors.batchExpiresAt}</small>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        <fieldset className="settings-fieldset-root" disabled={Boolean(createdItemId)}>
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
        </fieldset>

        <div className="dialog-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving
              ? "Guardando..."
              : createdItemId
                ? "Reintentar lote inicial"
                : item
                  ? "Guardar cambios"
                  : "Crear artículo"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
