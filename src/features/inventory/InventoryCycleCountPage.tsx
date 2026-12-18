import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle,
  CircleNotch,
  FloppyDisk,
  Lock,
  MinusCircle,
  PlusCircle,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  getInventoryAccess,
  listInventoryItems,
  listInventoryLocations,
  submitInventoryCycleCount,
  type InventoryAccessView,
  type InventoryItemView,
  type InventoryLocationView,
} from "../../shared/api/inventory";
import {
  buildCycleCountRows,
  extractChangedCycleEntries,
  filterItemsForCycleCount,
  summarizeCycleCount,
} from "./cycle-count-helpers";
import { COUNTING_UNIT_LABELS, inventoryErrorMessage } from "./presentation";
import Select from "../../components/primitives/Select";

export default function InventoryCycleCountPage() {
  const [access, setAccess] = useState<InventoryAccessView | null>(null);
  const [items, setItems] = useState<InventoryItemView[]>([]);
  const [locations, setLocations] = useState<InventoryLocationView[]>([]);
  const [phase, setPhase] = useState<"loading" | "ready" | "denied" | "error">("loading");
  const [locationFilter, setLocationFilter] = useState("all");
  const [reason, setReason] = useState("Conteo semanal");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const generation = useRef(0);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const load = useCallback(async () => {
    const req = ++generation.current;
    try {
      const acc = await getInventoryAccess();
      if (req !== generation.current) return;
      setAccess(acc);
      if (!acc.canUse) {
        setPhase("denied");
        return;
      }
      const [allItems, locs] = await Promise.all([
        listInventoryItems(),
        listInventoryLocations(),
      ]);
      if (req !== generation.current) return;
      setItems(allItems);
      setLocations(locs);
      setPhase("ready");
    } catch {
      if (req === generation.current) setPhase("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const locationItems = useMemo(
    () => filterItemsForCycleCount(items, locationFilter),
    [items, locationFilter],
  );

  const rows = useMemo(
    () => buildCycleCountRows(locationItems, drafts),
    [locationItems, drafts],
  );

  useEffect(() => {
    inputRefs.current.length = rows.length;
  }, [rows.length]);

  const summary = useMemo(() => summarizeCycleCount(rows), [rows]);

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const nextIndex = event.shiftKey ? index - 1 : index + 1;
    const target = inputRefs.current[nextIndex];
    if (target) {
      target.focus();
      target.select();
    }
  }

  async function handleSave() {
    if (saving || summary.invalidCount > 0) return;
    const entries = extractChangedCycleEntries(rows);
    if (entries.length === 0) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await submitInventoryCycleCount({
        entries,
        reason: reason.trim() || null,
      });
      const submittedIds = new Set(entries.map((entry) => entry.itemId));
      setDrafts((prev) => {
        const next: Record<string, string> = {};
        for (const [key, val] of Object.entries(prev)) {
          if (!submittedIds.has(key)) next[key] = val;
        }
        return next;
      });
      setNotice(`Conteo guardado: ${entries.length} ${entries.length === 1 ? "artículo ajustado" : "artículos ajustados"}.`);
      await load();
    } catch (err: unknown) {
      setError(inventoryErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (phase === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Preparando conteo rápido...</p>
      </div>
    );
  }

  if (phase === "denied") {
    return (
      <div className="state-block" role="alert">
        <Lock size={24} aria-hidden="true" />
        <p>Tu cuenta no tiene permiso de uso o conteo rápido de inventario.</p>
        <Link className="btn profile-back-desktop" to="/inventario">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Volver a Inventario</span>
        </Link>
      </div>
    );
  }

  if (phase === "error" || !access) {
    return (
      <div className="state-block" role="alert">
        <p>No se pudieron cargar los artículos para el conteo.</p>
        <button type="button" className="btn" onClick={() => void load()}>
          Reintentar
        </button>
      </div>
    );
  }

  return (
    <div className="od-stack">
      <header className="page-header">
        <div>
          <h1 className="page-heading">Conteo rápido por ubicación</h1>
          <p className="muted">
            Escribe solo las cantidades que cambian y avanza con Enter o Tab. Solo los cambios se
            guardan en la bitácora.
          </p>
        </div>
        <Link className="btn profile-back-desktop" to="/inventario">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Volver al tablero</span>
        </Link>
      </header>

      {notice && (
        <p className="notice" role="status" aria-live="polite">
          {notice}
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      <section className="card inv-filters-card" aria-label="Configuración del conteo">
        <div className="inv-two-col">
          <label className="field-label">
            <span>Ubicación a contar</span>
            <Select
              className="select"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
            >
              <option value="all">Todas las ubicaciones</option>
              {locations
                .filter((l) => l.status === "active")
                .map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              <option value="none">Sin ubicación</option>
            </Select>
          </label>

          <label className="field-label">
            <span>Motivo del conteo (opcional)</span>
            <input
              type="text"
              className="input-text"
              value={reason}
              placeholder="Ej. Conteo semanal viernes"
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        </div>

        <div className="inv-filters-footer">
          <span className="small muted num">
            {summary.totalCount} artículos visibles · {summary.changedCount} con diferencia
          </span>

          <div className="group">
            {summary.touchedCount > 0 && (
              <button
                type="button"
                className="btn small-button"
                disabled={saving}
                onClick={() => setDrafts({})}
              >
                Limpiar captura
              </button>
            )}
            <button
              type="button"
              className="btn btn--primary"
              disabled={saving || summary.changedCount === 0 || summary.invalidCount > 0}
              onClick={() => void handleSave()}
            >
              <FloppyDisk size={16} aria-hidden="true" />
              <span>
                {saving ? "Guardando..." : `Guardar ajustes (${summary.changedCount})`}
              </span>
            </button>
          </div>
        </div>
      </section>

      {rows.length === 0 ? (
        <div className="state-block">
          <p>No hay artículos activos en la ubicación seleccionada.</p>
        </div>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Tabla de conteo rápido">
          <table className="data-table inv-table">
            <thead>
              <tr>
                <th scope="col">Artículo</th>
                <th scope="col">Sistema</th>
                <th scope="col">Conteo físico</th>
                <th scope="col">Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                const unitLabel = COUNTING_UNIT_LABELS[row.item.countingUnit].plural;
                return (
                  <tr key={row.item.id}>
                    <th scope="row">
                      <div>{row.item.name}</div>
                      {row.item.packSizeNote && (
                        <div className="small muted">{row.item.packSizeNote}</div>
                      )}
                    </th>
                    <td className="num" data-label="Sistema">
                      {row.item.currentQty} {unitLabel}
                    </td>
                    <td data-label="Conteo físico">
                      <input
                        ref={(el) => {
                          inputRefs.current[idx] = el;
                        }}
                        type="number"
                        min={0}
                        step={1}
                        inputMode="numeric"
                        className="input-text inv-cycle-input num"
                        autoFocus={
                          idx === 0 &&
                          typeof window !== "undefined" &&
                          !window.matchMedia("(max-width: 44rem), (pointer: coarse)").matches
                        }
                        aria-label={`Conteo físico de ${row.item.name}`}
                        aria-invalid={row.isInvalid}
                        placeholder={String(row.item.currentQty)}
                        value={drafts[row.item.id] ?? ""}
                        onKeyDown={(e) => handleInputKeyDown(e, idx)}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [row.item.id]: e.target.value,
                          }))
                        }
                      />
                    </td>
                    <td className="num" data-label="Diferencia">
                      {row.isInvalid ? (
                        <span className="badge" data-tone="red">
                          <WarningCircle size={14} aria-hidden="true" />
                          <span>{row.invalidReason ?? "Entero >= 0"}</span>
                        </span>
                      ) : !row.hasChange ? (
                        <span className="badge" data-tone="neutral">
                          <CheckCircle size={14} aria-hidden="true" />
                          <span>Sin cambio</span>
                        </span>
                      ) : row.delta > 0 ? (
                        <span className="badge" data-tone="green">
                          <PlusCircle size={14} aria-hidden="true" />
                          <span>+{row.delta}</span>
                        </span>
                      ) : (
                        <span className="badge" data-tone="amber">
                          <MinusCircle size={14} aria-hidden="true" />
                          <span>{row.delta}</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
