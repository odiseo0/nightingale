import { useEffect, useMemo, useState } from "react";
import { Check, StackPlus } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  applyInventoryTemplate,
  listInventoryTemplates,
  type StarterTemplateItem,
  type TemplateProfile,
} from "../../shared/api/inventory";
import {
  ITEM_KIND_LABELS,
  TEMPLATE_PROFILE_META,
  inventoryErrorMessage,
} from "./presentation";

interface Props {
  open: boolean;
  onClose: () => void;
  onApplied: (message: string) => void;
}

const PROFILES: TemplateProfile[] = ["general", "pediatrics", "dentistry"];

export default function InventoryTemplatesModal({ open, onClose, onApplied }: Props) {
  const [selected, setSelected] = useState<TemplateProfile[]>(["general"]);
  const [catalog, setCatalog] = useState<StarterTemplateItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    listInventoryTemplates()
      .then((items) => {
        if (!cancelled) {
          setCatalog(items);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(inventoryErrorMessage(err));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const previewItems = useMemo(
    () => catalog.filter((item) => selected.includes(item.profile)),
    [catalog, selected],
  );

  function toggleProfile(profile: TemplateProfile) {
    setSelected((prev) =>
      prev.includes(profile) ? prev.filter((p) => p !== profile) : [...prev, profile],
    );
  }

  async function handleApply() {
    if (selected.length === 0 || saving) return;
    setSaving(true);
    setError("");
    try {
      await applyInventoryTemplate(selected);
      onApplied("Plantilla inicial cargada en el inventario.");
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
      title="Cargar plantilla inicial por especialidad"
      closedBy="closerequest"
      maxWidth={660}
    >
      <div className="fields">
        <p className="muted">
          Selecciona una o más especialidades para crear tus insumos base y ubicaciones sugeridas en
          un paso. Si ya existen artículos con el mismo código de plantilla, no se duplican.
        </p>

        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}

        <div className="inv-template-grid" role="group" aria-label="Especialidades disponibles">
          {PROFILES.map((profile) => {
            const active = selected.includes(profile);
            const meta = TEMPLATE_PROFILE_META[profile];
            const count = catalog.filter((i) => i.profile === profile).length;
            return (
              <button
                key={profile}
                type="button"
                className="inv-template-card"
                aria-pressed={active}
                onClick={() => toggleProfile(profile)}
              >
                <span className="inv-template-card-head">
                  <strong>{meta.label}</strong>
                  {active && <Check size={16} aria-hidden="true" />}
                </span>
                <span className="small muted">{meta.description}</span>
                <span className="small num">{count} artículos</span>
              </button>
            );
          })}
        </div>

        {loading ? (
          <p className="muted">Cargando vista previa...</p>
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Vista previa de plantilla">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Artículo</th>
                  <th scope="col">Naturaleza</th>
                  <th scope="col">Ubicación</th>
                  <th scope="col">Mín. / Ideal</th>
                </tr>
              </thead>
              <tbody>
                {previewItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="muted">
                      Selecciona al menos una especialidad para previsualizar.
                    </td>
                  </tr>
                ) : (
                  previewItems.map((item) => (
                    <tr key={item.templateItemCode}>
                      <th scope="row">{item.name}</th>
                      <td>{ITEM_KIND_LABELS[item.itemKind]}</td>
                      <td>{item.defaultLocationName}</td>
                      <td className="num">
                        {item.defaultMinStock} / {item.defaultParLevel}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={saving || selected.length === 0}
            onClick={() => void handleApply()}
          >
            <StackPlus size={16} aria-hidden="true" />
            <span>{saving ? "Cargando..." : `Cargar ${previewItems.length} artículos`}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
