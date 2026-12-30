import { useEffect, useState, type FormEvent } from "react";
import { Archive, ArrowCounterClockwise, MapPin, PencilSimple, Plus, Truck } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  createInventoryLocation,
  createInventorySupplier,
  setInventoryLocationStatus,
  setInventorySupplierStatus,
  updateInventoryLocation,
  updateInventorySupplier,
  type InventoryLocationView,
  type InventorySupplierView,
} from "../../shared/api/inventory";
import { CatalogStatusBadge } from "./InventoryStatusBadge";
import { buildSupplierPhoneFields, statusNextCatalogAction } from "./inventory-helpers";
import { inventoryErrorMessage } from "./presentation";

interface Props {
  open: boolean;
  locations: InventoryLocationView[];
  suppliers: InventorySupplierView[];
  onClose: () => void;
  onChanged: (message: string) => void;
}

type TabKey = "locations" | "suppliers";

export default function InventoryCatalogSettingsModal({
  open,
  locations,
  suppliers,
  onClose,
  onChanged,
}: Props) {
  const [tab, setTab] = useState<TabKey>("locations");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [locName, setLocName] = useState("");
  const [locDesc, setLocDesc] = useState("");

  const [editingSupId, setEditingSupId] = useState<string | null>(null);
  const [supName, setSupName] = useState("");
  const [supPhoneCode, setSupPhoneCode] = useState("");
  const [supPhone, setSupPhone] = useState("");
  const [supEmail, setSupEmail] = useState("");
  const [supNotes, setSupNotes] = useState("");

  function resetLocationForm() {
    setEditingLocId(null);
    setLocName("");
    setLocDesc("");
  }

  function resetSupplierForm() {
    setEditingSupId(null);
    setSupName("");
    setSupPhoneCode("");
    setSupPhone("");
    setSupEmail("");
    setSupNotes("");
  }

  useEffect(() => {
    if (!open) {
      resetLocationForm();
      resetSupplierForm();
      setError("");
      setTab("locations");
    }
  }, [open]);

  function startEditLocation(loc: InventoryLocationView) {
    setEditingLocId(loc.id);
    setLocName(loc.name);
    setLocDesc(loc.description ?? "");
    setError("");
  }

  function startEditSupplier(sup: InventorySupplierView) {
    setEditingSupId(sup.id);
    setSupName(sup.name);
    setSupPhoneCode(sup.phoneCode ?? "");
    setSupPhone(sup.phone ?? "");
    setSupEmail(sup.email ?? "");
    setSupNotes(sup.notes ?? "");
    setError("");
  }

  async function submitLocation(event: FormEvent) {
    event.preventDefault();
    if (!locName.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      if (editingLocId) {
        const target = locations.find((l) => l.id === editingLocId);
        if (!target) return;
        await updateInventoryLocation({
          id: target.id,
          expectedVersion: target.version,
          patch: { name: locName.trim(), description: locDesc.trim() || null },
        });
        onChanged(`Ubicación «${locName.trim()}» actualizada.`);
      } else {
        await createInventoryLocation({
          name: locName.trim(),
          description: locDesc.trim() || null,
        });
        onChanged(`Ubicación «${locName.trim()}» creada.`);
      }
      resetLocationForm();
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleLocationStatus(loc: InventoryLocationView) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = statusNextCatalogAction(loc.status);
      await setInventoryLocationStatus({
        id: loc.id,
        expectedVersion: loc.version,
        status: next,
      });
      onChanged(`Ubicación «${loc.name}» ${next === "active" ? "reactivada" : "archivada"}.`);
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitSupplier(event: FormEvent) {
    event.preventDefault();
    if (!supName.trim() || busy) return;
    const phoneCheck = buildSupplierPhoneFields(supPhoneCode, supPhone);
    if (phoneCheck.error) {
      setError(phoneCheck.error);
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (editingSupId) {
        const target = suppliers.find((s) => s.id === editingSupId);
        if (!target) return;
        await updateInventorySupplier({
          id: target.id,
          expectedVersion: target.version,
          patch: {
            name: supName.trim(),
            phoneCode: phoneCheck.phoneCode,
            phone: phoneCheck.phone,
            email: supEmail.trim() || null,
            notes: supNotes.trim() || null,
          },
        });
        onChanged(`Proveedor «${supName.trim()}» actualizado.`);
      } else {
        await createInventorySupplier({
          name: supName.trim(),
          phoneCode: phoneCheck.phoneCode,
          phone: phoneCheck.phone,
          email: supEmail.trim() || null,
          notes: supNotes.trim() || null,
        });
        onChanged(`Proveedor «${supName.trim()}» creado.`);
      }
      resetSupplierForm();
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleSupplierStatus(sup: InventorySupplierView) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = statusNextCatalogAction(sup.status);
      await setInventorySupplierStatus({
        id: sup.id,
        expectedVersion: sup.version,
        status: next,
      });
      onChanged(`Proveedor «${sup.name}» ${next === "active" ? "reactivado" : "archivado"}.`);
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ubicaciones y proveedores"
      closedBy="closerequest"
      maxWidth={680}
    >
      <div className="fields">
        <div className="agenda-views" role="tablist" aria-label="Catálogos de inventario">
          <button
            type="button"
            role="tab"
            className="record-tab"
            aria-selected={tab === "locations"}
            onClick={() => {
              setTab("locations");
              resetSupplierForm();
              setError("");
            }}
          >
            <span className="group">
              <MapPin size={16} aria-hidden="true" />
              <span>Ubicaciones (<span className="tabular-nums">{locations.length}</span>)</span>
            </span>
          </button>
          <button
            type="button"
            role="tab"
            className="record-tab"
            aria-selected={tab === "suppliers"}
            onClick={() => {
              setTab("suppliers");
              resetLocationForm();
              setError("");
            }}
          >
            <span className="group">
              <Truck size={16} aria-hidden="true" />
              <span>Proveedores (<span className="tabular-nums">{suppliers.length}</span>)</span>
            </span>
          </button>
        </div>

        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}

        {tab === "locations" ? (
          <>
            <form className="fields" onSubmit={(e) => void submitLocation(e)}>
              <div className="inv-two-col">
                <div className="field">
                  <label htmlFor="inv-loc-name">Nombre de ubicación</label>
                  <input
                    id="inv-loc-name"
                    value={locName}
                    required
                    placeholder="Ej. Consultorio 1, Depósito, Nevera"
                    onChange={(e) => setLocName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="inv-loc-desc">Descripción (opcional)</label>
                  <input
                    id="inv-loc-desc"
                    value={locDesc}
                    placeholder="Ej. Gaveta superior de insumos"
                    onChange={(e) => setLocDesc(e.target.value)}
                  />
                </div>
              </div>
              <div className="group">
                <button type="submit" className="btn btn--primary small-button" disabled={busy || !locName.trim()}>
                  <Plus size={14} aria-hidden="true" />
                  <span>{editingLocId ? "Guardar ubicación" : "Añadir ubicación"}</span>
                </button>
                {editingLocId && (
                  <button type="button" className="btn small-button" onClick={resetLocationForm}>
                    Cancelar edición
                  </button>
                )}
              </div>
            </form>

            <div className="table-scroll" tabIndex={0} role="region" aria-label="Listado de ubicaciones">
              <table className="data-table data-table--cards">
                <thead>
                  <tr>
                    <th scope="col">Ubicación</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {locations.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="muted">
                        Aún no hay ubicaciones registradas.
                      </td>
                    </tr>
                  ) : (
                    locations.map((loc) => (
                      <tr key={loc.id}>
                        <th scope="row">
                          <div>{loc.name}</div>
                          {loc.description && <div className="small muted">{loc.description}</div>}
                        </th>
                        <td data-label="Estado">
                          <CatalogStatusBadge status={loc.status} />
                        </td>
                        <td data-label="Acciones">
                          <div className="group">
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={busy}
                              onClick={() => startEditLocation(loc)}
                            >
                              <PencilSimple size={14} aria-hidden="true" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={busy}
                              onClick={() => void toggleLocationStatus(loc)}
                            >
                              {loc.status === "active" ? (
                                <>
                                  <Archive size={14} aria-hidden="true" />
                                  <span>Archivar</span>
                                </>
                              ) : (
                                <>
                                  <ArrowCounterClockwise size={14} aria-hidden="true" />
                                  <span>Reactivar</span>
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <>
            <form className="fields" onSubmit={(e) => void submitSupplier(e)}>
              <div className="inv-two-col">
                <div className="field">
                  <label htmlFor="inv-sup-name">Nombre del proveedor</label>
                  <input
                    id="inv-sup-name"
                    value={supName}
                    required
                    placeholder="Ej. Distribuidora Médica Central"
                    onChange={(e) => setSupName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="inv-sup-email">Correo (opcional)</label>
                  <input
                    id="inv-sup-email"
                    type="email"
                    value={supEmail}
                    placeholder="pedidos@proveedor.com"
                    onChange={(e) => setSupEmail(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="inv-sup-code">Código país WhatsApp</label>
                  <input
                    id="inv-sup-code"
                    value={supPhoneCode}
                    placeholder="+58"
                    onChange={(e) => setSupPhoneCode(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="inv-sup-phone">Teléfono WhatsApp</label>
                  <input
                    id="inv-sup-phone"
                    value={supPhone}
                    placeholder="4125550101"
                    onChange={(e) => setSupPhone(e.target.value)}
                  />
                </div>
                <div className="field inv-col-span">
                  <label htmlFor="inv-sup-notes">Notas (opcional)</label>
                  <input
                    id="inv-sup-notes"
                    value={supNotes}
                    placeholder="Horario de entregas o condiciones"
                    onChange={(e) => setSupNotes(e.target.value)}
                  />
                </div>
              </div>
              <div className="group">
                <button type="submit" className="btn btn--primary small-button" disabled={busy || !supName.trim()}>
                  <Plus size={14} aria-hidden="true" />
                  <span>{editingSupId ? "Guardar proveedor" : "Añadir proveedor"}</span>
                </button>
                {editingSupId && (
                  <button type="button" className="btn small-button" onClick={resetSupplierForm}>
                    Cancelar edición
                  </button>
                )}
              </div>
            </form>

            <div className="table-scroll" tabIndex={0} role="region" aria-label="Listado de proveedores">
              <table className="data-table data-table--cards">
                <thead>
                  <tr>
                    <th scope="col">Proveedor</th>
                    <th scope="col">WhatsApp</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {suppliers.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="muted">
                        Aún no hay proveedores registrados.
                      </td>
                    </tr>
                  ) : (
                    suppliers.map((sup) => {
                      const phoneText = [sup.phoneCode, sup.phone].filter(Boolean).join(" ") || "—";
                      return (
                        <tr key={sup.id}>
                          <th scope="row">
                            <div>{sup.name}</div>
                            {sup.email && <div className="small muted">{sup.email}</div>}
                          </th>
                          <td className="num" data-label="WhatsApp">{phoneText}</td>
                          <td data-label="Estado">
                            <CatalogStatusBadge status={sup.status} />
                          </td>
                          <td data-label="Acciones">
                            <div className="group">
                              <button
                                type="button"
                                className="btn small-button"
                                disabled={busy}
                                onClick={() => startEditSupplier(sup)}
                              >
                                <PencilSimple size={14} aria-hidden="true" />
                                <span>Editar</span>
                              </button>
                              <button
                                type="button"
                                className="btn small-button"
                                disabled={busy}
                                onClick={() => void toggleSupplierStatus(sup)}
                              >
                                {sup.status === "active" ? (
                                  <>
                                    <Archive size={14} aria-hidden="true" />
                                    <span>Archivar</span>
                                  </>
                                ) : (
                                  <>
                                    <ArrowCounterClockwise size={14} aria-hidden="true" />
                                    <span>Reactivar</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
}
