import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  getMemberBillingPermissions,
  setMemberBillingPermissions,
  type AccountCommandError,
  type BillingAccess,
  type BillingPermissions,
} from "../../shared/api/account";
import { billingErrorMessage } from "../billing/presentation";
import Select from "../../components/primitives/Select";

interface Props {
  role: string;
  userId: string;
  version: number;
  onRefresh: () => Promise<void>;
  onVersionSynced?: (nextVersion: number) => void;
  onNotice: (message: string) => void;
  onError: (message: string, operationId?: string) => void;
}

const INITIAL_BILLING_PERMISSIONS: BillingPermissions = {
  billingRead: "none",
  billingCharges: "none",
  billingReview: "none",
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function TeamBillingPermissionsSection({
  role,
  userId,
  version,
  onRefresh,
  onVersionSynced,
  onNotice,
  onError,
}: Props) {
  const [permissions, setPermissions] = useState<BillingPermissions>(
    INITIAL_BILLING_PERMISSIONS,
  );
  const [loadedVersion, setLoadedVersion] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const skipNextFetchVersionRef = useRef<{ userId: string; version: number } | null>(null);

  useEffect(() => {
    const cleanId = userId.trim();
    if (role !== "owner" || !cleanId || !UUID_PATTERN.test(cleanId)) {
      setPermissions(INITIAL_BILLING_PERMISSIONS);
      setLoadedVersion(null);
      return;
    }
    if (
      skipNextFetchVersionRef.current?.userId === cleanId &&
      skipNextFetchVersionRef.current.version === version
    ) {
      skipNextFetchVersionRef.current = null;
      return;
    }
    let cancelled = false;
    setLoading(true);
    void getMemberBillingPermissions(cleanId)
      .then((loaded) => {
        if (cancelled) return;
        setPermissions(loaded.billingPermissions);
        setLoadedVersion(loaded.membershipVersion);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadedVersion(null);
        onErrorRef.current(
          billingErrorMessage(err),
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

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanId = userId.trim();
    if (role !== "owner" || !cleanId || busy || loading) return;
    setBusy(true);
    try {
      const result = await setMemberBillingPermissions({
        userId: cleanId,
        expectedMembershipVersion: loadedVersion ?? version,
        billingPermissions: permissions,
      });
      if (result.status === "accepted") {
        const refreshed = await getMemberBillingPermissions(cleanId).catch(() => null);
        if (refreshed) {
          skipNextFetchVersionRef.current = {
            userId: cleanId,
            version: refreshed.membershipVersion,
          };
          setPermissions(refreshed.billingPermissions);
          setLoadedVersion(refreshed.membershipVersion);
          onVersionSynced?.(refreshed.membershipVersion);
        }
        onNotice("Permisos de facturación actualizados en Nightingale API.");
        await onRefresh();
      } else if (result.code === "NO_CHANGES") {
        onNotice("Los permisos de facturación no tenían cambios por guardar.");
      } else {
        onError(
          "El cambio de permisos de facturación requiere revisión antes de reintentar.",
          result.operationId,
        );
      }
    } catch (err: unknown) {
      onError(
        billingErrorMessage(err),
        (err as AccountCommandError | null)?.operationId,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="settings-panel settings-form" onSubmit={(e) => void handleSubmit(e)}>
      <div className="settings-block-head">
        <div className="settings-block-head-copy">
          <h2>Facturación de pacientes</h2>
          <p>
            Permisos financieros independientes de la historia clínica y del inventario. Todo
            asistente inicia sin acceso hasta que el titular lo autorice expresamente.
          </p>
        </div>
      </div>

      <div className="settings-grid-3">
        <div className="field">
          <label htmlFor="team-billing-read">Lectura de facturación</label>
          <Select
            id="team-billing-read"
            value={permissions.billingRead}
            disabled={role !== "owner" || loading}
            onChange={(e) =>
              setPermissions((prev) => ({
                ...prev,
                billingRead: e.target.value as BillingAccess,
              }))
            }
          >
            <option value="none">Sin acceso</option>
            <option value="granted">Permitido</option>
          </Select>
        </div>

        <div className="field">
          <label htmlFor="team-billing-charges">Gestión de cargos</label>
          <Select
            id="team-billing-charges"
            value={permissions.billingCharges}
            disabled={role !== "owner" || loading}
            onChange={(e) =>
              setPermissions((prev) => ({
                ...prev,
                billingCharges: e.target.value as BillingAccess,
              }))
            }
          >
            <option value="none">Sin acceso</option>
            <option value="granted">Permitido</option>
          </Select>
        </div>

        <div className="field">
          <label htmlFor="team-billing-review">Revisión, pagos y tasas</label>
          <Select
            id="team-billing-review"
            value={permissions.billingReview}
            disabled={role !== "owner" || loading}
            onChange={(e) =>
              setPermissions((prev) => ({
                ...prev,
                billingReview: e.target.value as BillingAccess,
              }))
            }
          >
            <option value="none">Sin acceso</option>
            <option value="granted">Permitido</option>
          </Select>
        </div>
      </div>

      <div className="settings-form-footer">
        <p className="muted">Se aplica al miembro seleccionado arriba. Requiere conexión.</p>
        <button
          className="btn btn--primary"
          disabled={role !== "owner" || busy || loading || !userId.trim()}
          type="submit"
        >
          {busy
            ? "Guardando..."
            : loading
              ? "Cargando permisos..."
              : "Guardar permisos de facturación"}
        </button>
      </div>
    </form>
  );
}
