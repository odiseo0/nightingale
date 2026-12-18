import type { KeyboardEvent, RefObject } from "react";
import { visibleClinical, type DentalFindingState, type EntityView } from "../../shared/api/clinical";
import {
  DENTAL_QUADRANTS,
  effectiveOdontogramLayer,
  ODONTOGRAM_LAYER_BADGE_CODES,
  quadrantTeeth,
  type DentitionMode,
} from "./specialty-helpers";

interface ClinicalOdontogramArchGridProps {
  gridRef: RefObject<HTMLDivElement | null>;
  dentition: DentitionMode;
  filteredValidFindings: EntityView<DentalFindingState>[];
  selectedTooth: number;
  focusedTooth: number;
  affectedTeeth: number[];
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onSelectTooth: (code: number) => void;
  onFocusTooth: (code: number) => void;
  onJumpToAffectedTooth: (code: number) => void;
}

export function ClinicalOdontogramArchGrid({
  gridRef,
  dentition,
  filteredValidFindings,
  selectedTooth,
  focusedTooth,
  affectedTeeth,
  onKeyDown,
  onSelectTooth,
  onFocusTooth,
  onJumpToAffectedTooth,
}: ClinicalOdontogramArchGridProps) {
  const quadrants = DENTAL_QUADRANTS[dentition];

  return (
    <>
      <div
        ref={gridRef}
        className="chart-dental-grid"
        role="group"
        aria-label="Piezas dentales FDI"
        onKeyDown={onKeyDown}
      >
        {quadrants.map((q) => {
          const teeth = quadrantTeeth(q.quadrant, q.size, q.ascending);
          return (
            <section key={q.quadrant}>
              <h3>{q.label}</h3>
              <ol className="chart-teeth">
                {teeth.map((code) => {
                  const toothFindings = filteredValidFindings.filter(
                    (r) => visibleClinical(r)?.toothFdi === code,
                  );
                  const hasActive = toothFindings.some(
                    (r) => visibleClinical(r)?.findingStatus === "active",
                  );
                  const layerCodes = Array.from(
                    new Set(
                      toothFindings
                        .map((r) => visibleClinical(r))
                        .filter((f): f is DentalFindingState => f !== null)
                        .map((f) => ODONTOGRAM_LAYER_BADGE_CODES[effectiveOdontogramLayer(f)]),
                    ),
                  );
                  const statusText = hasActive
                    ? `Con hallazgo activo (${layerCodes.join(", ")})`
                    : toothFindings.length > 0
                      ? `Con historial resuelto (${layerCodes.join(", ")})`
                      : "Sin hallazgos registrados";
                  const isSelected = code === selectedTooth;
                  const isTabStop = code === focusedTooth;
                  return (
                    <li key={code}>
                      <button
                        type="button"
                        data-tooth-fdi={code}
                        tabIndex={isTabStop ? 0 : -1}
                        className={`btn tabular-nums${hasActive ? " chart-tooth-found" : ""}`}
                        aria-label={`Pieza ${code}. ${statusText}`}
                        aria-pressed={isSelected}
                        onFocus={() => onFocusTooth(code)}
                        onClick={() => onSelectTooth(code)}
                      >
                        <span>{code}</span>
                        {hasActive && (
                          <span className="chart-tooth-active-mark" aria-hidden="true">
                            *
                          </span>
                        )}
                        {layerCodes.length > 0 && (
                          <span className="chart-tooth-layers" aria-hidden="true">
                            {layerCodes.join("")}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>

      <p className="muted">
        Selecciona una pieza FDI (también con las teclas de flecha). El color azul y el indicador * muestran un hallazgo activo.
      </p>

      {affectedTeeth.length > 0 && (
        <div className="group" aria-label="Piezas con hallazgos activos">
          <span className="muted">Piezas activas:</span>
          {affectedTeeth.map((code) => (
            <button
              key={code}
              type="button"
              className="btn small-button"
              onClick={() => onJumpToAffectedTooth(code)}
            >
              {code}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
