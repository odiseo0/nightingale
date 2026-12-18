import { useEffect, useMemo, useState } from "react";
import { CaretLeft, CaretRight, Check, StackPlus } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import { getAccountView, type SpecialtyModule } from "../../shared/api/account";
import { syncNow } from "../../shared/api/identity";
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

const PAGE_SIZE = 8;

function resolveAvailableProfiles(modules: readonly SpecialtyModule[]): TemplateProfile[] {
  const out: TemplateProfile[] = ["general"];
  const active = new Set(modules);
  if (
    active.has("pediatrics") ||
    active.has("neonatology") ||
    active.has("adolescent_medicine") ||
    active.has("pediatric_dentistry")
  ) {
    out.push("pediatrics");
  }
  if (
    active.has("dentistry") ||
    active.has("orthodontics") ||
    active.has("endodontics") ||
    active.has("pediatric_dentistry")
  ) {
    out.push("dentistry");
  }
  return out;
}

function templatePageChoices(current: number, total: number): (number | "gap")[] {
  if (total <= 1) return [];
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const keep = new Set([1, current - 1, current, current + 1, total]);
  const nums = [...keep].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  for (let i = 0; i < nums.length; i += 1) {
    if (i > 0 && nums[i] - nums[i - 1] > 1) out.push("gap");
    out.push(nums[i]);
  }
  return out;
}

export default function InventoryTemplatesModal({ open, onClose, onApplied }: Props) {
  const [availableProfiles, setAvailableProfiles] = useState<TemplateProfile[]>(["general"]);
  const [selected, setSelected] = useState<TemplateProfile[]>(["general"]);
  const [catalog, setCatalog] = useState<StarterTemplateItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setPage(1);
    Promise.all([listInventoryTemplates(), getAccountView().catch(() => null)])
      .then(([items, accountScreen]) => {
        if (cancelled) return;
        const allowed = resolveAvailableProfiles(
          accountScreen?.account?.enabledSpecialtyModules ?? [],
        );
        setAvailableProfiles(allowed);
        setSelected((prev) => {
          const filtered = prev.filter((p) => allowed.includes(p));
          return filtered.length > 0 ? filtered : ["general"];
        });
        setCatalog(items);
        setLoading(false);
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
  const totalPages = Math.max(1, Math.ceil(previewItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pagedItems = useMemo(
    () => previewItems.slice(startIdx, startIdx + PAGE_SIZE),
    [previewItems, startIdx],
  );
  const pagerItems = templatePageChoices(safePage, totalPages);

  function toggleProfile(profile: TemplateProfile) {
    setPage(1);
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
      await syncNow().catch(() => {});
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
      maxWidth={780}
      footer={
        <>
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
        </>
      }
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
          {availableProfiles.map((profile) => {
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
          <>
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Vista previa de plantilla">
              <table className="data-table inv-template-table data-table--cards">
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
                    pagedItems.map((item) => (
                      <tr key={item.templateItemCode}>
                        <th scope="row">{item.name}</th>
                        <td data-label="Naturaleza">{ITEM_KIND_LABELS[item.itemKind]}</td>
                        <td data-label="Ubicación">{item.defaultLocationName}</td>
                        <td className="num" data-label="Mín. / Ideal">
                          {item.defaultMinStock} / {item.defaultParLevel}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {previewItems.length > PAGE_SIZE && (
              <div className="inv-template-pagination">
                <span className="small muted num">
                  Mostrando {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, previewItems.length)} de{" "}
                  {previewItems.length} artículos
                </span>
                <nav className="directory-pager" aria-label="Paginación de artículos de plantilla">
                  <button
                    type="button"
                    className="btn small-button"
                    disabled={safePage <= 1}
                    aria-label="Página anterior"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <CaretLeft size={14} aria-hidden="true" />
                  </button>
                  {pagerItems.map((item, idx) =>
                    item === "gap" ? (
                      <span key={`gap-${idx}`} className="pager-gap" aria-hidden="true">
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        className="btn small-button pager-page num"
                        aria-current={item === safePage ? "page" : undefined}
                        onClick={() => setPage(item)}
                      >
                        {item}
                      </button>
                    ),
                  )}
                  <button
                    type="button"
                    className="btn small-button"
                    disabled={safePage >= totalPages}
                    aria-label="Página siguiente"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    <CaretRight size={14} aria-hidden="true" />
                  </button>
                </nav>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
