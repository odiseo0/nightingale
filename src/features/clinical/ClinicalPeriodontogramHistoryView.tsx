import type { RefObject } from "react";
import { ArrowsLeftRight, CircleNotch } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import type {
  DentalPeriodontalChartState,
  DentalPeriodontalComparison,
  EntityView,
} from "../../shared/api/clinical";
import { formatClinicalKnownDate } from "./record-helpers";
import { PERIODONTAL_SITE_ORDER } from "./specialty-helpers";

interface ChartEntry {
  row: EntityView<DentalPeriodontalChartState>;
  state: DentalPeriodontalChartState;
}

interface ClinicalPeriodontogramHistoryViewProps {
  panelId: string;
  zone: string;
  writable: boolean;
  validCharts: ChartEntry[];
  selectedEntry: ChartEntry | null;
  onSelectChartId: (id: string) => void;
  onEditSession: (entry: ChartEntry) => void;

  invalidatingId: string | null;
  invalidating: boolean;
  invalidateReason: string;
  invalidateModalError: string | null;
  invalidateReasonRef: RefObject<HTMLTextAreaElement | null>;
  cancelInvalidateBtnRef: RefObject<HTMLButtonElement | null>;
  onOpenInvalidate: (chartId: string) => void;
  onCloseInvalidate: () => void;
  onChangeInvalidateReason: (reason: string) => void;
  onConfirmInvalidate: (entry: ChartEntry) => Promise<void>;

  baselineId: string;
  currentCompareId: string;
  comparison: DentalPeriodontalComparison | null;
  compareError: string | null;
  comparing?: boolean;
  onChangeBaselineId: (id: string) => void;
  onChangeCurrentCompareId: (id: string) => void;
  onCompare: () => void;
}

export function ClinicalPeriodontogramHistoryView({
  panelId,
  zone,
  writable,
  validCharts,
  selectedEntry,
  onSelectChartId,
  onEditSession,
  invalidatingId,
  invalidating,
  invalidateReason,
  invalidateModalError,
  invalidateReasonRef,
  cancelInvalidateBtnRef,
  onOpenInvalidate,
  onCloseInvalidate,
  onChangeInvalidateReason,
  onConfirmInvalidate,
  baselineId,
  currentCompareId,
  comparison,
  compareError,
  comparing = false,
  onChangeBaselineId,
  onChangeCurrentCompareId,
  onCompare,
}: ClinicalPeriodontogramHistoryViewProps) {
  return (
    <>
      <div className="perio-sessions-bar">
        <div className="clinical-filter" role="group" aria-label="Sesiones periodontales">
          {validCharts.map(({ state }) => (
            <button
              key={state.chartId}
              type="button"
              className="btn small-button tabular-nums"
              aria-pressed={selectedEntry?.state.chartId === state.chartId}
              onClick={() => onSelectChartId(state.chartId)}
            >
              {formatClinicalKnownDate(state.chartedAt, zone)}
            </button>
          ))}
        </div>
        {writable && selectedEntry && (
          <div className="group">
            <button
              type="button"
              className="btn small-button"
              onClick={() => onEditSession(selectedEntry)}
            >
              Editar sesión
            </button>
            <button
              type="button"
              className="btn small-button"
              onClick={() => onOpenInvalidate(selectedEntry.state.chartId)}
            >
              Anular
            </button>
          </div>
        )}
      </div>

      <Modal
        open={Boolean(selectedEntry && invalidatingId === selectedEntry.state.chartId)}
        title="Anular periodontograma"
        onClose={() => {
          if (!invalidating) onCloseInvalidate();
        }}
        alert
        initialFocusRef={cancelInvalidateBtnRef}
        maxWidth={500}
      >
        <p className="small muted">
          Esta acción es irreversible: el periodontograma quedará anulado por error sin
          eliminarse del historial de auditoría.
        </p>
        <form
          className="clinical-editor-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (selectedEntry) void onConfirmInvalidate(selectedEntry);
          }}
          noValidate
        >
          {invalidateModalError && (
            <p className="field-error small" role="alert">
              {invalidateModalError}
            </p>
          )}
          <div className="field">
            <label htmlFor={`${panelId}-inv-reason`}>
              Motivo de anulación <span aria-hidden="true">*</span>
            </label>
            <textarea
              ref={invalidateReasonRef}
              id={`${panelId}-inv-reason`}
              name="correctionReason"
              rows={3}
              required
              aria-invalid={Boolean(invalidateModalError)}
              value={invalidateReason}
              onChange={(e) => onChangeInvalidateReason(e.target.value)}
              placeholder="Explique el motivo"
            />
          </div>
          <div className="dialog-actions">
            <button
              ref={cancelInvalidateBtnRef}
              type="button"
              className="btn"
              disabled={invalidating}
              onClick={onCloseInvalidate}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--danger" disabled={invalidating}>
              {invalidating ? "Anulando..." : "Anular por error"}
            </button>
          </div>
        </form>
      </Modal>

      {selectedEntry && (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby={`${panelId}-view-caption`}
          className="perio-table-wrapper"
        >
          <table className="perio-table">
            <caption id={`${panelId}-view-caption`} className="sr-only">
              Detalle del periodontograma seleccionado
            </caption>
            <thead>
              <tr>
                <th scope="col">Pieza FDI</th>
                <th scope="col">Detalles</th>
                {PERIODONTAL_SITE_ORDER.map((code) => (
                  <th key={code} scope="col">
                    {code}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {selectedEntry.state.teeth.map((tooth) => (
                <tr key={tooth.toothFdi} className={tooth.isMissing ? "perio-row-missing" : ""}>
                  <th scope="row" className="tabular-nums">
                    {tooth.toothFdi}
                  </th>
                  <td className="tabular-nums" data-label="Estado y movilidad">
                    {tooth.isMissing
                      ? "Ausente"
                      : [
                          tooth.isImplant ? "Implante" : "Natural",
                          tooth.mobilityGrade !== null ? `Mov ${tooth.mobilityGrade}` : null,
                          tooth.furcationGrade !== null ? `Furca ${tooth.furcationGrade}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                  </td>
                  {tooth.isMissing ? (
                    <td colSpan={6} className="perio-missing-cell muted">
                      Pieza ausente
                    </td>
                  ) : (
                    PERIODONTAL_SITE_ORDER.map((code) => {
                      const s = tooth.sites.find((x) => x.siteCode === code);
                      if (!s) return <td key={code} data-site={code}>—</td>;
                      const signs: Array<{ label: string; tone: string }> = [
                        ...(s.bleedingOnProbing ? [{ label: "BOP", tone: "red" }] : []),
                        ...(s.suppuration ? [{ label: "Sup", tone: "amber" }] : []),
                        ...(s.plaque ? [{ label: "Pla", tone: "neutral" }] : []),
                      ];
                      return (
                        <td
                          key={code}
                          data-site={code}
                          className={
                            s.isActivePocket
                              ? "perio-cell perio-cell-pocket tabular-nums"
                              : "perio-cell tabular-nums"
                          }
                        >
                          <div className="perio-cell-body perio-cell-body--readonly">
                            <div>
                              PS {s.probingDepthMm} · MG {s.gingivalMarginMm}
                            </div>
                            <div className="perio-cell-meta">
                              <span>NIC {s.nicMm} mm</span>
                              {s.isActivePocket && (
                                <span className="badge" data-tone="amber">
                                  Bolsa
                                </span>
                              )}
                            </div>
                            <div className="perio-readonly-signs">
                              {signs.length > 0 ? (
                                signs.map((sign) => (
                                  <span
                                    key={sign.label}
                                    className="badge"
                                    data-tone={sign.tone}
                                  >
                                    {sign.label}
                                  </span>
                                ))
                              ) : (
                                <span className="muted">Sin signos</span>
                              )}
                            </div>
                          </div>
                        </td>
                      );
                    })
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {validCharts.length >= 2 && (
        <section className="care-block" aria-labelledby={`${panelId}-cmp-title`}>
          <div className="clinical-history-head">
            <h4 id={`${panelId}-cmp-title`}>Comparativa longitudinal</h4>
            <button
              type="button"
              className="btn small-button"
              disabled={comparing}
              onClick={onCompare}
            >
              {comparing ? (
                <CircleNotch size={16} className="spin" aria-hidden="true" />
              ) : (
                <ArrowsLeftRight size={16} aria-hidden="true" />
              )}
              {comparing ? "Comparando…" : "Comparar sesiones"}
            </button>
          </div>
          <div className="clinical-editor-grid">
            <div className="field">
              <label htmlFor={`${panelId}-baseline`}>Sesión base</label>
              <Select
                id={`${panelId}-baseline`}
                value={baselineId}
                onChange={(e) => onChangeBaselineId(e.target.value)}
              >
                {validCharts.map(({ state }) => (
                  <option key={state.chartId} value={state.chartId}>
                    {formatClinicalKnownDate(state.chartedAt, zone)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="field">
              <label htmlFor={`${panelId}-current`}>Sesión actual</label>
              <Select
                id={`${panelId}-current`}
                value={currentCompareId}
                onChange={(e) => onChangeCurrentCompareId(e.target.value)}
              >
                {validCharts.map(({ state }) => (
                  <option key={state.chartId} value={state.chartId}>
                    {formatClinicalKnownDate(state.chartedAt, zone)}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          {compareError && (
            <p className="notice" role="alert">
              {compareError}
            </p>
          )}
          {comparison && (
            <div className="perio-comparison-result tabular-nums">
              <p>
                Δ % BOP: <strong>{comparison.bopPercentDelta}%</strong> · Δ Bolsas ≥ 4 mm:{" "}
                <strong>{comparison.pocketsGe4MmDelta}</strong> · Piezas comparadas:{" "}
                <strong>{comparison.teeth.length}</strong>
              </p>
            </div>
          )}
        </section>
      )}
    </>
  );
}
