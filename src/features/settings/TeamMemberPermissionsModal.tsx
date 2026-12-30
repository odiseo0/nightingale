import { useEffect, useState, type FormEvent } from "react";
import { CircleNotch } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  getMemberPermissions,
  updateMemberPermissionsBundle,
  type AccountMember,
  type BillingPermissions,
  type ClinicalDocumentPermissions,
  type ClinicalPermissions,
  type InventoryPermissions,
} from "../../shared/api/account";
import {
  clinicalErrorMessage,
  sectionLabels,
  type ClinicalSectionKey,
} from "../clinical/presentation";
import { normalizeInventoryPermissions } from "../inventory/inventory-helpers";

type ClinicalLevel = "none" | "read" | "read_write";

const CLINICAL_KEYS = Object.keys(sectionLabels) as ClinicalSectionKey[];

const LEVEL_OPTIONS: Array<{ value: ClinicalLevel; label: string }> = [
  { value: "none", label: "Sin acceso" },
  { value: "read", label: "Lectura" },
  { value: "read_write", label: "Lectura y escritura" },
];

function makeClinical(level: ClinicalLevel): ClinicalPermissions {
  return {
    clinicalProfile: level,
    conditions: level,
    allergies: level,
    encounters: level,
    notes: level,
    measurements: level,
    immunizations: level,
    antecedents: level,
    carePlans: level,
    declaredMedications: level,
    diagnosticReports: level,
    specialtyTemplates: level,
  };
}

const DEFAULT_DOCS: ClinicalDocumentPermissions = {
  clinicalDocumentsRead: "none",
  clinicalDocumentsDraft: "none",
};

const DEFAULT_INVENTORY: InventoryPermissions = {
  inventoryRead: "none",
  inventoryUse: "none",
  inventoryManage: "none",
};

const DEFAULT_BILLING: BillingPermissions = {
  billingRead: "none",
  billingCharges: "none",
  billingReview: "none",
};

const PRESETS: Array<{
  id: string;
  label: string;
  clinical: ClinicalPermissions;
  docs: ClinicalDocumentPermissions;
  inventory: InventoryPermissions;
  billing: BillingPermissions;
}> = [
  {
    id: "agenda_only",
    label: "Solo agenda y recepción",
    clinical: makeClinical("none"),
    docs: DEFAULT_DOCS,
    inventory: DEFAULT_INVENTORY,
    billing: DEFAULT_BILLING,
  },
  {
    id: "clinical_assistant",
    label: "Asistente clínica",
    clinical: {
      ...makeClinical("read_write"),
      carePlans: "read",
      specialtyTemplates: "read",
    },
    docs: {
      clinicalDocumentsRead: "granted",
      clinicalDocumentsDraft: "granted",
    },
    inventory: {
      inventoryRead: "granted",
      inventoryUse: "granted",
      inventoryManage: "none",
    },
    billing: DEFAULT_BILLING,
  },
  {
    id: "billing_inventory",
    label: "Facturación e inventario",
    clinical: makeClinical("none"),
    docs: DEFAULT_DOCS,
    inventory: {
      inventoryRead: "granted",
      inventoryUse: "granted",
      inventoryManage: "granted",
    },
    billing: {
      billingRead: "granted",
      billingCharges: "granted",
      billingReview: "granted",
    },
  },
  {
    id: "none",
    label: "Sin acceso",
    clinical: makeClinical("none"),
    docs: DEFAULT_DOCS,
    inventory: DEFAULT_INVENTORY,
    billing: DEFAULT_BILLING,
  },
];

interface SwitchRowProps {
  id: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

function PermissionSwitchRow({ id, label, checked, disabled, onChange }: SwitchRowProps) {
  return (
    <label className="settings-switch-row" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="ng-switch"
        checked={checked}
        disabled={disabled}
        aria-checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

interface Props {
  member: AccountMember | null;
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}

export default function TeamMemberPermissionsModal({
  member,
  open,
  onClose,
  onSaved,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [membershipVersion, setMembershipVersion] = useState<number>(1);
  const [clinical, setClinical] = useState<ClinicalPermissions>(() => makeClinical("none"));
  const [docs, setDocs] = useState<ClinicalDocumentPermissions>(DEFAULT_DOCS);
  const [inventory, setInventory] = useState<InventoryPermissions>(DEFAULT_INVENTORY);
  const [billing, setBilling] = useState<BillingPermissions>(DEFAULT_BILLING);
  const [bulkLevel, setBulkLevel] = useState<ClinicalLevel>("read");

  useEffect(() => {
    if (!open || !member) return;
    let cancelled = false;
    setLoading(true);
    setLoaded(false);
    setLoadError(null);
    setMembershipVersion(member.version);
    void getMemberPermissions(member.userId)
      .then((bundle) => {
        if (cancelled) return;
        setMembershipVersion(bundle.membershipVersion);
        setClinical(bundle.clinicalPermissions);
        setDocs(bundle.clinicalDocumentPermissions);
        setInventory(bundle.inventoryPermissions);
        setBilling(bundle.billingPermissions);
        setLoaded(true);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoaded(false);
        setLoadError(clinicalErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, member, reloadTick]);

  function applyPreset(presetId: string) {
    const preset = PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    setClinical({ ...preset.clinical });
    setDocs({ ...preset.docs });
    setInventory({ ...preset.inventory });
    setBilling({ ...preset.billing });
  }

  function toggleDocRead(checked: boolean) {
    setDocs((prev) => ({
      clinicalDocumentsRead: checked ? "granted" : "none",
      clinicalDocumentsDraft: checked ? prev.clinicalDocumentsDraft : "none",
    }));
  }

  function toggleDocDraft(checked: boolean) {
    setDocs((prev) => ({
      clinicalDocumentsRead: checked ? "granted" : prev.clinicalDocumentsRead,
      clinicalDocumentsDraft: checked ? "granted" : "none",
    }));
  }

  function toggleInventory(field: keyof InventoryPermissions, checked: boolean) {
    setInventory((prev) =>
      normalizeInventoryPermissions(prev, field, checked ? "granted" : "none"),
    );
  }

  function toggleBilling(field: keyof BillingPermissions, checked: boolean) {
    setBilling((prev) => {
      if (field === "billingRead") {
        return checked
          ? { ...prev, billingRead: "granted" }
          : { billingRead: "none", billingCharges: "none", billingReview: "none" };
      }
      return {
        ...prev,
        billingRead: checked ? "granted" : prev.billingRead,
        [field]: checked ? "granted" : "none",
      };
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!member || saving || loading || !loaded) return;
    setSaving(true);
    setLoadError(null);
    try {
      const result = await updateMemberPermissionsBundle({
        userId: member.userId,
        expectedMembershipVersion: membershipVersion,
        clinicalPermissions: clinical,
        clinicalDocumentPermissions: docs,
        inventoryPermissions: inventory,
        billingPermissions: billing,
      });
      if (result.status === "accepted") {
        await onSaved(`Permisos de ${member.displayName} guardados en Nightingale API.`);
        onClose();
      } else if (result.code === "NO_CHANGES") {
        await onSaved(`No había cambios pendientes para ${member.displayName}.`);
        onClose();
      } else if (result.status === "conflict") {
        const refreshed = await getMemberPermissions(member.userId).catch(() => null);
        if (refreshed) {
          setMembershipVersion(refreshed.membershipVersion);
          setClinical(refreshed.clinicalPermissions);
          setDocs(refreshed.clinicalDocumentPermissions);
          setInventory(refreshed.inventoryPermissions);
          setBilling(refreshed.billingPermissions);
        }
        setLoadError(
          "Los permisos cambiaron en otro dispositivo. Se recargó el estado actual; revisa y guarda de nuevo.",
        );
      } else {
        setLoadError(
          "El cambio de permisos requiere revisión antes de reintentar.",
        );
      }
    } catch (err: unknown) {
      setLoadError(clinicalErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open && member !== null}
      title={member ? `Permisos de ${member.displayName}` : "Permisos del miembro"}
      onClose={() => {
        if (!saving) onClose();
      }}
      maxWidth={820}
    >
      {loading ? (
        <div className="state-block" role="status" aria-live="polite">
          <CircleNotch size={24} className="spin" aria-hidden="true" />
          <p className="muted">Cargando permisos actuales…</p>
        </div>
      ) : !loaded ? (
        <div className="state-block" role="alert">
          <p>{loadError ?? "No se pudieron cargar los permisos actuales del miembro."}</p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onClose}>
              Cerrar
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setReloadTick((n) => n + 1)}
            >
              Reintentar
            </button>
          </div>
        </div>
      ) : (
        <form className="settings-form" onSubmit={(event) => void handleSubmit(event)}>
          {loadError && (
            <p className="notice notice--danger" role="alert">
              {loadError}
            </p>
          )}

          <fieldset className="settings-fieldset" disabled={saving}>
            <legend className="settings-fieldset-legend">Perfiles rápidos (aplicar al borrador)</legend>
            <div className="team-preset-row">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="btn small-button"
                  onClick={() => applyPreset(preset.id)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="settings-fieldset" disabled={saving}>
            <legend className="settings-fieldset-legend">Documentos clínicos (récipes y órdenes)</legend>
            <div className="settings-switch-grid">
              <PermissionSwitchRow
                id="perm-doc-read"
                label="Lectura de documentos clínicos"
                checked={docs.clinicalDocumentsRead === "granted"}
                onChange={toggleDocRead}
              />
              <PermissionSwitchRow
                id="perm-doc-draft"
                label="Borradores de documentos clínicos"
                checked={docs.clinicalDocumentsDraft === "granted"}
                onChange={toggleDocDraft}
              />
            </div>
            <p className="small muted">
              Emitir, sustituir, anular y otorgar accesos al paciente son exclusivos del profesional titular.
            </p>
          </fieldset>

          <fieldset className="settings-fieldset" disabled={saving}>
            <legend className="settings-fieldset-legend">Inventario del consultorio</legend>
            <div className="settings-switch-grid">
              <PermissionSwitchRow
                id="perm-inv-read"
                label="Lectura de inventario"
                checked={inventory.inventoryRead === "granted"}
                onChange={(checked) => toggleInventory("inventoryRead", checked)}
              />
              <PermissionSwitchRow
                id="perm-inv-use"
                label="Uso diario y conteo (-1)"
                checked={inventory.inventoryUse === "granted"}
                onChange={(checked) => toggleInventory("inventoryUse", checked)}
              />
              <PermissionSwitchRow
                id="perm-inv-manage"
                label="Gestión completa de inventario"
                checked={inventory.inventoryManage === "granted"}
                onChange={(checked) => toggleInventory("inventoryManage", checked)}
              />
            </div>
          </fieldset>

          <fieldset className="settings-fieldset" disabled={saving}>
            <legend className="settings-fieldset-legend">Facturación de pacientes</legend>
            <div className="settings-switch-grid">
              <PermissionSwitchRow
                id="perm-bill-read"
                label="Lectura de facturación"
                checked={billing.billingRead === "granted"}
                onChange={(checked) => toggleBilling("billingRead", checked)}
              />
              <PermissionSwitchRow
                id="perm-bill-charges"
                label="Gestión de cargos"
                checked={billing.billingCharges === "granted"}
                onChange={(checked) => toggleBilling("billingCharges", checked)}
              />
              <PermissionSwitchRow
                id="perm-bill-review"
                label="Revisión, pagos y tasas"
                checked={billing.billingReview === "granted"}
                onChange={(checked) => toggleBilling("billingReview", checked)}
              />
            </div>
          </fieldset>

          <fieldset className="settings-fieldset" disabled={saving}>
            <legend className="settings-fieldset-legend">Historia clínica por sección</legend>
            <div className="team-clinical-head">
              <div className="team-bulk-controls">
                <div className="team-level-pills" role="group" aria-label="Nivel para aplicar a todas las secciones">
                  {LEVEL_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className="team-level-pill"
                      aria-pressed={bulkLevel === opt.value}
                      onClick={() => setBulkLevel(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() => setClinical(makeClinical(bulkLevel))}
                >
                  Aplicar a las 12
                </button>
              </div>
            </div>

            <div className="team-clinical-matrix">
              {CLINICAL_KEYS.map((key) => (
                <div key={key} className="team-clinical-row">
                  <span className="team-clinical-label">{sectionLabels[key]}</span>
                  <div
                    className="team-level-pills"
                    role="group"
                    aria-label={sectionLabels[key]}
                  >
                    {LEVEL_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className="team-level-pill"
                        aria-pressed={clinical[key] === opt.value}
                        onClick={() =>
                          setClinical((prev) => ({ ...prev, [key]: opt.value }))
                        }
                      >
                        {opt.label === "Lectura y escritura" ? "Escritura" : opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </fieldset>

          <div className="dialog-actions">
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={onClose}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={saving || !loaded}
            >
              {saving ? (
                <>
                  <CircleNotch size={16} className="spin" aria-hidden="true" />
                  Guardando…
                </>
              ) : (
                "Guardar permisos"
              )}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
