import { FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { Syringe, Warning } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  recordImmunizationsBatch,
  type AntigenSeriesEvaluation,
  type EncounterState,
  type EntityView,
  type NewImmunizationInput,
} from "../../shared/api/clinical";
import { civilOfInstant, civilToday } from "../appointments/presentation";
import { isStrictCivilDate } from "../../shared/ui/format";
import { clinicalErrorMessage } from "./presentation";
import { formatClinicalKnownDate } from "./record-helpers";
import { encounterLinkFromRow } from "./visit-helpers";

interface AntigenPreset {
  vaccineName: string;
  cvxCode: string;
  route: string;
}

interface BatchItemDraft {
  antigen: string;
  label: string;
  dueHint: "due_now" | "catch_up_due" | null;
  selected: boolean;
  vaccineName: string;
  cvxCode: string;
  route: string;
  lotNumber: string;
  bodySite: string;
  fundingSource: "public" | "private" | "unknown";
}

interface Props {
  open: boolean;
  patientId: string;
  birthDate?: string | null;
  zone: string;
  pendingSeries: AntigenSeriesEvaluation[];
  antigenDefaults: Record<string, AntigenPreset>;
  activeEncounters: EntityView<EncounterState>[];
  onClose: () => void;
  onSaved: (count: number) => Promise<void>;
}

/** T18 · Registro atómico en lote de vacunas administradas en la visita del día (`recordImmunizationsBatch`). */
export default function ClinicalImmunizationBatchModal({
  open,
  patientId,
  birthDate = null,
  zone,
  pendingSeries,
  antigenDefaults,
  activeEncounters,
  onClose,
  onSaved,
}: Props) {
  const formId = useId();
  const todayIso = civilToday(zone);
  const [items, setItems] = useState<BatchItemDraft[]>([]);
  const [occurrenceDate, setOccurrenceDate] = useState(todayIso);
  const [recordKind, setRecordKind] = useState<"administered_here" | "reported">("administered_here");
  const [sourceType, setSourceType] = useState<"related_person" | "patient" | "external_document">("related_person");
  const [encounterId, setEncounterId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);
  const wasOpenRef = useRef(false);

  const linkableEncounters = useMemo(
    () =>
      activeEncounters.filter((row) => {
        const s = row.provisional?.state ?? row.accepted?.state;
        return Boolean(
          s && s.recordStatus !== "entered-in-error" && !s.isAdolescentConfidential,
        );
      }),
    [activeEncounters],
  );

  const todayEncounterId = useMemo(() => {
    const match = linkableEncounters.find((row) => {
      const s = row.provisional?.state ?? row.accepted?.state;
      return Boolean(s && civilOfInstant(zone, s.occurredAt) === todayIso);
    });
    const st = match ? (match.provisional?.state ?? match.accepted?.state) : null;
    return st?.encounterId ?? "";
  }, [linkableEncounters, zone, todayIso]);

  useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!opening) return;
    setError(null);
    setOccurrenceDate(todayIso);
    setEncounterId(todayEncounterId);
    setRecordKind(todayEncounterId ? "administered_here" : "reported");
    setSourceType("related_person");
    setItems(
      pendingSeries
        .filter((s) => s.status !== "contraindicated")
        .map((s) => {
          const preset = antigenDefaults[s.antigen];
          return {
            antigen: s.antigen,
            label: s.label,
            dueHint:
              s.status === "due_now" || s.status === "catch_up_due"
                ? s.status
                : null,
            // R17: never pre-select vaccines as administered; clinician marks each explicitly.
            selected: false,
            vaccineName: preset?.vaccineName ?? s.label,
            cvxCode: preset?.cvxCode ?? "",
            route: preset?.route ?? "",
            lotNumber: "",
            bodySite: "",
            fundingSource:
              s.programTier === "pai_mpps"
                ? "public"
                : s.programTier === "svpp_complementary"
                  ? "private"
                  : "unknown",
          };
        }),
    );
  }, [open, pendingSeries, antigenDefaults, todayIso, todayEncounterId]);

  const selectedItems = items.filter((item) => item.selected);

  function updateItem(antigen: string, patch: Partial<BatchItemDraft>) {
    setItems((prev) =>
      prev.map((item) => (item.antigen === antigen ? { ...item, ...patch } : item)),
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || saving) return;

    const cleanDate = occurrenceDate.trim();
    if (selectedItems.length === 0) {
      setError("Seleccione al menos una vacuna para registrar.");
      return;
    }
    if (!isStrictCivilDate(cleanDate)) {
      setError("Indique una fecha válida (AAAA-MM-DD).");
      return;
    }
    if (birthDate && cleanDate < birthDate) {
      setError("La fecha de aplicación no puede ser anterior al nacimiento.");
      return;
    }
    if (cleanDate > todayIso) {
      setError("La fecha de aplicación no puede ser futura.");
      return;
    }
    if (recordKind === "administered_here" && !encounterId) {
      setError("Para registrar vacunas administradas aquí, seleccione una atención vinculada.");
      return;
    }

    const linkedRow =
      recordKind === "administered_here" && encounterId
        ? linkableEncounters.find((row) => {
            const s = row.provisional?.state ?? row.accepted?.state;
            return s?.encounterId === encounterId;
          }) ?? null
        : null;

    const capturedAtLocal = new Date().toISOString();
    const inputs: NewImmunizationInput[] = selectedItems.map((item) => ({
      patientId,
      vaccineName: item.vaccineName.trim() || item.label,
      occurrenceDate: cleanDate,
      encounter: encounterLinkFromRow(linkedRow),
      recordKind,
      sourceType: recordKind === "administered_here" ? "professional" : sourceType,
      lotNumber: item.lotNumber.trim() || null,
      cvxCode: item.cvxCode.trim() || null,
      route: item.route.trim() || null,
      bodySite: item.bodySite.trim() || null,
      fundingSource: item.fundingSource,
      capturedAtLocal,
    }));

    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await recordImmunizationsBatch(inputs);
      await onSaved(inputs.length);
      onClose();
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
      closedBy={saving ? "none" : "any"}
      title="Registrar vacunas de hoy en lote"
      maxWidth={680}
    >
      <form className="clinical-editor-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        {error && (
          <p className="notice small" role="alert">
            <Warning size={14} aria-hidden="true" /> {error}
          </p>
        )}

        <div className="clinical-editor-grid">
          <div className="field">
            <label htmlFor={`${formId}-date`}>Fecha de aplicación</label>
            <DatePicker
              id={`${formId}-date`}
              timeZone={zone}
              value={occurrenceDate}
              onChange={setOccurrenceDate}
              max={todayIso}
            />
          </div>

          <div className="field">
            <label htmlFor={`${formId}-kind`}>Tipo de registro</label>
            <Select
              id={`${formId}-kind`}
              value={recordKind}
              onChange={(e) =>
                setRecordKind(e.target.value as "administered_here" | "reported")
              }
            >
              <option value="administered_here">Administrada en esta consulta</option>
              <option value="reported">Reportada / carnet externo</option>
            </Select>
          </div>
        </div>

        {recordKind === "administered_here" ? (
          <div className="field">
            <label htmlFor={`${formId}-encounter`}>Atención vinculada *</label>
            <Select
              id={`${formId}-encounter`}
              value={encounterId}
              onChange={(e) => setEncounterId(e.target.value)}
            >
              <option value="">Seleccionar atención…</option>
              {linkableEncounters.map((row) => {
                const s = row.provisional?.state ?? row.accepted?.state;
                if (!s) return null;
                return (
                  <option key={s.encounterId} value={s.encounterId}>
                    {formatClinicalKnownDate(s.occurredAt, zone)} · {s.reason || "Atención"}
                  </option>
                );
              })}
            </Select>
          </div>
        ) : (
          <div className="field">
            <label htmlFor={`${formId}-source`}>Fuente</label>
            <Select
              id={`${formId}-source`}
              value={sourceType}
              onChange={(e) =>
                setSourceType(
                  e.target.value as "related_person" | "patient" | "external_document",
                )
              }
            >
              <option value="related_person">Representante / familiar</option>
              <option value="external_document">Carnet / documento externo</option>
              <option value="patient">Paciente</option>
            </Select>
          </div>
        )}

        <fieldset className="cd-fieldset">
          <legend>Vacunas aplicadas ({selectedItems.length} seleccionadas)</legend>
          <div className="cd-radio-group">
            {items.map((item) => (
              <div key={item.antigen} className="cd-bundle-row">
                <label className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={item.selected}
                    disabled={saving}
                    onChange={(e) => updateItem(item.antigen, { selected: e.target.checked })}
                  />
                  <span>
                    <Syringe size={14} aria-hidden="true" />{" "}
                    <strong>{item.vaccineName}</strong>
                    {item.dueHint === "due_now" && (
                      <>
                        {" "}
                        <span className="badge" data-tone="blue">Sugerida hoy</span>
                      </>
                    )}
                    {item.dueHint === "catch_up_due" && (
                      <>
                        {" "}
                        <span className="badge" data-tone="amber">Esquema atrasado</span>
                      </>
                    )}
                  </span>
                </label>
                {item.selected && (
                  <div className="clinical-editor-grid">
                    <div className="field">
                      <label htmlFor={`${formId}-lot-${item.antigen}`}>Lote (opcional)</label>
                      <input
                        id={`${formId}-lot-${item.antigen}`}
                        type="text"
                        maxLength={64}
                        disabled={saving}
                        value={item.lotNumber}
                        placeholder="Ej. AB1234"
                        onChange={(e) => updateItem(item.antigen, { lotNumber: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`${formId}-site-${item.antigen}`}>Sitio (opcional)</label>
                      <input
                        id={`${formId}-site-${item.antigen}`}
                        type="text"
                        maxLength={80}
                        disabled={saving}
                        value={item.bodySite}
                        placeholder="Ej. Muslo derecho / Deltoides"
                        onChange={(e) => updateItem(item.antigen, { bodySite: e.target.value })}
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </fieldset>

        <div className="dialog-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={saving || selectedItems.length === 0}
          >
            {saving
              ? "Registrando…"
              : `Registrar ${selectedItems.length} vacuna${selectedItems.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}
