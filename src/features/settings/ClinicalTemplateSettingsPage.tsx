import { FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowsClockwise, Plus, Trash } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import { getAccountView } from "../../shared/api/account";
import {
  createSpecialtyTemplate,
  getClinicalAccess,
  getRemoteSpecialtyTemplates,
  listSpecialtyTemplates,
  listSpecialtyTemplateVersions,
  retireSpecialtyTemplate,
  updateSpecialtyTemplate,
  visibleClinical,
  type ClinicalLevel,
  type EntityView,
  type SpecialtyFieldKind,
  type SpecialtyTemplateState,
} from "../../shared/api/clinical";
import { syncNow } from "../../shared/api/identity";
import { canReadSection, canWriteSection, clinicalErrorMessage } from "../clinical/presentation";
import {
  baseOfClinical,
  isDentistryModuleEnabled,
  isPediatricsModuleEnabled,
} from "../clinical/record-helpers";
import {
  findCatalogUpdates,
  normalizeFieldKey,
  partitionSpecialtyTemplates,
  sortTemplateFields,
  SPECIALTY_FIELD_KIND_LABELS,
  SPECIALTY_NAME_LABELS,
  SPECIALTY_TEMPLATE_STATUS_LABELS,
  validateTemplateDraft,
  type TemplateFieldDraft,
  type TemplateSpecialtyScope,
} from "../clinical/specialty-helpers";
import Select from "../../components/primitives/Select";

interface KeyedTemplateFieldDraft extends TemplateFieldDraft {
  _uid: string;
  _keyLocked: boolean;
}

let nextTemplateFieldUid = 0;

function nextFieldUid(): string {
  nextTemplateFieldUid += 1;
  return `tpl-field-${nextTemplateFieldUid}`;
}

function emptyField(): KeyedTemplateFieldDraft {
  return {
    _uid: nextFieldUid(),
    _keyLocked: false,
    fieldKey: "",
    label: "",
    fieldKind: "text",
    required: false,
    options: "",
  };
}

/** T31 · Plantillas clínicas en Configuración: catálogo local, versiones instaladas, publicación y retorno al paciente. */
export default function ClinicalTemplateSettingsPage() {
  const [searchParams] = useSearchParams();
  const originPatientId = searchParams.get("patientId");
  const originSection = searchParams.get("seccion") || searchParams.get("section") || "specialtyTemplates";

  const [level, setLevel] = useState<ClinicalLevel>("none");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offlineNote, setOfflineNote] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const [templates, setTemplates] = useState<EntityView<SpecialtyTemplateState>[]>([]);
  const [versions, setVersions] = useState<SpecialtyTemplateState[]>([]);
  const [remoteTemplates, setRemoteTemplates] = useState<SpecialtyTemplateState[]>([]);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<EntityView<SpecialtyTemplateState> | null>(null);
  const [retireRow, setRetireRow] = useState<EntityView<SpecialtyTemplateState> | null>(null);

  const [draftName, setDraftName] = useState("");
  const [draftSpecialty, setDraftSpecialty] = useState<TemplateSpecialtyScope>("general");
  const [defaultSpecialty, setDefaultSpecialty] = useState<TemplateSpecialtyScope>("general");
  const [draftChangeNote, setDraftChangeNote] = useState("");
  const [draftFields, setDraftFields] = useState<KeyedTemplateFieldDraft[]>(() => [emptyField()]);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);
  const retireCancelRef = useRef<HTMLButtonElement>(null);
  const formId = useId();

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    setOfflineNote(null);
    try {
      const [access, accountView] = await Promise.all([
        getClinicalAccess(),
        getAccountView().catch(() => null),
      ]);
      const modules = accountView?.account?.enabledSpecialtyModules ?? [];
      const hasDental =
        isDentistryModuleEnabled(modules) ||
        modules.includes("orthodontics") ||
        modules.includes("endodontics");
      const hasPed =
        isPediatricsModuleEnabled(modules) ||
        modules.includes("adolescent_medicine") ||
        modules.includes("neonatology");
      setDefaultSpecialty(
        modules.length === 0
          ? "general"
          : hasDental
            ? "dentistry"
            : hasPed
              ? "pediatrics"
              : "general",
      );
      const perm = access.clinicalPermissions.specialtyTemplates;
      setLevel(perm);
      if (!canReadSection(perm)) {
        setTemplates([]);
        setVersions([]);
        setRemoteTemplates([]);
        return;
      }

      const [localRows, versionRows] = await Promise.all([
        listSpecialtyTemplates() as Promise<EntityView<SpecialtyTemplateState>[]>,
        listSpecialtyTemplateVersions(),
      ]);
      setTemplates(localRows);
      setVersions(versionRows);

      try {
        const remoteRes = (await getRemoteSpecialtyTemplates({ page: 1, shows: 100 })) as {
          items?: SpecialtyTemplateState[];
        };
        setRemoteTemplates(Array.isArray(remoteRes?.items) ? remoteRes.items : []);
      } catch {
        setRemoteTemplates([]);
        setOfflineNote(
          "Se necesita conexión para comprobar y descargar plantillas y actualizaciones. Se muestran las versiones instaladas en este equipo.",
        );
      }
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  async function handleSyncTemplates() {
    if (syncing) return;
    setSyncing(true);
    setError(null);
    setStatusMessage(null);
    try {
      await syncNow();
      await loadCatalog();
      setStatusMessage("Plantillas sincronizadas y disponibles en este equipo.");
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setSyncing(false);
    }
  }

  function openNewTemplate() {
    setEditingRow(null);
    setDraftName("");
    setDraftSpecialty(defaultSpecialty);
    setDraftChangeNote("");
    setDraftFields([emptyField()]);
    setEditorError(null);
    setEditorOpen(true);
  }

  function openUpdateTemplate(row: EntityView<SpecialtyTemplateState>) {
    const state = visibleClinical(row);
    if (!state) return;
    setEditingRow(row);
    setDraftName(state.name);
    setDraftSpecialty(
      state.specialty === "general" || state.specialty === "pediatrics"
        ? state.specialty
        : "dentistry",
    );
    setDraftChangeNote("");
    setDraftFields(
      sortTemplateFields(state.fields).map((f) => ({
        _uid: nextFieldUid(),
        _keyLocked: true,
        fieldKey: f.fieldKey,
        label: f.label,
        fieldKind: f.fieldKind,
        required: f.required,
        options: f.options ?? "",
      })),
    );
    setEditorError(null);
    setEditorOpen(true);
  }

  async function handleSaveTemplate(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;

    const validated = validateTemplateDraft({
      name: draftName,
      specialty: draftSpecialty,
      changeNote: draftChangeNote,
      fields: draftFields,
    });
    if (!validated.ok) {
      setEditorError(validated.message);
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setEditorError(null);
    setStatusMessage(null);

    try {
      if (editingRow) {
        const current = visibleClinical(editingRow);
        const base = baseOfClinical(editingRow);
        if (!current || !base) {
          setEditorError("Base de edición no disponible.");
          return;
        }
        const patch: Record<string, unknown> = {
          name: validated.value.name,
          fields: validated.value.fields,
        };
        if (validated.value.changeNote !== current.changeNote) {
          patch.changeNote = validated.value.changeNote;
        }
        await updateSpecialtyTemplate(current.templateId, base, patch);
        setStatusMessage("Nueva versión de la plantilla guardada localmente.");
      } else {
        await createSpecialtyTemplate(validated.value);
        setStatusMessage("Plantilla creada y guardada localmente.");
      }
      setEditorOpen(false);
      await loadCatalog();
    } catch (err: unknown) {
      setEditorError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  async function handleConfirmRetire() {
    if (!retireRow || busyRef.current) return;
    const state = visibleClinical(retireRow);
    const base = baseOfClinical(retireRow);
    if (!state || !base) return;
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await retireSpecialtyTemplate(state.templateId, base);
      setRetireRow(null);
      setStatusMessage(`Plantilla "${state.name}" retirada. Las versiones previas siguen disponibles.`);
      await loadCatalog();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  const writable = canWriteSection(level);
  const { active, retired } = partitionSpecialtyTemplates(templates);
  const updates = findCatalogUpdates(templates, remoteTemplates);

  const versionsByTemplate = new Map<string, SpecialtyTemplateState[]>();
  for (const v of versions) {
    const list = versionsByTemplate.get(v.templateId) ?? [];
    list.push(v);
    versionsByTemplate.set(v.templateId, list);
  }
  for (const list of versionsByTemplate.values()) {
    list.sort((a, b) => b.version - a.version);
  }

  const remoteOnly = remoteTemplates.filter(
    (r) => updates.get(r.templateId)?.remoteOnly,
  );

  return (
    <div className="settings-stack">
      <div className="page-header">
        <div>
          <h1 className="page-heading">Plantillas clínicas</h1>
          <p className="muted">
            Descarga y administra las plantillas versionadas de especialidad. Cada registro clínico conserva la versión con la que fue creado.
          </p>
        </div>
        <div className="group">
          {originPatientId && (
            <Link
              className="btn small-button"
              to={`/paciente/${originPatientId}/clinica?seccion=${encodeURIComponent(originSection)}`}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              Volver a la ficha
            </Link>
          )}
          {canReadSection(level) && (
            <button
              type="button"
              className="btn small-button"
              disabled={syncing}
              onClick={handleSyncTemplates}
            >
              <ArrowsClockwise size={14} aria-hidden="true" />
              {syncing ? "Sincronizando..." : "Sincronizar plantillas"}
            </button>
          )}
          {writable && (
            <button
              type="button"
              className="btn btn--primary small-button"
              onClick={openNewTemplate}
            >
              <Plus size={14} aria-hidden="true" />
              Nueva plantilla
            </button>
          )}
        </div>
      </div>

      <section className="settings-panel" aria-label="Catálogo de plantillas clínicas">
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {statusMessage && (
        <p className="notice" role="status" aria-live="polite">
          {statusMessage}
        </p>
      )}
      {offlineNote && (
        <p className="muted" role="status">
          {offlineNote}
        </p>
      )}

      {loading ? (
        <p className="muted">Cargando catálogo de plantillas...</p>
      ) : !canReadSection(level) ? (
        <p className="notice">
          No tienes permiso de lectura para las plantillas de especialidad.
        </p>
      ) : (
        <div className="od-stack">
          {remoteOnly.length > 0 && (
            <section className="od-stack" aria-label="Disponibles en línea">
              <h3>Disponibles para descargar ({remoteOnly.length})</h3>
              <ul className="record-list">
                {remoteOnly.map((item) => (
                  <li key={item.templateId}>
                    <div className="entry">
                      <strong>{item.name}</strong>
                      <p className="muted">
                        {SPECIALTY_NAME_LABELS[item.specialty] ?? item.specialty} · Versión {item.version}
                      </p>
                    </div>
                    <div className="group">
                      <span className="badge" data-tone="neutral">
                        Sin descargar
                      </span>
                      <button
                        type="button"
                        className="btn small-button"
                        disabled={syncing}
                        onClick={handleSyncTemplates}
                      >
                        Descargar plantilla
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {active.length === 0 && retired.length === 0 ? (
            <p className="muted">
              No hay plantillas clínicas instaladas en este equipo.
            </p>
          ) : (
            <ul className="record-list">
              {[...active, ...retired].map((row) => {
                const state = visibleClinical(row);
                if (!state) return null;
                const updateInfo = updates.get(state.templateId);
                const historyVersions = versionsByTemplate.get(state.templateId) ?? [];
                const fields = sortTemplateFields(state.fields);
                const isActive = state.templateStatus === "active";

                return (
                  <li key={state.templateId}>
                    <div className="entry">
                      <strong>{state.name}</strong>
                      <p className="muted">
                        {SPECIALTY_NAME_LABELS[state.specialty] ?? state.specialty} · Versión{" "}
                        {state.version}
                        {state.changeNote ? ` · ${state.changeNote}` : ""}
                      </p>

                      <details className="care-disclosure">
                        <summary>Ver campos de la versión {state.version}</summary>
                        <ul className="muted">
                          {fields.map((field) => (
                            <li key={field.fieldKey}>
                              {field.label} ·{" "}
                              {SPECIALTY_FIELD_KIND_LABELS[field.fieldKind]}
                              {field.required ? " (obligatorio)" : " (opcional)"}
                            </li>
                          ))}
                        </ul>
                      </details>

                      {historyVersions.length > 1 && (
                        <details className="care-disclosure">
                          <summary>
                            Versiones instaladas ({historyVersions.length})
                          </summary>
                          <ul className="muted">
                            {historyVersions.map((ver) => (
                              <li key={`${ver.templateId}-${ver.version}`}>
                                Versión {ver.version} ·{" "}
                                {SPECIALTY_TEMPLATE_STATUS_LABELS[ver.templateStatus]} ·{" "}
                                {ver.fields.length} campos
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>

                    <div className="group">
                      <span
                        className="badge"
                        data-tone={isActive ? "green" : "neutral"}
                      >
                        {SPECIALTY_TEMPLATE_STATUS_LABELS[state.templateStatus]} · v
                        {state.version}
                      </span>
                      {row.provisional && (
                        <span className="badge" data-tone="amber">
                          Guardado localmente
                        </span>
                      )}
                      {updateInfo?.hasUpdate && (
                        <>
                          <span className="badge" data-tone="blue">
                            Actualización v{updateInfo.remoteVersion} disponible
                          </span>
                          <button
                            type="button"
                            className="btn small-button"
                            disabled={syncing}
                            onClick={handleSyncTemplates}
                          >
                            Descargar actualización
                          </button>
                        </>
                      )}
                      {writable && isActive && (
                        <>
                          <button
                            type="button"
                            className="btn small-button"
                            onClick={() => openUpdateTemplate(row)}
                          >
                            Publicar nueva versión
                          </button>
                          <button
                            type="button"
                            className="btn small-button"
                            onClick={() => setRetireRow(row)}
                          >
                            Retirar
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="muted">
            Las descargas quedan disponibles para nuevos registros. Cada registro conserva la versión exacta que utilizó.
          </p>
        </div>
      )}

      <Modal
        open={editorOpen}
        title={editingRow ? "Publicar nueva versión de plantilla" : "Nueva plantilla clínica"}
        onClose={() => setEditorOpen(false)}
        maxWidth={640}
      >
        <form
          id={`${formId}-template`}
          className="clinical-editor-form"
          onSubmit={handleSaveTemplate}
          noValidate
        >
          {editorError && (
            <p className="notice" role="alert">
              {editorError}
            </p>
          )}

          <div className="field">
            <label htmlFor={`${formId}-name`}>
              Nombre de la plantilla <span aria-hidden="true">*</span>
            </label>
            <input
              id={`${formId}-name`}
              type="text"
              required
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="Ej. Campos personalizados de consulta"
            />
          </div>

          <div className="field">
            <label htmlFor={`${formId}-specialty`}>Ámbito</label>
            <Select
              id={`${formId}-specialty`}
              value={draftSpecialty}
              disabled={Boolean(editingRow)}
              onChange={(e) => setDraftSpecialty(e.target.value as TemplateSpecialtyScope)}
            >
              <option value="general">{SPECIALTY_NAME_LABELS.general}</option>
              <option value="dentistry">{SPECIALTY_NAME_LABELS.dentistry}</option>
              <option value="pediatrics">{SPECIALTY_NAME_LABELS.pediatrics}</option>
            </Select>
          </div>

          <div className="field">
            <label htmlFor={`${formId}-note`}>Nota de cambio (opcional)</label>
            <input
              id={`${formId}-note`}
              type="text"
              value={draftChangeNote}
              onChange={(e) => setDraftChangeNote(e.target.value)}
              placeholder="Ej. Se añade campo de seguimiento"
            />
          </div>

          <div className="template-field-list">
            {draftFields.map((field, index) => (
              <div key={field._uid} className="template-editor-field-row">
                <div className="clinical-editor-grid">
                  <div className="field">
                    <label htmlFor={`${formId}-f-${field._uid}-label`}>
                      Etiqueta del campo {index + 1} <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id={`${formId}-f-${field._uid}-label`}
                      type="text"
                      required
                      value={field.label}
                      onChange={(e) => {
                        const label = e.target.value;
                        setDraftFields((prev) =>
                          prev.map((item) =>
                            item._uid === field._uid
                              ? {
                                  ...item,
                                  label,
                                  fieldKey: item._keyLocked ? item.fieldKey : normalizeFieldKey(label),
                                }
                              : item,
                          ),
                        );
                      }}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${formId}-f-${field._uid}-kind`}>Tipo</label>
                    <Select
                      id={`${formId}-f-${field._uid}-kind`}
                      value={field.fieldKind}
                      onChange={(e) =>
                        setDraftFields((prev) =>
                          prev.map((item) =>
                            item._uid === field._uid
                              ? {
                                  ...item,
                                  fieldKind: e.target.value as SpecialtyFieldKind,
                                }
                              : item,
                          ),
                        )
                      }
                    >
                      {(Object.keys(SPECIALTY_FIELD_KIND_LABELS) as SpecialtyFieldKind[]).map(
                        (kind) => (
                          <option key={kind} value={kind}>
                            {SPECIALTY_FIELD_KIND_LABELS[kind]}
                          </option>
                        ),
                      )}
                    </Select>
                  </div>
                </div>

                <div className="group">
                  <label className="diagnostic-radio-option">
                    <input
                      type="checkbox"
                      checked={field.required}
                      onChange={(e) =>
                        setDraftFields((prev) =>
                          prev.map((item) =>
                            item._uid === field._uid ? { ...item, required: e.target.checked } : item,
                          ),
                        )
                      }
                    />
                    <span>Obligatorio</span>
                  </label>

                  <button
                    type="button"
                    className="btn small-button"
                    disabled={draftFields.length <= 1}
                    onClick={() =>
                      setDraftFields((prev) => prev.filter((item) => item._uid !== field._uid))
                    }
                  >
                    <Trash size={14} aria-hidden="true" />
                    Quitar
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div>
            <button
              type="button"
              className="btn small-button"
              onClick={() => setDraftFields((prev) => [...prev, emptyField()])}
            >
              <Plus size={14} aria-hidden="true" />
              Añadir campo
            </button>
          </div>

          <div className="dialog-actions">
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => setEditorOpen(false)}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando..." : "Guardar plantilla"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(retireRow)}
        title="Retirar plantilla clínica"
        onClose={() => { if (!saving) setRetireRow(null); }}
        alert
        initialFocusRef={retireCancelRef}
        maxWidth={500}
      >
        <p className="muted">
          Los registros históricos conservarán su versión instalada, pero no podrán capturarse nuevos registros con esta plantilla.
        </p>
        <div className="dialog-actions">
          <button
            ref={retireCancelRef}
            type="button"
            className="btn"
            disabled={saving}
            onClick={() => setRetireRow(null)}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={saving}
            onClick={handleConfirmRetire}
          >
            {saving ? "Retirando..." : "Confirmar retiro"}
          </button>
        </div>
      </Modal>
      </section>
    </div>
  );
}
