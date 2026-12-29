import { useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowsLeftRight,
  ArrowSquareOut,
  Bed,
  BookOpenText,
  Certificate,
  CheckCircle,
  ClockCounterClockwise,
  FileText,
  Key,
  NotePencil,
  PaperPlaneTilt,
  Plus,
  Prohibit,
  ShieldCheck,
  Syringe,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import type { AppointmentState, EntityRow as AppointmentRow } from "../../shared/api/appointments";
import type {
  EncounterState,
  EntityView as ClinicalEntityView,
  MeasurementState,
} from "../../shared/api/clinical";
import type {
  ClinicalDocumentState,
  ClinicalDocumentView,
  DocumentDraftSaved,
  DocumentStatus,
  DocumentType,
} from "../../shared/api/clinical-documents";
import type { IdentifierState } from "../../shared/api/patients";
import ClinicalDiagnosticOrderEditorModal from "./ClinicalDiagnosticOrderEditorModal";
import {
  DocumentGrantsModal,
  DocumentHistoryModal,
} from "./ClinicalDocumentGrantsModal";
import {
  EmitDocumentModal,
  SupersedeDocumentModal,
  VoidDocumentModal,
} from "./ClinicalDocumentLifecycleModals";
import ClinicalDocumentPreview from "./ClinicalDocumentPreview";
import ClinicalGeneralDocumentEditorModal, {
  type GeneralDocumentKind,
} from "./ClinicalGeneralDocumentEditorModal";
import ClinicalInformedConsentEditorModal from "./ClinicalInformedConsentEditorModal";
import ClinicalParentGuidanceEditorModal from "./ClinicalParentGuidanceEditorModal";
import ClinicalPrescriptionEditorModal from "./ClinicalPrescriptionEditorModal";
import ClinicalVaccinationCertificateEditorModal from "./ClinicalVaccinationCertificateEditorModal";
import {
  canShareDocumentInHub,
  DOCUMENT_STATUS_META,
  DOCUMENT_TYPE_SHORT_LABELS,
  documentDateOf,
  documentTitleOf,
  filterClinicalDocuments,
  itemSummaryLabel,
  type DocumentFilterState,
} from "./document-helpers";
import { formatClinicalKnownDate } from "./record-helpers";

interface Props {
  patientId: string;
  patientName: string;
  identityLine: string;
  birthDate?: string | null;
  zone: string;
  locationCountry?: string | null;
  role: string;
  canDraft: boolean;
  pediatricsModuleActive?: boolean;
  dentistryModuleActive?: boolean;
  rows: ClinicalDocumentView[];
  identifiers: IdentifierState[];
  appointments: AppointmentRow<AppointmentState>[];
  encounters: ClinicalEntityView<EncounterState>[];
  measurements?: ClinicalEntityView<MeasurementState>[];
  error: string | null;
  selectedId: string | null;
  initialAppointmentId?: string | null;
  initialCreateType?: DocumentType | null;
  onSelectId: (id: string | null) => void;
  onClearCreateIntent?: () => void;
  onChanged: () => Promise<void> | void;
}

function StatusBadge({ status }: { status: DocumentStatus }) {
  const meta = DOCUMENT_STATUS_META[status];
  const Icon =
    status === "issued"
      ? CheckCircle
      : status === "superseded"
        ? ArrowsLeftRight
        : status === "voided"
          ? Prohibit
          : NotePencil;
  return (
    <span className="badge cd-status-badge" data-tone={meta.tone}>
      <Icon size={14} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export default function ClinicalDocumentsSection({
  patientId,
  patientName,
  identityLine,
  birthDate = null,
  zone,
  locationCountry = null,
  role,
  canDraft,
  pediatricsModuleActive = false,
  dentistryModuleActive = false,
  rows,
  identifiers,
  appointments,
  encounters,
  measurements = [],
  error,
  selectedId,
  initialAppointmentId,
  initialCreateType,
  onSelectId,
  onClearCreateIntent,
  onChanged,
}: Props) {
  const [filter, setFilter] = useState<DocumentFilterState>({
    documentType: "all",
    status: "all",
  });
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [rxEditor, setRxEditor] = useState<{
    open: boolean;
    mode: "create" | "edit";
    prefillFrom: ClinicalDocumentState | null;
  }>({ open: false, mode: "create", prefillFrom: null });

  const [orderEditor, setOrderEditor] = useState<{
    open: boolean;
    mode: "create" | "edit";
    prefillFrom: ClinicalDocumentState | null;
  }>({ open: false, mode: "create", prefillFrom: null });
  const [consentEditor, setConsentEditor] = useState<{
    open: boolean;
    mode: "create" | "edit";
    prefillFrom: ClinicalDocumentState | null;
  }>({ open: false, mode: "create", prefillFrom: null });
  const [guidanceEditor, setGuidanceEditor] = useState<{
    open: boolean;
    mode: "create" | "edit";
    prefillFrom: ClinicalDocumentState | null;
  }>({ open: false, mode: "create", prefillFrom: null });
  const [vacEditor, setVacEditor] = useState<{
    open: boolean;
    mode: "create" | "edit";
    prefillFrom: ClinicalDocumentState | null;
  }>({ open: false, mode: "create", prefillFrom: null });
  const [generalEditor, setGeneralEditor] = useState<{
    open: boolean;
    kind: GeneralDocumentKind;
    mode: "create" | "edit";
    prefillFrom: ClinicalDocumentState | null;
  }>({ open: false, kind: "medical_leave", mode: "create", prefillFrom: null });

  const [emitOpen, setEmitOpen] = useState(false);
  const [supersedeOpen, setSupersedeOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [grantsOpen, setGrantsOpen] = useState(false);

  const filtered = filterClinicalDocuments(rows, filter);
  const selectedView =
    rows.find((row) => row.documentId === selectedId) ??
    filtered[0] ??
    null;

  useEffect(() => {
    setActionNotice(null);
  }, [selectedId]);

  useEffect(() => {
    setFilter({ documentType: "all", status: "all" });
    setActionNotice(null);
    setRxEditor({ open: false, mode: "create", prefillFrom: null });
    setOrderEditor({ open: false, mode: "create", prefillFrom: null });
    setConsentEditor({ open: false, mode: "create", prefillFrom: null });
    setGuidanceEditor({ open: false, mode: "create", prefillFrom: null });
    setVacEditor({ open: false, mode: "create", prefillFrom: null });
    setGeneralEditor({ open: false, kind: "medical_leave", mode: "create", prefillFrom: null });
    setEmitOpen(false);
    setSupersedeOpen(false);
    setVoidOpen(false);
    setHistoryOpen(false);
    setGrantsOpen(false);
  }, [patientId]);

  useEffect(() => {
    if (!canDraft || !initialCreateType) return;
    if (initialCreateType === "prescription") {
      setRxEditor({ open: true, mode: "create", prefillFrom: null });
    } else if (initialCreateType === "diagnostic_order") {
      setOrderEditor({ open: true, mode: "create", prefillFrom: null });
    } else if (initialCreateType === "informed_consent") {
      setConsentEditor({ open: true, mode: "create", prefillFrom: null });
    } else if (initialCreateType === "parent_guidance" && pediatricsModuleActive) {
      setGuidanceEditor({ open: true, mode: "create", prefillFrom: null });
    } else if (initialCreateType === "vaccination_certificate" && pediatricsModuleActive) {
      setVacEditor({ open: true, mode: "create", prefillFrom: null });
    } else if (
      initialCreateType === "medical_leave" ||
      initialCreateType === "medical_certificate" ||
      initialCreateType === "specialist_referral"
    ) {
      setGeneralEditor({ open: true, kind: initialCreateType, mode: "create", prefillFrom: null });
    }
  }, [canDraft, initialCreateType, pediatricsModuleActive]);

  const hasActiveFilters = filter.documentType !== "all" || filter.status !== "all";
  const isOwner = role === "owner";

  async function handleDraftSaved(saved: DocumentDraftSaved, message: string) {
    setRxEditor({ open: false, mode: "create", prefillFrom: null });
    setOrderEditor({ open: false, mode: "create", prefillFrom: null });
    setConsentEditor({ open: false, mode: "create", prefillFrom: null });
    setGuidanceEditor({ open: false, mode: "create", prefillFrom: null });
    setVacEditor({ open: false, mode: "create", prefillFrom: null });
    setGeneralEditor({ open: false, kind: "medical_leave", mode: "create", prefillFrom: null });
    onClearCreateIntent?.();
    await onChanged();
    onSelectId(saved.documentId);
    setActionNotice(message);
  }

  async function handleLifecycleCompleted(message: string) {
    setEmitOpen(false);
    setSupersedeOpen(false);
    setVoidOpen(false);
    await onChanged();
    setActionNotice(message);
  }

  function handleCreateReplacementDraft(original: ClinicalDocumentState) {
    if (!canDraft) return;
    if (
      (original.documentType === "parent_guidance" ||
        original.documentType === "vaccination_certificate") &&
      !pediatricsModuleActive
    )
      return;
    setSupersedeOpen(false);
    if (original.documentType === "prescription") {
      setRxEditor({ open: true, mode: "create", prefillFrom: original });
    } else if (original.documentType === "informed_consent") {
      setConsentEditor({ open: true, mode: "create", prefillFrom: original });
    } else if (original.documentType === "diagnostic_order") {
      setOrderEditor({ open: true, mode: "create", prefillFrom: original });
    } else if (original.documentType === "parent_guidance") {
      setGuidanceEditor({ open: true, mode: "create", prefillFrom: original });
    } else if (original.documentType === "vaccination_certificate") {
      setVacEditor({ open: true, mode: "create", prefillFrom: original });
    } else if (
      original.documentType === "medical_leave" ||
      original.documentType === "medical_certificate" ||
      original.documentType === "specialist_referral"
    ) {
      setGeneralEditor({ open: true, kind: original.documentType, mode: "create", prefillFrom: original });
    }
  }

  return (
    <section
      className="chart-section-panel card cd-section"
      aria-labelledby="clinical-section-title"
    >
      <div className="cd-section-head">
        <div>
          <h2 id="clinical-section-title" tabIndex={-1}>
            Documentos clínicos
          </h2>
          <p className="small muted">
            Récipes, órdenes, reposos, constancias, referencias y consentimientos imprimibles.
          </p>
        </div>

        {canDraft && (
          <div className="group">
            <button
              type="button"
              className="btn btn--primary small-button"
              onClick={() =>
                setRxEditor({ open: true, mode: "create", prefillFrom: null })
              }
            >
              <Plus size={14} aria-hidden="true" />
              Nuevo récipe
            </button>
            <button
              type="button"
              className="btn small-button"
              onClick={() =>
                setOrderEditor({ open: true, mode: "create", prefillFrom: null })
              }
            >
              <FileText size={14} aria-hidden="true" />
              Nueva orden
            </button>
            <button
              type="button"
              className="btn small-button"
              onClick={() =>
                setGeneralEditor({ open: true, kind: "medical_leave", mode: "create", prefillFrom: null })
              }
            >
              <Bed size={14} aria-hidden="true" />
              Reposo
            </button>
            <button
              type="button"
              className="btn small-button"
              onClick={() =>
                setGeneralEditor({ open: true, kind: "medical_certificate", mode: "create", prefillFrom: null })
              }
            >
              <Certificate size={14} aria-hidden="true" />
              Constancia
            </button>
            <button
              type="button"
              className="btn small-button"
              onClick={() =>
                setGeneralEditor({ open: true, kind: "specialist_referral", mode: "create", prefillFrom: null })
              }
            >
              <ArrowSquareOut size={14} aria-hidden="true" />
              Referencia
            </button>
            <button
              type="button"
              className="btn small-button"
              onClick={() =>
                setConsentEditor({ open: true, mode: "create", prefillFrom: null })
              }
            >
              <ShieldCheck size={14} aria-hidden="true" />
              Nuevo consentimiento
            </button>
            {pediatricsModuleActive && (
              <>
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() =>
                    setGuidanceEditor({ open: true, mode: "create", prefillFrom: null })
                  }
                >
                  <BookOpenText size={14} aria-hidden="true" />
                  Nueva guía para padres
                </button>
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() =>
                    setVacEditor({ open: true, mode: "create", prefillFrom: null })
                  }
                >
                  <Syringe size={14} aria-hidden="true" />
                  Certificado vacunal
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {initialAppointmentId && (
        <div className="notice cd-context-banner" role="status">
          <div>
            <strong>Contexto de cita vinculado</strong>
            <p className="small muted">
              {initialCreateType
                ? `Preparado para crear ${DOCUMENT_TYPE_SHORT_LABELS[initialCreateType].toLowerCase()} vinculado a la cita seleccionada.`
                : "Los nuevos borradores se vincularán por defecto a la cita seleccionada."}
            </p>
          </div>
          {onClearCreateIntent && (
            <button
              type="button"
              className="btn btn--subtle small-button"
              onClick={onClearCreateIntent}
            >
              <X size={14} aria-hidden="true" />
              Quitar vínculo
            </button>
          )}
        </div>
      )}

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {actionNotice && (
        <p className="notice small" role="status" aria-live="polite">
          {actionNotice}
        </p>
      )}

      <search className="cd-filter-bar" aria-label="Filtrar documentos clínicos">
        <div className="cd-filter-group" role="group" aria-label="Tipo de documento">
          {(
            [
              ["all", "Todos"],
              ["prescription", "Récipes"],
              ["diagnostic_order", "Órdenes"],
              ["medical_leave", "Reposos"],
              ["medical_certificate", "Constancias"],
              ["specialist_referral", "Referencias"],
              ...(pediatricsModuleActive || rows.some((r) => r.visible.documentType === "parent_guidance")
                ? ([["parent_guidance", "Guías padres"]] as const)
                : []),
              ...(pediatricsModuleActive || rows.some((r) => r.visible.documentType === "vaccination_certificate")
                ? ([["vaccination_certificate", "Cert. vacunación"]] as const)
                : []),
              ["informed_consent", "Consentimientos"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="btn cd-chip"
              aria-pressed={filter.documentType === value}
              onClick={() =>
                setFilter((prev) => ({ ...prev, documentType: value }))
              }
            >
              {label}
            </button>
          ))}
        </div>

        <div className="cd-filter-group" role="group" aria-label="Estado del documento">
          {(
            [
              ["all", "Todos"],
              ["draft", "Borrador"],
              ["issued", "Emitido"],
              ["superseded", "Sustituido"],
              ["voided", "Anulado"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="btn cd-chip"
              aria-pressed={filter.status === value}
              onClick={() => setFilter((prev) => ({ ...prev, status: value }))}
            >
              {label}
            </button>
          ))}
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            className="btn btn--subtle small-button"
            onClick={() => setFilter({ documentType: "all", status: "all" })}
          >
            Limpiar filtros
          </button>
        )}
      </search>

      {rows.length === 0 ? (
        <div className="cd-empty-state">
          <p className="muted">
            Aún no hay documentos clínicos registrados para este paciente.
          </p>
          {canDraft && (
            <div className="group">
              <button
                type="button"
                className="btn btn--primary small-button"
                onClick={() =>
                  setRxEditor({ open: true, mode: "create", prefillFrom: null })
                }
              >
                <Plus size={14} aria-hidden="true" />
                Nuevo récipe
              </button>
              <button
                type="button"
                className="btn small-button"
                onClick={() =>
                  setOrderEditor({ open: true, mode: "create", prefillFrom: null })
                }
              >
                <FileText size={14} aria-hidden="true" />
                Nueva orden
              </button>
              <button
                type="button"
                className="btn small-button"
                onClick={() =>
                  setGeneralEditor({ open: true, kind: "medical_leave", mode: "create", prefillFrom: null })
                }
              >
                <Bed size={14} aria-hidden="true" />
                Reposo
              </button>
              <button
                type="button"
                className="btn small-button"
                onClick={() =>
                  setGeneralEditor({ open: true, kind: "medical_certificate", mode: "create", prefillFrom: null })
                }
              >
                <Certificate size={14} aria-hidden="true" />
                Constancia
              </button>
              <button
                type="button"
                className="btn small-button"
                onClick={() =>
                  setGeneralEditor({ open: true, kind: "specialist_referral", mode: "create", prefillFrom: null })
                }
              >
                <ArrowSquareOut size={14} aria-hidden="true" />
                Referencia
              </button>
              <button
                type="button"
                className="btn small-button"
                onClick={() =>
                  setConsentEditor({ open: true, mode: "create", prefillFrom: null })
                }
              >
                <ShieldCheck size={14} aria-hidden="true" />
                Nuevo consentimiento
              </button>
              {pediatricsModuleActive && (
                <>
                  <button
                    type="button"
                    className="btn small-button"
                    onClick={() =>
                      setGuidanceEditor({ open: true, mode: "create", prefillFrom: null })
                    }
                  >
                    <BookOpenText size={14} aria-hidden="true" />
                    Nueva guía para padres
                  </button>
                  <button
                    type="button"
                    className="btn small-button"
                    onClick={() =>
                      setVacEditor({ open: true, mode: "create", prefillFrom: null })
                    }
                  >
                    <Syringe size={14} aria-hidden="true" />
                    Certificado vacunal
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <div className="cd-empty-state">
          <p className="muted">Ningún documento coincide con los filtros activos.</p>
          <button
            type="button"
            className="btn btn--subtle small-button"
            onClick={() => setFilter({ documentType: "all", status: "all" })}
          >
            Limpiar filtros
          </button>
        </div>
      ) : (
        <div className="cd-master-detail">
          <ol className="cd-master-list" aria-label="Lista de documentos clínicos">
            {filtered.map((item) => {
              const doc = item.visible;
              const isSelected = selectedView?.documentId === item.documentId;
              const dateIso = documentDateOf(doc);
              return (
                <li key={item.documentId}>
                  <button
                    type="button"
                    className="cd-master-item"
                    aria-pressed={isSelected}
                    onClick={() => onSelectId(item.documentId)}
                  >
                    <div className="cd-master-item-top">
                      <strong className="tabular">{documentTitleOf(doc)}</strong>
                      <StatusBadge status={doc.status} />
                    </div>
                    <div className="cd-master-item-meta small muted">
                      <span>{DOCUMENT_TYPE_SHORT_LABELS[doc.documentType]}</span>
                      <span>{itemSummaryLabel(doc)}</span>
                      {dateIso && (
                        <time className="tabular" dateTime={dateIso}>
                          {formatClinicalKnownDate(dateIso, doc.issuedTimeZone ?? zone)}
                        </time>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>

          {selectedView && (
            <div className="cd-detail-pane">
              {selectedView.visible.status === "superseded" && (
                <div className="notice cd-chain-banner" role="status">
                  <div>
                    <ArrowsLeftRight size={16} aria-hidden="true" />
                    <span>Este documento fue sustituido por una versión posterior.</span>
                  </div>
                  {selectedView.visible.supersededByDocumentId && (
                    <button
                      type="button"
                      className="btn btn--subtle small-button"
                      onClick={() =>
                        onSelectId(selectedView.visible.supersededByDocumentId)
                      }
                    >
                      Ver documento sustituto
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}

              {selectedView.visible.supersedesDocumentId && (
                <div className="notice cd-chain-banner small" role="status">
                  <span>Sustituye a un documento anterior.</span>
                  <button
                    type="button"
                    className="btn btn--subtle small-button"
                    onClick={() =>
                      onSelectId(selectedView.visible.supersedesDocumentId)
                    }
                  >
                    Ver documento anterior
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
              )}

              {selectedView.visible.status === "voided" && (
                <div className="notice cd-chain-banner" role="status">
                  <div>
                    <WarningCircle size={16} aria-hidden="true" />
                    <span>
                      Documento anulado
                      {selectedView.visible.voidReason
                        ? ` — Motivo: ${selectedView.visible.voidReason}`
                        : "."}
                    </span>
                  </div>
                </div>
              )}

              <div className="cd-detail-actions" role="group" aria-label="Acciones del documento">
                {selectedView.visible.status === "draft" && canDraft && (
                  <button
                    type="button"
                    className="btn small-button"
                    onClick={() => {
                      if (selectedView.visible.documentType === "prescription") {
                        setRxEditor({ open: true, mode: "edit", prefillFrom: null });
                      } else if (selectedView.visible.documentType === "informed_consent") {
                        setConsentEditor({ open: true, mode: "edit", prefillFrom: null });
                      } else if (selectedView.visible.documentType === "parent_guidance") {
                        setGuidanceEditor({ open: true, mode: "edit", prefillFrom: null });
                      } else if (selectedView.visible.documentType === "vaccination_certificate") {
                        setVacEditor({ open: true, mode: "edit", prefillFrom: null });
                      } else if (
                        selectedView.visible.documentType === "medical_leave" ||
                        selectedView.visible.documentType === "medical_certificate" ||
                        selectedView.visible.documentType === "specialist_referral"
                      ) {
                        setGeneralEditor({
                          open: true,
                          kind: selectedView.visible.documentType,
                          mode: "edit",
                          prefillFrom: null,
                        });
                      } else {
                        setOrderEditor({ open: true, mode: "edit", prefillFrom: null });
                      }
                    }}
                  >
                    <NotePencil size={14} aria-hidden="true" />
                    Editar borrador
                  </button>
                )}

                {selectedView.visible.status === "draft" && isOwner && (
                  <button
                    type="button"
                    className="btn btn--primary small-button"
                    onClick={() => setEmitOpen(true)}
                  >
                    <PaperPlaneTilt size={14} aria-hidden="true" />
                    Emitir
                  </button>
                )}

                {selectedView.visible.status === "issued" && isOwner && (
                  <>
                    <button
                      type="button"
                      className="btn small-button"
                      onClick={() => setSupersedeOpen(true)}
                    >
                      <ArrowsLeftRight size={14} aria-hidden="true" />
                      Sustituir
                    </button>
                    <button
                      type="button"
                      className="btn small-button"
                      onClick={() => setVoidOpen(true)}
                    >
                      <Prohibit size={14} aria-hidden="true" />
                      Anular
                    </button>
                    {canShareDocumentInHub(selectedView.visible.documentType) ? (
                      <button
                        type="button"
                        className="btn small-button"
                        onClick={() => setGrantsOpen(true)}
                      >
                        <Key size={14} aria-hidden="true" />
                        Accesos del paciente
                      </button>
                    ) : (
                      <span className="badge" data-tone="neutral">
                        <ShieldCheck size={14} aria-hidden="true" />
                        Privado (sin Portal)
                      </span>
                    )}
                  </>
                )}

                <button
                  type="button"
                  className="btn btn--subtle small-button"
                  onClick={() => setHistoryOpen(true)}
                >
                  <ClockCounterClockwise size={14} aria-hidden="true" />
                  Historial
                </button>
              </div>

              <ClinicalDocumentPreview
                view={selectedView}
                patientName={patientName}
                identityLine={identityLine}
                zone={zone}
                onChanged={onChanged}
              />
            </div>
          )}
        </div>
      )}

      <ClinicalPrescriptionEditorModal
        open={rxEditor.open}
        patientId={patientId}
        birthDate={birthDate}
        zone={zone}
        mode={rxEditor.mode}
        editingView={rxEditor.mode === "edit" ? selectedView : null}
        prefillFrom={rxEditor.prefillFrom}
        initialAppointmentId={initialAppointmentId}
        appointments={appointments}
        encounters={encounters}
        measurements={measurements}
        dentistryModuleActive={dentistryModuleActive}
        onClose={() => {
          setRxEditor({ open: false, mode: "create", prefillFrom: null });
          if (initialCreateType === "prescription") onClearCreateIntent?.();
        }}
        onSaved={(saved, msg) => void handleDraftSaved(saved, msg)}
      />

      <ClinicalDiagnosticOrderEditorModal
        open={orderEditor.open}
        patientId={patientId}
        zone={zone}
        mode={orderEditor.mode}
        editingView={orderEditor.mode === "edit" ? selectedView : null}
        prefillFrom={orderEditor.prefillFrom}
        initialAppointmentId={initialAppointmentId}
        appointments={appointments}
        encounters={encounters}
        onClose={() => {
          setOrderEditor({ open: false, mode: "create", prefillFrom: null });
          if (initialCreateType === "diagnostic_order") onClearCreateIntent?.();
        }}
        onSaved={(saved, msg) => void handleDraftSaved(saved, msg)}
      />

      <ClinicalInformedConsentEditorModal
        open={consentEditor.open}
        patientId={patientId}
        zone={zone}
        mode={consentEditor.mode}
        editingView={consentEditor.mode === "edit" ? selectedView : null}
        prefillFrom={consentEditor.prefillFrom}
        initialAppointmentId={initialAppointmentId}
        appointments={appointments}
        encounters={encounters}
        onClose={() => {
          setConsentEditor({ open: false, mode: "create", prefillFrom: null });
          if (initialCreateType === "informed_consent") onClearCreateIntent?.();
        }}
        onSaved={(saved, msg) => void handleDraftSaved(saved, msg)}
      />

      <ClinicalParentGuidanceEditorModal
        open={guidanceEditor.open}
        patientId={patientId}
        birthDate={birthDate}
        zone={zone}
        mode={guidanceEditor.mode}
        editingView={guidanceEditor.mode === "edit" ? selectedView : null}
        prefillFrom={guidanceEditor.prefillFrom}
        initialAppointmentId={initialAppointmentId}
        appointments={appointments}
        encounters={encounters}
        onClose={() => {
          setGuidanceEditor({ open: false, mode: "create", prefillFrom: null });
          if (initialCreateType === "parent_guidance") onClearCreateIntent?.();
        }}
        onSaved={(saved, msg) => void handleDraftSaved(saved, msg)}
      />

      <ClinicalVaccinationCertificateEditorModal
        open={vacEditor.open}
        patientId={patientId}
        zone={zone}
        locationCountry={locationCountry}
        mode={vacEditor.mode}
        editingView={vacEditor.mode === "edit" ? selectedView : null}
        prefillFrom={vacEditor.prefillFrom}
        initialAppointmentId={initialAppointmentId}
        appointments={appointments}
        encounters={encounters}
        onClose={() => {
          setVacEditor({ open: false, mode: "create", prefillFrom: null });
          if (initialCreateType === "vaccination_certificate") onClearCreateIntent?.();
        }}
        onSaved={(saved, msg) => void handleDraftSaved(saved, msg)}
      />

      <ClinicalGeneralDocumentEditorModal
        open={generalEditor.open}
        kind={generalEditor.kind}
        patientId={patientId}
        zone={zone}
        mode={generalEditor.mode}
        editingView={generalEditor.mode === "edit" ? selectedView : null}
        prefillFrom={generalEditor.prefillFrom}
        initialAppointmentId={initialAppointmentId}
        encounters={encounters}
        onClose={() => {
          setGeneralEditor({ open: false, kind: "medical_leave", mode: "create", prefillFrom: null });
          if (
            initialCreateType === "medical_leave" ||
            initialCreateType === "medical_certificate" ||
            initialCreateType === "specialist_referral"
          ) {
            onClearCreateIntent?.();
          }
        }}
        onSaved={(saved, msg) => void handleDraftSaved(saved, msg)}
      />

      <EmitDocumentModal
        open={emitOpen}
        view={selectedView}
        identifiers={identifiers}
        onClose={() => setEmitOpen(false)}
        onCompleted={(msg) => void handleLifecycleCompleted(msg)}
      />

      <SupersedeDocumentModal
        open={supersedeOpen}
        view={selectedView}
        allRows={rows}
        canCreateReplacement={
          canDraft &&
          ((selectedView?.visible.documentType !== "parent_guidance" &&
            selectedView?.visible.documentType !== "vaccination_certificate") ||
            pediatricsModuleActive)
        }
        onCreateReplacementDraft={handleCreateReplacementDraft}
        onClose={() => setSupersedeOpen(false)}
        onCompleted={(msg) => void handleLifecycleCompleted(msg)}
      />

      <VoidDocumentModal
        open={voidOpen}
        view={selectedView}
        onClose={() => setVoidOpen(false)}
        onCompleted={(msg) => void handleLifecycleCompleted(msg)}
      />

      <DocumentHistoryModal
        open={historyOpen}
        view={selectedView}
        zone={zone}
        onClose={() => setHistoryOpen(false)}
      />

      <DocumentGrantsModal
        open={grantsOpen}
        view={selectedView}
        zone={zone}
        isOwner={isOwner}
        onClose={() => setGrantsOpen(false)}
      />
    </section>
  );
}
