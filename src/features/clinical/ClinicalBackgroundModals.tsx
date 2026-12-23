import { FormEvent, useEffect, useId, useRef, useState } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import {
  createAntecedent,
  invalidateAntecedent,
  invalidateImmunization,
  recordImmunization,
  updateAntecedent,
  updateImmunization,
  visibleClinical,
  type AntecedentCategory,
  type AntecedentState,
  type EncounterState,
  type EntityView,
  type ImmunizationFundingSource,
  type ImmunizationRecordKind,
  type ImmunizationState,
  type SourceType,
} from "../../shared/api/clinical";
import { civilToday } from "../appointments/presentation";
import { clinicalErrorMessage } from "./presentation";
import {
  baseOfClinical,
  formatClinicalKnownDate,
  isValidClinicalDate,
  SOURCE_TYPE_LABELS,
} from "./record-helpers";
import {
  ANTECEDENT_CATEGORY_LABELS,
  encounterLinkFromRow,
  IMMUNIZATION_KIND_LABELS,
} from "./visit-helpers";
import Select from "../../components/primitives/Select";

interface EditorProps {
  open: boolean;
  section: "antecedents" | "immunizations";
  patientId: string;
  patientName?: string;
  identityLine?: string;
  zone: string;
  encounters: EntityView<EncounterState>[];
  canReadEncounters: boolean;
  editingRow: EntityView<AntecedentState> | EntityView<ImmunizationState> | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

/** T23 · Modal de registro o corrección de antecedentes y vacunas. */
export function ClinicalBackgroundEditorModal({
  open,
  section,
  patientId,
  zone,
  encounters,
  canReadEncounters,
  editingRow,
  onClose,
  onSaved,
}: EditorProps) {
  const isVaccine = section === "immunizations";
  const currentAnt =
    !isVaccine && editingRow
      ? visibleClinical(editingRow as EntityView<AntecedentState>)
      : null;
  const currentImm =
    isVaccine && editingRow
      ? visibleClinical(editingRow as EntityView<ImmunizationState>)
      : null;
  const isEditing = Boolean(currentAnt || currentImm);

  const [category, setCategory] = useState<AntecedentCategory>("personal");
  const [relatedPerson, setRelatedPerson] = useState("");
  const [content, setContent] = useState("");
  const [vaccineName, setVaccineName] = useState("");
  const [recordKind, setRecordKind] = useState<ImmunizationRecordKind>("reported");
  const [encounterId, setEncounterId] = useState("");
  const [knownDate, setKnownDate] = useState("");
  const [sourceType, setSourceType] = useState<SourceType>("unknown");
  const [productName, setProductName] = useState("");
  const [doseDescription, setDoseDescription] = useState("");
  const [lotNumber, setLotNumber] = useState("");
  const [route, setRoute] = useState("");
  const [bodySite, setBodySite] = useState("");
  const [locationText, setLocationText] = useState("");
  const [administratorName, setAdministratorName] = useState("");
  const [cvxCode, setCvxCode] = useState("");
  const [manufacturer, setManufacturer] = useState("");
  const [expirationDate, setExpirationDate] = useState("");
  const [fundingSource, setFundingSource] = useState<"" | ImmunizationFundingSource>("");
  const [adverseEventNote, setAdverseEventNote] = useState("");
  const [contraindicationNote, setContraindicationNote] = useState("");
  const [cvxError, setCvxError] = useState<string | null>(null);
  const [expirationError, setExpirationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const knownDateId = useId();

  const validEncounters = encounters
    .map((row) => ({ row, state: visibleClinical(row) }))
    .filter(
      (item): item is { row: EntityView<EncounterState>; state: EncounterState } =>
        item.state !== null &&
        item.state.recordStatus !== "entered-in-error" &&
        !item.state.isAdolescentConfidential,
    )
    .sort((a, b) => b.state.occurredAt.localeCompare(a.state.occurredAt));

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (isVaccine && currentImm) {
      setVaccineName(currentImm.vaccineName);
      setRecordKind(currentImm.recordKind);
      setEncounterId(currentImm.encounterId ?? "");
      setKnownDate(currentImm.occurrenceDate);
      setSourceType(currentImm.sourceType);
      setProductName(currentImm.productName ?? "");
      setDoseDescription(currentImm.doseDescription ?? "");
      setLotNumber(currentImm.lotNumber ?? "");
      setRoute(currentImm.route ?? "");
      setBodySite(currentImm.bodySite ?? "");
      setLocationText(currentImm.locationText ?? "");
      setAdministratorName(currentImm.administratorName ?? "");
      setCvxCode(currentImm.cvxCode ?? "");
      setManufacturer(currentImm.manufacturer ?? "");
      setExpirationDate(currentImm.expirationDate ?? "");
      setFundingSource(currentImm.fundingSource ?? "");
      setAdverseEventNote(currentImm.adverseEventNote ?? "");
      setContraindicationNote(currentImm.contraindicationNote ?? "");
      setCvxError(null);
      setExpirationError(null);
    } else if (!isVaccine && currentAnt) {
      setCategory(currentAnt.category);
      setRelatedPerson(currentAnt.relatedPersonDescription ?? "");
      setContent(currentAnt.content);
      setEncounterId(currentAnt.encounterId ?? "");
      setKnownDate(currentAnt.occurrenceDate ?? "");
      setSourceType(currentAnt.sourceType);
    } else {
      setCategory("personal");
      setRelatedPerson("");
      setContent("");
      setVaccineName("");
      setRecordKind("reported");
      setEncounterId("");
      setKnownDate(civilToday(zone));
      setSourceType("unknown");
      setProductName("");
      setDoseDescription("");
      setLotNumber("");
      setRoute("");
      setBodySite("");
      setLocationText("");
      setAdministratorName("");
      setCvxCode("");
      setManufacturer("");
      setExpirationDate("");
      setFundingSource("");
      setAdverseEventNote("");
      setContraindicationNote("");
      setCvxError(null);
      setExpirationError(null);
    }
  }, [open, isVaccine, currentAnt, currentImm]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;

    const cleanDate = knownDate.trim();
    if (cleanDate && !isValidClinicalDate(cleanDate)) {
      setError("Escribe una fecha válida (AAAA, AAAA-MM o AAAA-MM-DD).");
      return;
    }

    if (isVaccine) {
      setCvxError(null);
      setExpirationError(null);
      const cleanName = vaccineName.trim();
      if (!cleanName) {
        setError("Escribe el nombre de la vacuna.");
        return;
      }
      if (!cleanDate) {
        setError("Escribe la fecha conocida de la vacuna.");
        return;
      }
      if (recordKind === "administered_here" && !isEditing && !encounterId) {
        if (!canReadEncounters) {
          setError("Sin permiso de lectura de atenciones para registrar como administrada aquí; elija «Declarada / tarjeta previa».");
          return;
        }
        setError("Selecciona la atención en la que se administró la vacuna.");
        return;
      }
      const cleanCvx = cvxCode.trim();
      if (cleanCvx && !/^\d{1,6}$/.test(cleanCvx)) {
        const msg = "El código CVX debe tener entre 1 y 6 dígitos numéricos.";
        setCvxError(msg);
        setError(msg);
        return;
      }
      const cleanExp = expirationDate.trim();
      if (cleanExp && !/^\d{4}-\d{2}-\d{2}$/.test(cleanExp)) {
        const msg = "La fecha de vencimiento debe usar formato AAAA-MM-DD.";
        setExpirationError(msg);
        setError(msg);
        return;
      }
    } else {
      if (!content.trim()) {
        setError("Escribe el antecedente.");
        return;
      }
      if (category === "family" && !relatedPerson.trim()) {
        setError("Indica la persona relacionada.");
        return;
      }
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);

    try {
      if (isVaccine) {
        const linkedRow =
          recordKind === "administered_here"
            ? validEncounters.find((e) => e.state.encounterId === encounterId)?.row
            : undefined;
        if (currentImm && editingRow) {
          const base = baseOfClinical(editingRow as EntityView<ImmunizationState>);
          if (!base) throw new Error("No se encontró la versión base del registro.");
          const patch: Record<string, unknown> = {};
          const next = {
            vaccineName: vaccineName.trim(),
            occurrenceDate: cleanDate,
            recordKind,
            sourceType,
            productName: productName.trim() || null,
            doseDescription: doseDescription.trim() || null,
            lotNumber: lotNumber.trim() || null,
            route: route.trim() || null,
            bodySite: bodySite.trim() || null,
            locationText: locationText.trim() || null,
            administratorName: administratorName.trim() || null,
            cvxCode: cvxCode.trim() || null,
            manufacturer: manufacturer.trim() || null,
            expirationDate: expirationDate.trim() || null,
            fundingSource: fundingSource || "unknown",
            adverseEventNote: adverseEventNote.trim() || null,
            contraindicationNote: contraindicationNote.trim() || null,
          };
          if (next.vaccineName !== currentImm.vaccineName) patch.vaccineName = next.vaccineName;
          if (next.occurrenceDate !== currentImm.occurrenceDate) patch.occurrenceDate = next.occurrenceDate;
          if (next.recordKind !== currentImm.recordKind) patch.recordKind = next.recordKind;
          if (next.sourceType !== currentImm.sourceType) patch.sourceType = next.sourceType;
          if (next.productName !== (currentImm.productName ?? null)) patch.productName = next.productName;
          if (next.doseDescription !== (currentImm.doseDescription ?? null)) patch.doseDescription = next.doseDescription;
          if (next.lotNumber !== (currentImm.lotNumber ?? null)) patch.lotNumber = next.lotNumber;
          if (next.route !== (currentImm.route ?? null)) patch.route = next.route;
          if (next.bodySite !== (currentImm.bodySite ?? null)) patch.bodySite = next.bodySite;
          if (next.locationText !== (currentImm.locationText ?? null)) patch.locationText = next.locationText;
          if (next.administratorName !== (currentImm.administratorName ?? null)) patch.administratorName = next.administratorName;
          if (next.cvxCode !== (currentImm.cvxCode ?? null)) patch.cvxCode = next.cvxCode;
          if (next.manufacturer !== (currentImm.manufacturer ?? null)) patch.manufacturer = next.manufacturer;
          if (next.expirationDate !== (currentImm.expirationDate ?? null)) patch.expirationDate = next.expirationDate;
          if (next.fundingSource !== (currentImm.fundingSource ?? null)) patch.fundingSource = next.fundingSource;
          if (next.adverseEventNote !== (currentImm.adverseEventNote ?? null)) patch.adverseEventNote = next.adverseEventNote;
          if (next.contraindicationNote !== (currentImm.contraindicationNote ?? null)) patch.contraindicationNote = next.contraindicationNote;
          if (Object.keys(patch).length > 0) {
            await updateImmunization(currentImm.immunizationId, base, patch);
          }
        } else {
          await recordImmunization({
            patientId,
            vaccineName: vaccineName.trim(),
            occurrenceDate: cleanDate,
            encounter: encounterLinkFromRow(linkedRow),
            recordKind,
            sourceType,
            productName: productName.trim() || null,
            doseDescription: doseDescription.trim() || null,
            lotNumber: lotNumber.trim() || null,
            route: route.trim() || null,
            bodySite: bodySite.trim() || null,
            locationText: locationText.trim() || null,
            administratorName: administratorName.trim() || null,
            cvxCode: cvxCode.trim() || null,
            manufacturer: manufacturer.trim() || null,
            expirationDate: expirationDate.trim() || null,
            fundingSource: fundingSource || "unknown",
            adverseEventNote: adverseEventNote.trim() || null,
            contraindicationNote: contraindicationNote.trim() || null,
            capturedAtLocal: new Date().toISOString(),
          });
        }
      } else {
        const cleanContent = content.trim();
        const cleanRelated = category === "family" ? relatedPerson.trim() || null : null;
        if (currentAnt && editingRow) {
          const base = baseOfClinical(editingRow as EntityView<AntecedentState>);
          if (!base) throw new Error("No se encontró la versión base del registro.");
          const patch: Record<string, unknown> = {};
          if (category !== currentAnt.category) patch.category = category;
          if (cleanContent !== currentAnt.content) patch.content = cleanContent;
          if (cleanRelated !== (currentAnt.relatedPersonDescription ?? null)) {
            patch.relatedPersonDescription = cleanRelated;
          }
          if ((cleanDate || null) !== (currentAnt.occurrenceDate ?? null)) {
            patch.occurrenceDate = cleanDate || null;
          }
          if (sourceType !== currentAnt.sourceType) patch.sourceType = sourceType;
          if (Object.keys(patch).length > 0) {
            await updateAntecedent(currentAnt.antecedentId, base, patch);
          }
        } else {
          const linkedRow = encounterId
            ? validEncounters.find((e) => e.state.encounterId === encounterId)?.row
            : undefined;
          await createAntecedent({
            patientId,
            category,
            content: cleanContent,
            encounter: encounterLinkFromRow(linkedRow),
            relatedPersonDescription: cleanRelated,
            occurrenceDate: cleanDate || null,
            sourceType,
            capturedAtLocal: new Date().toISOString(),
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

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      maxWidth={540}
      title={
        isVaccine
          ? isEditing
            ? "Editar vacuna"
            : "Registrar vacuna"
          : isEditing
            ? "Editar antecedente"
            : "Registrar antecedente"
      }
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        {isVaccine ? (
          <>
            <label className="field">
              <span>Vacuna</span>
              <input
                type="text"
                maxLength={120}
                value={vaccineName}
                onChange={(e) => setVaccineName(e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span>Cómo se registró</span>
              <Select
                value={recordKind}
                onChange={(e) => setRecordKind(e.target.value as ImmunizationRecordKind)}
              >
                {(Object.entries(IMMUNIZATION_KIND_LABELS) as [ImmunizationRecordKind, string][]).map(
                  ([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ),
                )}
              </Select>
            </label>

            {recordKind === "administered_here" && canReadEncounters && !isEditing && (
              <label className="field">
                <span>Atención vinculada</span>
                <Select
                  value={encounterId}
                  onChange={(e) => setEncounterId(e.target.value)}
                  required
                >
                  <option value="">Selecciona una atención</option>
                  {validEncounters.map(({ state }) => (
                    <option key={state.encounterId} value={state.encounterId}>
                      {formatClinicalKnownDate(state.occurredAt, zone)} ·{" "}
                      {state.reason || "Atención clínica"}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </>
        ) : (
          <>
            <label className="field">
              <span>Tipo de antecedente</span>
              <Select
                value={category}
                onChange={(e) => setCategory(e.target.value as AntecedentCategory)}
              >
                {(Object.entries(ANTECEDENT_CATEGORY_LABELS) as [AntecedentCategory, string][]).map(
                  ([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ),
                )}
              </Select>
            </label>

            {category === "family" && (
              <label className="field">
                <span>Persona relacionada</span>
                <input
                  type="text"
                  maxLength={120}
                  value={relatedPerson}
                  onChange={(e) => setRelatedPerson(e.target.value)}
                  required
                />
              </label>
            )}

            <label className="field">
              <span>Antecedente</span>
              <textarea
                rows={3}
                maxLength={1500}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                required
              />
            </label>

            {!isEditing && canReadEncounters && validEncounters.length > 0 && (
              <label className="field">
                <span>
                  Atención vinculada <small>(opcional)</small>
                </span>
                <Select
                  value={encounterId}
                  onChange={(e) => setEncounterId(e.target.value)}
                >
                  <option value="">Sin vincular</option>
                  {validEncounters.map(({ state }) => (
                    <option key={state.encounterId} value={state.encounterId}>
                      {formatClinicalKnownDate(state.occurredAt, zone)} ·{" "}
                      {state.reason || "Atención clínica"}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </>
        )}

        <div className="field-pair">
          <div className="field">
            <label htmlFor={knownDateId}>
              Fecha conocida {isVaccine ? "" : <small>(opcional)</small>}
            </label>
            <DatePicker
              id={knownDateId}
              timeZone={zone}
              value={knownDate}
              onChange={setKnownDate}
              required={isVaccine}
            />
          </div>

          <label className="field">
            <span>Fuente</span>
            <Select
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as SourceType)}
            >
              {(Object.entries(SOURCE_TYPE_LABELS) as [SourceType, string][]).map(
                ([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ),
              )}
            </Select>
          </label>
        </div>

        {isVaccine && (
          <details className="medication-form-details">
            <summary>Datos del producto (opcional)</summary>
            <div className="fields">
              <label className="field">
                <span>Producto</span>
                <input
                  type="text"
                  maxLength={120}
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Dosis registrada</span>
                <input
                  type="text"
                  maxLength={120}
                  value={doseDescription}
                  onChange={(e) => setDoseDescription(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Lote</span>
                <input
                  type="text"
                  maxLength={120}
                  value={lotNumber}
                  onChange={(e) => setLotNumber(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Vía</span>
                <input
                  type="text"
                  maxLength={120}
                  value={route}
                  onChange={(e) => setRoute(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Sitio</span>
                <input
                  type="text"
                  maxLength={120}
                  value={bodySite}
                  onChange={(e) => setBodySite(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Lugar</span>
                <input
                  type="text"
                  maxLength={120}
                  value={locationText}
                  onChange={(e) => setLocationText(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Persona que administró</span>
                <input
                  type="text"
                  maxLength={120}
                  value={administratorName}
                  onChange={(e) => setAdministratorName(e.target.value)}
                />
              </label>

              <fieldset className="specialty-modules-group">
                <legend>Trazabilidad y farmacovigilancia (opcional)</legend>
                <div className="field">
                  <label htmlFor="imm-cvx-code">Código CVX</label>
                  <input
                    id="imm-cvx-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={cvxCode}
                    aria-invalid={cvxError ? true : undefined}
                    aria-describedby={cvxError ? "imm-cvx-error" : undefined}
                    placeholder="Ej. 146"
                    onChange={(e) => {
                      setCvxCode(e.target.value);
                      if (cvxError) setCvxError(null);
                    }}
                  />
                  {cvxError && (
                    <span id="imm-cvx-error" className="field-error small" role="alert">
                      {cvxError}
                    </span>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="imm-manufacturer">Fabricante / laboratorio</label>
                  <input
                    id="imm-manufacturer"
                    type="text"
                    maxLength={120}
                    value={manufacturer}
                    onChange={(e) => setManufacturer(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="imm-expiration-date">Fecha de vencimiento</label>
                  <DatePicker
                    id="imm-expiration-date"
                    timeZone={zone}
                    value={expirationDate}
                    aria-invalid={expirationError ? true : undefined}
                    aria-describedby={expirationError ? "imm-expiration-error" : undefined}
                    onChange={(val) => {
                      setExpirationDate(val);
                      if (expirationError) setExpirationError(null);
                    }}
                  />
                  {expirationError && (
                    <span id="imm-expiration-error" className="field-error small" role="alert">
                      {expirationError}
                    </span>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="imm-funding-source">Origen / financiamiento</label>
                  <Select
                    id="imm-funding-source"
                    value={fundingSource}
                    onChange={(e) =>
                      setFundingSource(e.target.value as "" | ImmunizationFundingSource)
                    }
                  >
                    <option value="">Sin especificar</option>
                    <option value="public">Público / programa nacional</option>
                    <option value="private">Privado</option>
                    <option value="unknown">Desconocido</option>
                  </Select>
                </div>

                <div className="field">
                  <label htmlFor="imm-adverse-event">ESAVI / evento adverso</label>
                  <input
                    id="imm-adverse-event"
                    type="text"
                    maxLength={240}
                    value={adverseEventNote}
                    onChange={(e) => setAdverseEventNote(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="imm-contraindication">Contraindicación documentada</label>
                  <input
                    id="imm-contraindication"
                    type="text"
                    maxLength={240}
                    value={contraindicationNote}
                    onChange={(e) => setContraindicationNote(e.target.value)}
                  />
                </div>
              </fieldset>
            </div>
          </details>
        )}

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
            {saving ? "Guardando…" : "Guardar registro"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface InvalidateProps {
  open: boolean;
  row: EntityView<AntecedentState> | EntityView<ImmunizationState> | null;
  onClose: () => void;
  onInvalidated: () => Promise<void>;
}

export function ClinicalBackgroundInvalidateModal({
  open,
  row,
  onClose,
  onInvalidated,
}: InvalidateProps) {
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
    const typed = row as EntityView<AntecedentState | ImmunizationState>;
    const base = baseOfClinical(typed);
    const state = visibleClinical(typed);
    if (!base || !state) return;
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const cleanReason = reason.trim() || undefined;
      if ("immunizationId" in state) {
        await invalidateImmunization(state.immunizationId, base, cleanReason);
      } else {
        await invalidateAntecedent(state.antecedentId, base, cleanReason);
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
