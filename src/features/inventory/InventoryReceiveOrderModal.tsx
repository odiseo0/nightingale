import { useEffect, useState, type FormEvent } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import {
  receiveInventoryRestockOrder,
  type CostCurrency,
  type InventoryItemView,
  type RestockOrderView,
} from "../../shared/api/inventory";
import { COST_CURRENCY_OPTIONS, inventoryErrorMessage } from "./presentation";
import {
  createReceiveDrafts,
  validateReceiveOrderDrafts,
  type ReceiveLineDraft,
} from "./restock-helpers";
import Select from "../../components/primitives/Select";

interface Props {
  open: boolean;
  order: RestockOrderView | null;
  items: InventoryItemView[];
  timeZone?: string;
  onClose: () => void;
  onReceived: (message: string) => void;
}

export default function InventoryReceiveOrderModal({
  open,
  order,
  items,
  timeZone,
  onClose,
  onReceived,
}: Props) {
  const [drafts, setDrafts] = useState<ReceiveLineDraft[]>([]);
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !order) return;
    setDrafts(createReceiveDrafts(order, items));
    setNotes(order.notes ?? "");
    setErrors({});
    setSubmitError("");
    setSaving(false);
  }, [open, order, items]);

  function updateDraft(itemId: string, patch: Partial<ReceiveLineDraft>) {
    setDrafts((prev) => prev.map((d) => (d.itemId === itemId ? { ...d, ...patch } : d)));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!order || saving) return;
    const validation = validateReceiveOrderDrafts(drafts);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }
    setSaving(true);
    setSubmitError("");
    try {
      await receiveInventoryRestockOrder({
        orderId: order.id,
        expectedVersion: order.version,
        notes: notes.trim() || null,
        lines: drafts.map((d) => ({
          itemId: d.itemId,
          receivedQty: Number(d.receivedQty.trim()),
          batchCode: d.batchCode.trim() || null,
          expiresAt: d.expiresAt.trim() || null,
          unitCost: d.unitCost.trim() || null,
          costCurrency: d.costCurrency || null,
        })),
      });
      onReceived("Pedido recibido e integrado al stock del consultorio.");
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
      title="Recibir pedido en un paso"
      closedBy="closerequest"
      maxWidth={740}
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)} noValidate>
        {submitError && (
          <p className="notice" role="alert">
            {submitError}
          </p>
        )}
        {errors._form && (
          <p className="notice" role="alert">
            {errors._form}
          </p>
        )}

        <div className="fields">
          {drafts.map((line) => {
            const qtyErr = errors[`${line.itemId}:qty`];
            const batchErr = errors[`${line.itemId}:batch`];
            const expErr = errors[`${line.itemId}:expiry`];
            const costErr = errors[`${line.itemId}:cost`];
            const currErr = errors[`${line.itemId}:currency`];
            return (
              <fieldset key={line.itemId} className="card inv-receive-line">
                <legend className="inv-receive-legend">
                  {line.itemName} (solicitado: {line.requestedQty})
                </legend>
                <div className="inv-three-col">
                  <div className="field">
                    <label htmlFor={`rec-qty-${line.itemId}`}>Cantidad recibida</label>
                    <input
                      id={`rec-qty-${line.itemId}`}
                      type="number"
                      min={0}
                      step={1}
                      value={line.receivedQty}
                      aria-invalid={Boolean(qtyErr)}
                      onChange={(e) => updateDraft(line.itemId, { receivedQty: e.target.value })}
                    />
                    {qtyErr && <small className="field-error">{qtyErr}</small>}
                  </div>

                  <div className="field">
                    <label htmlFor={`rec-cost-${line.itemId}`}>Costo unitario (opc.)</label>
                    <input
                      id={`rec-cost-${line.itemId}`}
                      inputMode="decimal"
                      placeholder="Ej. 10.00"
                      value={line.unitCost}
                      aria-invalid={Boolean(costErr)}
                      onChange={(e) => updateDraft(line.itemId, { unitCost: e.target.value })}
                    />
                    {costErr && <small className="field-error">{costErr}</small>}
                  </div>

                  <div className="field">
                    <label htmlFor={`rec-curr-${line.itemId}`}>Moneda</label>
                    <Select
                      id={`rec-curr-${line.itemId}`}
                      value={line.costCurrency}
                      aria-invalid={Boolean(currErr)}
                      onChange={(e) =>
                        updateDraft(line.itemId, { costCurrency: e.target.value as "" | CostCurrency })
                      }
                    >
                      <option value="">Sin moneda</option>
                      {COST_CURRENCY_OPTIONS.map((curr) => (
                        <option key={curr} value={curr}>
                          {curr}
                        </option>
                      ))}
                    </Select>
                    {currErr && <small className="field-error">{currErr}</small>}
                  </div>
                </div>

                {line.itemKind === "expirable_consumable" && (
                  <div className="inv-two-col">
                    <div className="field">
                      <label htmlFor={`rec-batch-${line.itemId}`}>Código de lote</label>
                      <input
                        id={`rec-batch-${line.itemId}`}
                        placeholder="Ej. L-2026-12"
                        value={line.batchCode}
                        aria-invalid={Boolean(batchErr)}
                        onChange={(e) => updateDraft(line.itemId, { batchCode: e.target.value })}
                      />
                      {batchErr && <small className="field-error">{batchErr}</small>}
                    </div>

                    <div className="field">
                      <label htmlFor={`rec-exp-${line.itemId}`}>Fecha de vencimiento</label>
                      <DatePicker
                        id={`rec-exp-${line.itemId}`}
                        timeZone={timeZone}
                        value={line.expiresAt}
                        aria-invalid={Boolean(expErr)}
                        onChange={(val) => updateDraft(line.itemId, { expiresAt: val })}
                      />
                      {expErr && <small className="field-error">{expErr}</small>}
                    </div>
                  </div>
                )}
              </fieldset>
            );
          })}
        </div>

        <div className="field">
          <label htmlFor="inv-receive-notes">Observaciones / factura (opcional)</label>
          <input
            id="inv-receive-notes"
            value={notes}
            placeholder="Ej. Factura #1042 completa"
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Registrando..." : "Confirmar recepción"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
