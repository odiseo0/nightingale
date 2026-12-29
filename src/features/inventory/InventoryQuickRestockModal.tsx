import { useEffect, useRef, useState, type FormEvent } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import {
  recordInventoryRestockIn,
  type CostCurrency,
  type InventoryItemView,
} from "../../shared/api/inventory";
import { validateRestockInForm } from "./inventory-helpers";
import { COST_CURRENCY_OPTIONS, inventoryErrorMessage } from "./presentation";
import Select from "../../components/primitives/Select";

interface Props {
  open: boolean;
  item: InventoryItemView | null;
  defaultQty?: string;
  timeZone?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export default function InventoryQuickRestockModal({
  open,
  item,
  defaultQty = "1",
  timeZone,
  onClose,
  onSaved,
}: Props) {
  const [qty, setQty] = useState(defaultQty);
  const [batchCode, setBatchCode] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [costCurrency, setCostCurrency] = useState<"" | CostCurrency>("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  const qtyInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || !item) return;
    setQty(defaultQty);
    setBatchCode("");
    setExpiresAt("");
    setUnitCost(item.lastUnitCost ?? "");
    setCostCurrency(item.costCurrency ?? "");
    setReason("");
    setErrors({});
    setSubmitError("");
    setSaving(false);
  }, [open, item, defaultQty]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!item) return;
    const validation = validateRestockInForm({
      itemKind: item.itemKind,
      qty,
      batchCode,
      expiresAt,
      unitCost,
      costCurrency,
    });
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }
    setSaving(true);
    setSubmitError("");
    try {
      await recordInventoryRestockIn({
        itemId: item.id,
        qty: Number(qty.trim()),
        batchCode: batchCode.trim() || null,
        expiresAt: expiresAt.trim() || null,
        unitCost: unitCost.trim() || null,
        costCurrency: costCurrency || null,
        reason: reason.trim() || null,
      });
      onSaved(`Ingreso registrado para «${item.name}» (+${Number(qty.trim())}).`);
      onClose();
    } catch (err: unknown) {
      setSubmitError(inventoryErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item ? `Ingresar stock · ${item.name}` : "Ingresar stock"}
      closedBy="closerequest"
      maxWidth={480}
      initialFocusRef={qtyInputRef}
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)} noValidate>
        {submitError && (
          <p className="notice" role="alert">
            {submitError}
          </p>
        )}

        <div className="field">
          <label htmlFor="inv-restock-qty">Cantidad a ingresar</label>
          <input
            ref={qtyInputRef}
            id="inv-restock-qty"
            type="number"
            min={1}
            step={1}
            value={qty}
            aria-invalid={Boolean(errors.qty)}
            aria-describedby={errors.qty ? "inv-restock-qty-err" : undefined}
            onChange={(e) => {
              setQty(e.target.value);
              setErrors((prev) => ({ ...prev, qty: "" }));
            }}
          />
          {errors.qty && (
            <small id="inv-restock-qty-err" className="field-error">
              {errors.qty}
            </small>
          )}
        </div>

        {item?.itemKind === "expirable_consumable" && (
          <div className="inv-two-col">
            <div className="field">
              <label htmlFor="inv-restock-batch">Código de lote</label>
              <input
                id="inv-restock-batch"
                value={batchCode}
                placeholder="Ej. L-2026-08"
                aria-invalid={Boolean(errors.batchCode)}
                aria-describedby={errors.batchCode ? "inv-restock-batch-err" : undefined}
                onChange={(e) => {
                  setBatchCode(e.target.value);
                  setErrors((prev) => ({ ...prev, batchCode: "" }));
                }}
              />
              {errors.batchCode && (
                <small id="inv-restock-batch-err" className="field-error">
                  {errors.batchCode}
                </small>
              )}
            </div>

            <div className="field">
              <label htmlFor="inv-restock-exp">Fecha de vencimiento</label>
              <DatePicker
                id="inv-restock-exp"
                timeZone={timeZone}
                value={expiresAt}
                aria-invalid={Boolean(errors.expiresAt)}
                aria-describedby={errors.expiresAt ? "inv-restock-exp-err" : undefined}
                onChange={(val) => {
                  setExpiresAt(val);
                  setErrors((prev) => ({ ...prev, expiresAt: "" }));
                }}
              />
              {errors.expiresAt && (
                <small id="inv-restock-exp-err" className="field-error">
                  {errors.expiresAt}
                </small>
              )}
            </div>
          </div>
        )}

        <div className="inv-two-col">
          <div className="field">
            <label htmlFor="inv-restock-cost">Costo unitario (opcional)</label>
            <input
              id="inv-restock-cost"
              inputMode="decimal"
              value={unitCost}
              placeholder="Ej. 8.50"
              aria-invalid={Boolean(errors.unitCost)}
              aria-describedby={errors.unitCost ? "inv-restock-cost-err" : undefined}
              onChange={(e) => setUnitCost(e.target.value)}
            />
            {errors.unitCost && (
              <small id="inv-restock-cost-err" className="field-error">
                {errors.unitCost}
              </small>
            )}
          </div>

          <div className="field">
            <label htmlFor="inv-restock-curr">Moneda</label>
            <Select
              id="inv-restock-curr"
              value={costCurrency}
              aria-invalid={Boolean(errors.costCurrency)}
              aria-describedby={errors.costCurrency ? "inv-restock-curr-err" : undefined}
              onChange={(e) => setCostCurrency(e.target.value as "" | CostCurrency)}
            >
              <option value="">Sin moneda</option>
              {COST_CURRENCY_OPTIONS.map((curr) => (
                <option key={curr} value={curr}>
                  {curr}
                </option>
              ))}
            </Select>
            {errors.costCurrency && (
              <small id="inv-restock-curr-err" className="field-error">
                {errors.costCurrency}
              </small>
            )}
          </div>
        </div>

        <div className="field">
          <label htmlFor="inv-restock-reason">Motivo o factura (opcional)</label>
          <input
            id="inv-restock-reason"
            value={reason}
            placeholder="Ej. Reposición semanal"
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Registrando..." : "Confirmar ingreso"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
