import { useEffect, useState, type FormEvent } from "react";
import Modal from "../../components/primitives/Modal";
import {
  recordInventoryWaste,
  type InventoryBatchView,
  type InventoryItemView,
} from "../../shared/api/inventory";
import { formatDisplayDate } from "../../shared/ui/format";
import { isCanonicalUuidV7, sortBatchesFefo } from "./inventory-helpers";
import { inventoryErrorMessage } from "./presentation";
import Select from "../../components/primitives/Select";

interface Props {
  open: boolean;
  item: InventoryItemView | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export default function InventoryWasteModal({ open, item, onClose, onSaved }: Props) {
  const [kind, setKind] = useState<"waste_expired" | "waste_damaged">("waste_damaged");
  const [qty, setQty] = useState("1");
  const [batchId, setBatchId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const usableBatches: InventoryBatchView[] = item
    ? sortBatchesFefo(item.batches).filter((b) => b.qtyRemaining > 0 && isCanonicalUuidV7(b.id))
    : [];

  useEffect(() => {
    if (!open || !item) return;
    setKind(item.itemKind === "expirable_consumable" ? "waste_expired" : "waste_damaged");
    setQty("1");
    setBatchId(usableBatches[0]?.id ?? "");
    setReason("");
    setError("");
    setSaving(false);
  }, [open, item]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!item || saving) return;
    const parsedQty = Number(qty.trim());
    if (!Number.isInteger(parsedQty) || parsedQty < 1) {
      setError("La cantidad de merma debe ser un entero mayor o igual a 1.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await recordInventoryWaste({
        itemId: item.id,
        kind,
        qty: parsedQty,
        batchId: item.itemKind === "expirable_consumable" && batchId ? batchId : null,
        reason: reason.trim() || null,
      });
      onSaved(`Merma registrada (-${parsedQty}) para «${item.name}».`);
      onClose();
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item ? `Registrar merma · ${item.name}` : "Registrar merma"}
      closedBy="closerequest"
      maxWidth={480}
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}

        <div className="field">
          <label htmlFor="inv-waste-kind">Tipo de merma</label>
          <Select
            id="inv-waste-kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as "waste_expired" | "waste_damaged")}
          >
            <option value="waste_expired">Vencido</option>
            <option value="waste_damaged">Dañado o contaminado</option>
          </Select>
        </div>

        {item?.itemKind === "expirable_consumable" && usableBatches.length > 0 && (
          <div className="field">
            <label htmlFor="inv-waste-batch">Lote afectado</label>
            <Select
              id="inv-waste-batch"
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
            >
              {usableBatches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.batchCode} · vence {formatDisplayDate(b.expiresAt) || b.expiresAt} ({b.qtyRemaining} disp.)
                </option>
              ))}
            </Select>
          </div>
        )}

        <div className="field">
          <label htmlFor="inv-waste-qty">Cantidad</label>
          <input
            id="inv-waste-qty"
            type="number"
            min={1}
            step={1}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="inv-waste-reason">Observación (opcional)</label>
          <input
            id="inv-waste-reason"
            value={reason}
            placeholder="Ej. Empaque abierto accidentalmente"
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--danger" disabled={saving}>
            {saving ? "Registrando..." : "Confirmar merma"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
