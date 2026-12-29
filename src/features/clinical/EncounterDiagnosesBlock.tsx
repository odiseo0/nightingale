import { useId, useRef, useState } from "react";
import { ArrowUpRight, Plus, Trash } from "@phosphor-icons/react";
import Icd10Picker from "../../components/clinical/Icd10Picker";
import {
  clearIcd10Selection,
  type Icd10Selection,
} from "../../components/clinical/icd10-picker-helpers";
import Select from "../../components/primitives/Select";
import {
  addEncounterDiagnosis,
  createCondition,
  invalidateEncounterDiagnosis,
  listConditions,
  updateEncounterDiagnosis,
  visibleClinical,
  type ConditionState,
  type DiagnosisRole,
  type EncounterDiagnosisState,
  type EntityView,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical } from "./record-helpers";

interface EncounterDiagnosesBlockProps {
  patientId: string;
  encounterId: string | null;
  diagnoses: EntityView<EncounterDiagnosisState>[];
  conditions: EntityView<ConditionState>[];
  canWriteConditions?: boolean;
  disabled?: boolean;
  onEnsureEncounterSaved: () => Promise<string | null>;
  onChanged: (encounterId?: string) => Promise<void>;
}

/**
 * T06 · Diagnósticos de la consulta (`encounter_diagnoses`) con CIE-10 o texto
 * libre y promoción opcional a la lista longitudinal de `conditions`.
 */
export default function EncounterDiagnosesBlock({
  patientId,
  encounterId,
  diagnoses,
  conditions,
  canWriteConditions = false,
  disabled = false,
  onEnsureEncounterSaved,
  onChanged,
}: EncounterDiagnosesBlockProps) {
  const baseId = useId();
  const [selection, setSelection] = useState<Icd10Selection>(clearIcd10Selection());
  const [role, setRole] = useState<DiagnosisRole>("primary");
  const [promote, setPromote] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const visibleDiagnoses = diagnoses
    .map((row) => ({ row, state: visibleClinical(row) }))
    .filter(
      (entry): entry is { row: EntityView<EncounterDiagnosisState>; state: EncounterDiagnosisState } =>
        entry.state !== null && entry.state.recordStatus === "valid",
    );

  const activeConditions = conditions
    .map((row) => visibleClinical(row))
    .filter(
      (c): c is ConditionState =>
        c !== null && c.verificationStatus !== "entered-in-error" && c.clinicalStatus === "active",
    );

  function findMatchingCondition(icd10Code: string | null, label: string): ConditionState | undefined {
    const normLabel = label.trim().toLowerCase();
    return activeConditions.find((c) => {
      if (icd10Code && c.icd10Code && c.icd10Code.toUpperCase() === icd10Code.toUpperCase()) {
        return true;
      }
      return c.name.trim().toLowerCase() === normLabel;
    });
  }

  async function handleAdd(overrideSelection?: Icd10Selection) {
    if (busyRef.current) return;
    const activeSel = overrideSelection ?? selection;
    const cleanLabel = activeSel.label.trim();
    if (!cleanLabel) {
      setError("Escribe un diagnóstico o selecciona un código CIE-10.");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    let createdCondition = false;
    let targetEncounterId: string | null = encounterId;
    try {
      targetEncounterId = encounterId ?? (await onEnsureEncounterSaved());
      if (!targetEncounterId) {
        setError("Guarda primero la consulta para asociar diagnósticos.");
        return;
      }
      let linkedConditionId: string | null =
        findMatchingCondition(activeSel.icd10Code, cleanLabel)?.conditionId ?? null;
      if (promote && canWriteConditions && !linkedConditionId) {
        const outcome = await createCondition({
          patientId,
          name: cleanLabel,
          clinicalStatus: "active",
          verificationStatus: "provisional",
          sourceType: "professional",
          onsetDate: null,
          abatementDate: null,
          icd10Code: activeSel.icd10Code,
          icd10Display: activeSel.icd10Display,
        });
        createdCondition = true;
        if (typeof outcome === "object" && "saved" in outcome) {
          const refreshed = (await listConditions(patientId)) as EntityView<ConditionState>[];
          const created = refreshed.find(
            (r) => r.provisional?.operationId === outcome.saved.operationId,
          );
          linkedConditionId = created ? visibleClinical(created)?.conditionId ?? null : null;
        }
      }
      await addEncounterDiagnosis({
        patientId,
        encounterId: targetEncounterId,
        conditionId: linkedConditionId,
        icd10Code: activeSel.icd10Code,
        icd10Display: activeSel.icd10Display,
        label: cleanLabel,
        diagnosisRole: role,
      });
      setSelection(clearIcd10Selection());
      setPromote(false);
      setNotice("Diagnóstico añadido.");
      await onChanged(targetEncounterId);
    } catch (err: unknown) {
      if (createdCondition) {
        await onChanged(targetEncounterId ?? undefined).catch(() => {});
      }
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handlePromoteExisting(
    row: EntityView<EncounterDiagnosisState>,
    dx: EncounterDiagnosisState,
  ) {
    if (!canWriteConditions || busyRef.current) return;
    const base = baseOfClinical(row);
    const existing = findMatchingCondition(dx.icd10Code, dx.label);
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    let createdCondition = false;
    try {
      let targetConditionId: string | null = existing?.conditionId ?? null;
      if (!targetConditionId) {
        const outcome = await createCondition({
          patientId,
          name: dx.label,
          clinicalStatus: "active",
          verificationStatus: "provisional",
          sourceType: "professional",
          onsetDate: null,
          abatementDate: null,
          icd10Code: dx.icd10Code,
          icd10Display: dx.icd10Display,
        });
        createdCondition = true;
        if (typeof outcome === "object" && "saved" in outcome) {
          const refreshed = (await listConditions(patientId)) as EntityView<ConditionState>[];
          const created = refreshed.find(
            (r) => r.provisional?.operationId === outcome.saved.operationId,
          );
          targetConditionId = created ? visibleClinical(created)?.conditionId ?? null : null;
        }
      }
      if (!base || !targetConditionId) {
        if (createdCondition) {
          await onChanged(dx.encounterId).catch(() => {});
        }
        setError("No se pudo vincular la condición al diagnóstico. Recarga e inténtalo de nuevo.");
        return;
      }
      if (dx.conditionId !== targetConditionId) {
        await updateEncounterDiagnosis(dx.diagnosisId, base, {
          conditionId: targetConditionId,
        });
      }
      setNotice(
        existing
          ? "Diagnóstico vinculado a la condición activa."
          : "Diagnóstico promovido y vinculado a condiciones activas.",
      );
      await onChanged(dx.encounterId);
    } catch (err: unknown) {
      if (createdCondition) {
        await onChanged(dx.encounterId).catch(() => {});
      }
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handleRemove(row: EntityView<EncounterDiagnosisState>) {
    if (busyRef.current) return;
    const state = visibleClinical(row);
    const base = baseOfClinical(row);
    if (!state || !base) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await invalidateEncounterDiagnosis(state.diagnosisId, base, "Retirado durante la consulta");
      setConfirmRemoveId(null);
      setNotice("Diagnóstico retirado de la consulta.");
      await onChanged(state.encounterId);
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      id="consulta-diagnosticos"
      className="consultation-card"
      aria-labelledby={`${baseId}-title`}
    >
      <div className="consultation-card__header">
        <h2 id={`${baseId}-title`} className="consultation-card__title">
          Diagnósticos de la consulta
        </h2>
        <span className="badge tabular" data-tone="neutral">
          {visibleDiagnoses.length}
        </span>
      </div>

      {visibleDiagnoses.length > 0 && (
        <ul className="consultation-dx-list">
          {visibleDiagnoses.map(({ row, state }) => {
            const alreadyActive = Boolean(
              findMatchingCondition(state.icd10Code, state.label),
            );
            return (
              <li key={state.diagnosisId} className="consultation-dx-item">
                <div className="consultation-dx-item__main">
                  <span
                    className="badge"
                    data-tone={state.diagnosisRole === "primary" ? "blue" : "neutral"}
                  >
                    {state.diagnosisRole === "primary" ? "Principal" : "Secundario"}
                  </span>
                  {state.icd10Code && (
                    <span className="badge tabular" data-tone="neutral">
                      {state.icd10Code}
                    </span>
                  )}
                  <strong>{state.label}</strong>
                </div>
                <div className="group">
                  {canWriteConditions && !alreadyActive && (
                    <button
                      type="button"
                      className="btn btn--subtle small-button"
                      disabled={disabled || busy}
                      onClick={() => void handlePromoteExisting(row, state)}
                    >
                      <ArrowUpRight size={14} aria-hidden="true" />
                      Promover a condiciones
                    </button>
                  )}
                  {confirmRemoveId === state.diagnosisId ? (
                    <>
                      <span className="small muted">¿Retirar diagnóstico?</span>
                      <button
                        type="button"
                        className="btn btn--danger small-button"
                        disabled={disabled || busy}
                        onClick={() => void handleRemove(row)}
                      >
                        Confirmar retiro
                      </button>
                      <button
                        type="button"
                        className="btn btn--subtle small-button"
                        disabled={busy}
                        onClick={() => setConfirmRemoveId(null)}
                      >
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--subtle small-button"
                      aria-label={`Retirar diagnóstico ${state.label}`}
                      disabled={disabled || busy}
                      onClick={() => setConfirmRemoveId(state.diagnosisId)}
                    >
                      <Trash size={14} aria-hidden="true" />
                      Retirar
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="consultation-dx-form">
        <Icd10Picker
          id={`${baseId}-picker`}
          value={selection}
          disabled={disabled || busy}
          onChange={setSelection}
        />

        <div className="settings-grid-2">
          <div className="field">
            <label htmlFor={`${baseId}-role`}>Rol diagnóstico</label>
            <Select
              id={`${baseId}-role`}
              value={role}
              disabled={disabled || busy}
              onChange={(e) => setRole(e.target.value as DiagnosisRole)}
            >
              <option value="primary">Principal</option>
              <option value="secondary">Secundario</option>
            </Select>
          </div>

          {canWriteConditions && (
            <label className="settings-check-row" htmlFor={`${baseId}-promote`}>
              <input
                id={`${baseId}-promote`}
                type="checkbox"
                checked={promote}
                disabled={disabled || busy}
                onChange={(e) => setPromote(e.target.checked)}
              />
              <span>Promover también a condiciones activas</span>
            </label>
          )}
        </div>

        <div>
          <button
            type="button"
            className="btn"
            disabled={disabled || busy || !selection.label.trim()}
            onClick={() => void handleAdd()}
          >
            <Plus size={16} aria-hidden="true" />
            Añadir diagnóstico
          </button>
        </div>
      </div>

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="small muted" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
