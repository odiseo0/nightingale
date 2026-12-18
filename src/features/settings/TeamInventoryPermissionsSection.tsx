import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  getMemberInventoryPermissions,
  setMemberInventoryPermissions,
  type AccountCommandError,
  type InventoryAccess,
  type InventoryPermissions,
} from "../../shared/api/account";
import { inventoryErrorMessage } from "../inventory/presentation";
import { normalizeInventoryPermissions } from "../inventory/inventory-helpers";
import Select from "../../components/primitives/Select";

interface Props {
  role: string;
  userId: string;
  version: number;
  onRefresh: () => Promise<void>;
  onNotice: (message: string) => void;
  onError: (message: string, operationId?: string) => void;
}

const INITIAL_INVENTORY_PERMISSIONS: InventoryPermissions = {
  inventoryRead: "none",
  inventoryUse: "none",
  inventoryManage: "none",
};

export default function TeamInventoryPermissionsSection({
  role,
  userId,
  version,
  onRefresh,
  onNotice,
  onError,
}: Props) {
  const [permissions, setPermissions] = useState<InventoryPermissions>(
    INITIAL_INVENTORY_PERMISSIONS,
  );
  const [loadedVersion, setLoadedVersion] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    const cleanId = userId.trim();
    if (role !== "owner" || !cleanId) {
      setPermissions(INITIAL_INVENTORY_PERMISSIONS);
      setLoadedVersion(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void getMemberInventoryPermissions(cleanId)
      .then((loaded) => {
        if (cancelled) return;
        setPermissions(loaded.inventoryPermissions);
        setLoadedVersion(loaded.membershipVersion);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadedVersion(null);
        onErrorRef.current(
          inventoryErrorMessage(err),
          (err as AccountCommandError | null)?.operationId,
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [role, userId, version]);

  function updatePermission(field: keyof InventoryPermissions, value: InventoryAccess) {
    setPermissions((prev) => normalizeInventoryPermissions(prev, field, value));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanId = userId.trim();
    if (role !== "owner" || !cleanId || busy || loading) return;
    setBusy(true);
    try {
      const result = await setMemberInventoryPermissions({
        userId: cleanId,
        expectedMembershipVersion: loadedVersion ?? version,
        inventoryPermissions: permissions,
      });
      if (result.status === "accepted") {
        const refreshed = await getMemberInventoryPermissions(cleanId).catch(() => null);
        if (refreshed) {
          setPermissions(refreshed.inventoryPermissions);
          setLoadedVersion(refreshed.membershipVersion);
        }
        onNotice("Permisos de inventario aceptados por Nightingale API.");
        await onRefresh();
      } else {
        onError("El cambio de permisos de inventario requiere revisión antes de reintentar.", result.operationId);
      }
    } catch (err: unknown) {
      onError(
        inventoryErrorMessage(err),
        (err as AccountCommandError | null)?.operationId,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="settings-panel settings-form"
      onSubmit={(e) => void handleSubmit(e)}
    >
      <div className="settings-block-head">
        <div className="settings-block-head-copy">
          <h2>Inventario del consultorio</h2>
          <p>
            Permisos online independientes de la historia clínica y la facturación. Conceder gestión
            habilita también uso y lectura; retirar lectura revoca los tres niveles.
          </p>
        </div>
      </div>

      <div className="settings-grid-3">
        <div className="field">
          <label htmlFor="team-inv-read">Lectura de inventario</label>
          <Select
            id="team-inv-read"
            value={permissions.inventoryRead}
            disabled={role !== "owner"}
            onChange={(e) => updatePermission("inventoryRead", e.target.value as InventoryAccess)}
          >
            <option value="none">Sin acceso</option>
            <option value="granted">Permitido</option>
          </Select>
        </div>

        <div className="field">
          <label htmlFor="team-inv-use">Uso diario y conteo (-1)</label>
          <Select
            id="team-inv-use"
            value={permissions.inventoryUse}
            disabled={role !== "owner"}
            onChange={(e) => updatePermission("inventoryUse", e.target.value as InventoryAccess)}
          >
            <option value="none">Sin acceso</option>
            <option value="granted">Permitido</option>
          </Select>
        </div>

        <div className="field">
          <label htmlFor="team-inv-manage">Gestión completa</label>
          <Select
            id="team-inv-manage"
            value={permissions.inventoryManage}
            disabled={role !== "owner"}
            onChange={(e) => updatePermission("inventoryManage", e.target.value as InventoryAccess)}
          >
            <option value="none">Sin acceso</option>
            <option value="granted">Permitido</option>
          </Select>
        </div>
      </div>

      <div className="settings-form-footer">
        <p className="muted">Se aplica al miembro seleccionado arriba.</p>
        <button
          className="btn btn--primary"
          disabled={role !== "owner" || busy || loading || !userId.trim()}
          type="submit"
        >
          {busy ? "Guardando..." : loading ? "Cargando permisos..." : "Guardar permisos de inventario"}
        </button>
      </div>
    </form>
  );
}
