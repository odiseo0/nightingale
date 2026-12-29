import { FormEvent, useEffect, useId, useRef, useState } from "react";
import Icd10Picker from "../../components/clinical/Icd10Picker";
import {
  clearIcd10Selection,
  type Icd10Selection,
} from "../../components/clinical/icd10-picker-helpers";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import {
  createAllergy,
  createCondition,
  invalidateAllergy,
  invalidateCondition,
  updateAllergy,
  updateCondition,
  visibleClinical,
  type AllergyClinicalStatus,
  type AllergyReactionSeverity,
  type AllergyState,
  type AllergyType,
  type AllergyVerificationStatus,
  type ConditionClinicalStatus,
  type ConditionState,
  type ConditionVerificationStatus,
  type EntityView,
  type SourceType,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import {
  ALLERGY_CLINICAL_STATUS_LABELS,
  ALLERGY_REACTION_SEVERITY_LABELS,
  ALLERGY_TYPE_LABELS,
  ALLERGY_VERIFICATION_STATUS_LABELS,
  baseOfClinical,
  CONDITION_CLINICAL_STATUS_LABELS,
  CONDITION_VERIFICATION_STATUS_LABELS,
  isValidClinicalDate,
  SOURCE_TYPE_LABELS,
} from "./record-helpers";
import Select from "../../components/primitives/Select";

interface EditorModalProps {
  open: boolean;
  section: "conditions" | "allergies";
  patientId: string;
  zone?: string;
  patientName?: string;
  identityLine?: string;
  editingRow: EntityView<ConditionState> | EntityView<AllergyState> | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

/** Diálogo de registro o edición de condiciones y alergias/intolerancias. */
export function ClinicalRiskEditorModal({
  open,
  section,
  patientId,
  zone = "UTC",
  editingRow,
  onClose,
  onSaved,
}: EditorModalProps) {
  const isAllergy = section === "allergies";
  const currentCondition =
    !isAllergy && editingRow ? visibleClinical(editingRow as EntityView<ConditionState>) : null;
  const currentAllergy =
    isAllergy && editingRow ? visibleClinical(editingRow as EntityView<AllergyState>) : null;
  const isEditing = Boolean(currentCondition || currentAllergy);
  const formId = useId();

  const [primaryText, setPrimaryText] = useState("");
  const [icd10Selection, setIcd10Selection] = useState<Icd10Selection>(clearIcd10Selection());
  const [allergyType, setAllergyType] = useState<AllergyType>("unknown");
  const [reactionSeverity, setReactionSeverity] = useState<AllergyReactionSeverity>("unknown");
  const [reaction, setReaction] = useState("");
  const [clinicalStatus, setClinicalStatus] = useState<string>("active");
  const [verificationStatus, setVerificationStatus] = useState<string>("unconfirmed");
  const [sourceType, setSourceType] = useState<SourceType>("unknown");
  const [onsetDate, setOnsetDate] = useState("");
  const [secondaryDate, setSecondaryDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (isAllergy && currentAllergy) {
      setPrimaryText(currentAllergy.substance);
      setAllergyType(currentAllergy.type);
      setReactionSeverity(currentAllergy.reactionSeverity ?? "unknown");
      setReaction(currentAllergy.reactionDescription ?? "");
      setClinicalStatus(currentAllergy.clinicalStatus);
      setVerificationStatus(currentAllergy.verificationStatus);
      setSourceType(currentAllergy.sourceType);
      setOnsetDate(currentAllergy.onsetDate ?? "");
      setSecondaryDate(currentAllergy.lastOccurrenceDate ?? "");
    } else if (!isAllergy && currentCondition) {
      setPrimaryText(currentCondition.name);
      setIcd10Selection({
        icd10Code: currentCondition.icd10Code ?? null,
        icd10Display: currentCondition.icd10Display ?? null,
        label: currentCondition.name,
      });
      setClinicalStatus(currentCondition.clinicalStatus);
      setVerificationStatus(currentCondition.verificationStatus);
      setSourceType(currentCondition.sourceType);
      setOnsetDate(currentCondition.onsetDate ?? "");
      setSecondaryDate(currentCondition.abatementDate ?? "");
    } else {
      setPrimaryText("");
      setIcd10Selection(clearIcd10Selection());
      setAllergyType("unknown");
      setReactionSeverity("unknown");
      setReaction("");
      setClinicalStatus("active");
      setVerificationStatus("unconfirmed");
      setSourceType("unknown");
      setOnsetDate("");
      setSecondaryDate("");
    }
  }, [open, isAllergy, currentAllergy, currentCondition]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;

    const trimmedName = (isAllergy ? primaryText : icd10Selection.label).trim();
    if (!trimmedName) {
      setError(isAllergy ? "Escribe la sustancia." : "Escribe el nombre de la condición.");
      return;
    }
    const trimmedOnset = onsetDate.trim();
    if (trimmedOnset && !isValidClinicalDate(trimmedOnset)) {
      setError("Escribe una fecha de inicio válida (AAAA, AAAA-MM o AAAA-MM-DD).");
      return;
    }
    const trimmedSecondary = secondaryDate.trim();
    if (trimmedSecondary && !isValidClinicalDate(trimmedSecondary)) {
      setError(
        isAllergy
          ? "Escribe una fecha de última ocurrencia válida (AAAA, AAAA-MM o AAAA-MM-DD)."
          : "Escribe una fecha de resolución válida (AAAA, AAAA-MM o AAAA-MM-DD).",
      );
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);

    try {
      if (isAllergy) {
        const trimmedReaction = reaction.trim() || null;
        if (currentAllergy && editingRow) {
          const base = baseOfClinical(editingRow as EntityView<AllergyState>);
          if (!base) throw new Error("No se encontró la versión base del registro.");
          const patch: Record<string, unknown> = {};
          if (trimmedName !== currentAllergy.substance) patch.substance = trimmedName;
          if (allergyType !== currentAllergy.type) patch.type = allergyType;
          if (reactionSeverity !== (currentAllergy.reactionSeverity ?? "unknown")) {
            patch.reactionSeverity = reactionSeverity;
          }
          if (trimmedReaction !== (currentAllergy.reactionDescription ?? null)) {
            patch.reactionDescription = trimmedReaction;
          }
          if (clinicalStatus !== currentAllergy.clinicalStatus) {
            patch.clinicalStatus = clinicalStatus;
          }
          if (verificationStatus !== currentAllergy.verificationStatus) {
            patch.verificationStatus = verificationStatus;
          }
          if (sourceType !== currentAllergy.sourceType) patch.sourceType = sourceType;
          if ((trimmedOnset || null) !== (currentAllergy.onsetDate ?? null)) {
            patch.onsetDate = trimmedOnset || null;
          }
          if ((trimmedSecondary || null) !== (currentAllergy.lastOccurrenceDate ?? null)) {
            patch.lastOccurrenceDate = trimmedSecondary || null;
          }
          if (Object.keys(patch).length > 0) {
            await updateAllergy(currentAllergy.allergyId, base, patch);
          }
        } else {
          await createAllergy({
            patientId,
            substance: trimmedName,
            kind: allergyType,
            reactionSeverity,
            reactionDescription: trimmedReaction,
            clinicalStatus: clinicalStatus as AllergyClinicalStatus,
            verificationStatus: verificationStatus as AllergyVerificationStatus,
            sourceType,
            onsetDate: trimmedOnset || null,
            lastOccurrenceDate: trimmedSecondary || null,
          });
        }
      } else {
        const nextCode = icd10Selection.icd10Code ?? null;
        const nextDisplay = nextCode ? (icd10Selection.icd10Display ?? null) : null;
        if (currentCondition && editingRow) {
          const base = baseOfClinical(editingRow as EntityView<ConditionState>);
          if (!base) throw new Error("No se encontró la versión base del registro.");
          const patch: Record<string, unknown> = {};
          if (trimmedName !== currentCondition.name) patch.name = trimmedName;
          const prevCode = currentCondition.icd10Code ?? null;
          const prevDisplay = currentCondition.icd10Display ?? null;
          if (nextCode !== prevCode) {
            patch.icd10Code = nextCode;
            patch.icd10Display = nextDisplay;
          } else if (nextCode && nextDisplay !== prevDisplay) {
            patch.icd10Display = nextDisplay;
          }
          if (clinicalStatus !== currentCondition.clinicalStatus) {
            patch.clinicalStatus = clinicalStatus;
          }
          if (verificationStatus !== currentCondition.verificationStatus) {
            patch.verificationStatus = verificationStatus;
          }
          if (sourceType !== currentCondition.sourceType) patch.sourceType = sourceType;
          if ((trimmedOnset || null) !== (currentCondition.onsetDate ?? null)) {
            patch.onsetDate = trimmedOnset || null;
          }
          if ((trimmedSecondary || null) !== (currentCondition.abatementDate ?? null)) {
            patch.abatementDate = trimmedSecondary || null;
          }
          if (Object.keys(patch).length > 0) {
            await updateCondition(currentCondition.conditionId, base, patch);
          }
        } else {
          await createCondition({
            patientId,
            name: trimmedName,
            icd10Code: nextCode,
            icd10Display: nextDisplay,
            clinicalStatus: clinicalStatus as ConditionClinicalStatus,
            verificationStatus: verificationStatus as ConditionVerificationStatus,
            sourceType,
            onsetDate: trimmedOnset || null,
            abatementDate: trimmedSecondary || null,
          });
        }
      }
      onClose();
      await onSaved();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  const clinicalStatusOptions = isAllergy
    ? Object.entries(ALLERGY_CLINICAL_STATUS_LABELS)
    : Object.entries(CONDITION_CLINICAL_STATUS_LABELS);

  const verificationOptions = isAllergy
    ? Object.entries(ALLERGY_VERIFICATION_STATUS_LABELS).filter(
        ([key]) => key !== "entered-in-error",
      )
    : Object.entries(CONDITION_VERIFICATION_STATUS_LABELS).filter(
        ([key]) => key !== "entered-in-error",
      );

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      maxWidth={540}
      title={
        isAllergy
          ? isEditing
            ? "Editar alergia o intolerancia"
            : "Registrar alergia o intolerancia"
          : isEditing
            ? "Editar condición"
            : "Registrar condición"
      }
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        {isAllergy ? (
          <label className="field">
            <span>Sustancia</span>
            <input
              type="text"
              value={primaryText}
              onChange={(e) => setPrimaryText(e.target.value)}
              maxLength={500}
              required
            />
          </label>
        ) : (
          <Icd10Picker
            id={`${formId}-condition-icd10`}
            label="Nombre de la condición (CIE-10 o texto libre)"
            value={icd10Selection}
            disabled={saving}
            onChange={(next) => {
              setIcd10Selection(next);
              setPrimaryText(next.label);
            }}
          />
        )}

        {isAllergy && (
          <>
            <div className="field-pair">
              <label className="field">
                <span>Tipo</span>
                <Select
                  value={allergyType}
                  onChange={(e) => setAllergyType(e.target.value as AllergyType)}
                >
                  {(Object.entries(ALLERGY_TYPE_LABELS) as [AllergyType, string][]).map(
                    ([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ),
                  )}
                </Select>
              </label>

              <label className="field">
                <span>Gravedad de la reacción</span>
                <Select
                  value={reactionSeverity}
                  onChange={(e) =>
                    setReactionSeverity(e.target.value as AllergyReactionSeverity)
                  }
                >
                  {(
                    Object.entries(ALLERGY_REACTION_SEVERITY_LABELS) as [
                      AllergyReactionSeverity,
                      string,
                    ][]
                  ).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
            </div>

            <label className="field">
              <span>
                Reacción descrita <small>(opcional)</small>
              </span>
              <textarea
                rows={2}
                maxLength={1000}
                value={reaction}
                onChange={(e) => setReaction(e.target.value)}
              />
            </label>
          </>
        )}

        <div className="field-pair">
          <label className="field">
            <span>Estado clínico</span>
            <Select
              value={clinicalStatus}
              onChange={(e) => setClinicalStatus(e.target.value)}
            >
              {clinicalStatusOptions.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </label>

          <label className="field">
            <span>Verificación</span>
            <Select
              value={verificationStatus}
              onChange={(e) => setVerificationStatus(e.target.value)}
            >
              {verificationOptions.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </label>
        </div>

        <label className="field">
          <span>Fuente de la información</span>
          <Select
            value={sourceType}
            onChange={(e) => setSourceType(e.target.value as SourceType)}
          >
            {(Object.entries(SOURCE_TYPE_LABELS) as [SourceType, string][]).map(
              ([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ),
            )}
          </Select>
        </label>

        <div className="field-pair">
          <div className="field">
            <label htmlFor={`${formId}-onset`}>
              Inicio conocido <small>(opcional)</small>
            </label>
            <DatePicker
              id={`${formId}-onset`}
              timeZone={zone}
              value={onsetDate}
              onChange={setOnsetDate}
            />
          </div>

          <div className="field">
            <label htmlFor={`${formId}-secondary`}>
              {isAllergy ? "Última ocurrencia" : "Resolución"} <small>(opcional)</small>
            </label>
            <DatePicker
              id={`${formId}-secondary`}
              timeZone={zone}
              value={secondaryDate}
              onChange={setSecondaryDate}
            />
          </div>
        </div>

        <p className="small muted">
          Guardar confirma persistencia local, no aceptación remota.
        </p>

        {error && (
          <p className="field-error small" role="alert">
            {error}
          </p>
        )}

        <div className="form-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando…" : isEditing ? "Guardar cambios" : "Guardar registro"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface InvalidateModalProps {
  open: boolean;
  section: "conditions" | "allergies";
  row: EntityView<ConditionState> | EntityView<AllergyState> | null;
  onClose: () => void;
  onInvalidated: () => Promise<void>;
}

/** Diálogo destructivo con foco inicial seguro para anular por error. */
export function ClinicalRiskInvalidateModal({
  open,
  row,
  onClose,
  onInvalidated,
}: InvalidateModalProps) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
    }
  }, [open]);

  async function handleInvalidate() {
    if (!row || busyRef.current) return;
    const base = baseOfClinical(row as EntityView<ConditionState | AllergyState>);
    const state = visibleClinical(row as EntityView<ConditionState | AllergyState>);
    if (!base || !state) return;

    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const cleanReason = reason.trim() || undefined;
      if ("allergyId" in state) {
        await invalidateAllergy(state.allergyId, base, cleanReason);
      } else {
        await invalidateCondition(state.conditionId, base, cleanReason);
      }
      onClose();
      await onInvalidated();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="¿Anular este registro por error?"
      alert
      initialFocusRef={cancelBtnRef}
    >
      <div className="fields">
        <p className="muted">
          El registro quedará marcado como «Anulada por error» y no podrá volver a editarse.
        </p>

        <label className="field">
          <span>
            Motivo de anulación <small>(opcional)</small>
          </span>
          <input
            type="text"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>

        {error && (
          <p className="field-error small" role="alert">
            {error}
          </p>
        )}

        <div className="form-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn"
            disabled={saving}
            onClick={onClose}
          >
            Conservar registro
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={saving}
            onClick={() => void handleInvalidate()}
          >
            {saving ? "Anulando…" : "Anular por error"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
