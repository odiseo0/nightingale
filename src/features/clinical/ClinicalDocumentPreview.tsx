import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  ArrowsClockwise,
  CircleNotch,
  DownloadSimple,
  FilePdf,
  Printer,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  downloadClinicalDocumentArtifact,
  openClinicalDocumentArtifactPdf,
  retryClinicalDocumentArtifact,
  type ClinicalDocumentView,
  type CopyKind,
} from "../../shared/api/clinical-documents";
import { syncNow } from "../../shared/api/identity";
import { subscribeSyncUpdates } from "../../shared/api/sync-events";
import {
  ARTIFACT_STATUS_LABELS,
  COPY_KIND_LABELS,
  DOCUMENT_TYPE_LABELS,
  formatDocumentError,
  formatHeaderAddress,
} from "./document-helpers";
import { formatClinicalKnownDate } from "./record-helpers";

interface Props {
  view: ClinicalDocumentView;
  patientName: string;
  identityLine: string;
  zone: string;
  onChanged: () => Promise<void> | void;
}

const PRESCRIPTION_TABS: Array<{ kind: "pharmacy" | "patient"; label: string }> = [
  { kind: "pharmacy", label: "Copia farmacia" },
  { kind: "patient", label: "Copia paciente" },
];

export default function ClinicalDocumentPreview({
  view,
  patientName,
  identityLine,
  zone,
  onChanged,
}: Props) {
  const doc = view.visible;
  const isDraft = doc.status === "draft";
  const isPrescription = doc.documentType === "prescription";

  const tabBaseId = useId();
  const [activeRxTab, setActiveRxTab] = useState<"pharmacy" | "patient">("pharmacy");
  const tabRefs = useRef<Record<"pharmacy" | "patient", HTMLButtonElement | null>>({
    pharmacy: null,
    patient: null,
  });

  const activeDocIdRef = useRef(doc.id);
  activeDocIdRef.current = doc.id;
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;
  const activeObjectUrlsRef = useRef<string[]>([]);
  const requestGenRef = useRef(0);
  const busyRef = useRef(false);
  const [artifactBusy, setArtifactBusy] = useState<"open" | "download" | "retry" | null>(null);
  const [artifactNotice, setArtifactNotice] = useState<string | null>(null);
  const [artifactError, setArtifactError] = useState<string | null>(null);

  const revokeAllObjectUrls = () => {
    for (const url of activeObjectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    activeObjectUrlsRef.current = [];
  };

  useEffect(() => {
    requestGenRef.current += 1;
    setArtifactNotice(null);
    setArtifactError(null);
    busyRef.current = false;
    setArtifactBusy(null);
    return () => {
      requestGenRef.current += 1;
      revokeAllObjectUrls();
    };
  }, [doc.id]);

  const activeCopyKind: CopyKind = isPrescription
    ? activeRxTab
    : doc.documentType === "parent_guidance"
      ? "parent_guidance"
      : doc.documentType === "informed_consent"
        ? "informed_consent"
        : doc.documentType === "vaccination_certificate"
          ? "vaccination_certificate"
          : doc.documentType === "medical_leave"
            ? "medical_leave"
            : doc.documentType === "medical_certificate"
              ? "medical_certificate"
              : doc.documentType === "specialist_referral"
                ? "specialist_referral"
                : "diagnostic_order";
  const activeArtifact =
    doc.artifacts.find((item) => item.copyKind === activeCopyKind) ?? null;
  const isPendingArtifact = !isDraft && (!activeArtifact || activeArtifact.status === "pending");

  useEffect(() => {
    if (!isPendingArtifact) return;
    const unsubscribe = subscribeSyncUpdates(() => {
      void onChangedRef.current();
    });
    const backoffMs = [2500, 5000, 10000];
    let step = 0;
    let timerId: number | null = null;
    let cancelled = false;

    const scheduleNext = () => {
      if (cancelled || step >= backoffMs.length) return;
      const delay = backoffMs[step++];
      timerId = window.setTimeout(async () => {
        if (cancelled) return;
        try {
          await syncNow();
        } catch {
          /* silent background refresh when offline */
        }
        if (!cancelled) {
          await onChangedRef.current();
          scheduleNext();
        }
      }, delay);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      unsubscribe();
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [isPendingArtifact, doc.id, activeCopyKind]);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, current: "pharmacy" | "patient") {
    let next: "pharmacy" | "patient" | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      next = current === "pharmacy" ? "patient" : "pharmacy";
    } else if (event.key === "Home") {
      next = "pharmacy";
    } else if (event.key === "End") {
      next = "patient";
    }
    if (next) {
      event.preventDefault();
      setActiveRxTab(next);
      tabRefs.current[next]?.focus();
    }
  }

  async function handleOpenPdf() {
    if (busyRef.current || artifactBusy) return;
    const targetDocId = doc.id;
    const reqGen = ++requestGenRef.current;
    busyRef.current = true;
    setArtifactBusy("open");
    setArtifactError(null);
    setArtifactNotice(null);
    try {
      const result = await openClinicalDocumentArtifactPdf({
        documentId: targetDocId,
        copyKind: activeCopyKind,
      });
      if (requestGenRef.current !== reqGen || activeDocIdRef.current !== targetDocId) return;
      if (result.opened) {
        setArtifactNotice(`PDF abierto en el visor del sistema (${result.fileName}).`);
        if (isPendingArtifact) {
          void onChangedRef.current();
        }
      }
    } catch (err: unknown) {
      if (requestGenRef.current !== reqGen || activeDocIdRef.current !== targetDocId) return;
      setArtifactError(formatDocumentError(err));
    } finally {
      if (requestGenRef.current === reqGen && activeDocIdRef.current === targetDocId) {
        busyRef.current = false;
        setArtifactBusy(null);
      }
    }
  }

  async function handleDownloadPdf() {
    if (busyRef.current || artifactBusy) return;
    const targetDocId = doc.id;
    const reqGen = ++requestGenRef.current;
    busyRef.current = true;
    setArtifactBusy("download");
    setArtifactError(null);
    setArtifactNotice(null);
    try {
      const file = await downloadClinicalDocumentArtifact({
        documentId: targetDocId,
        copyKind: activeCopyKind,
      });
      if (requestGenRef.current !== reqGen || activeDocIdRef.current !== targetDocId) return;
      const blob = new Blob([new Uint8Array(file.bytes)], {
        type: file.contentType || "application/pdf",
      });
      const url = URL.createObjectURL(blob);
      activeObjectUrlsRef.current.push(url);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = file.fileName;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
        activeObjectUrlsRef.current = activeObjectUrlsRef.current.filter((item) => item !== url);
      }, 1000);
      setArtifactNotice(`PDF descargado (${file.fileName}).`);
      if (isPendingArtifact) {
        void onChangedRef.current();
      }
    } catch (err: unknown) {
      if (requestGenRef.current !== reqGen || activeDocIdRef.current !== targetDocId) return;
      setArtifactError(formatDocumentError(err));
    } finally {
      if (requestGenRef.current === reqGen && activeDocIdRef.current === targetDocId) {
        busyRef.current = false;
        setArtifactBusy(null);
      }
    }
  }

  async function handleRetryArtifact() {
    if (busyRef.current || artifactBusy) return;
    const targetDocId = doc.id;
    const reqGen = ++requestGenRef.current;
    busyRef.current = true;
    setArtifactBusy("retry");
    setArtifactError(null);
    setArtifactNotice(null);
    try {
      await retryClinicalDocumentArtifact({
        documentId: targetDocId,
        copyKind: activeCopyKind,
      });
      if (requestGenRef.current !== reqGen || activeDocIdRef.current !== targetDocId) return;
      setArtifactNotice("Se solicitó regenerar el PDF. Actualizando estado…");
      await onChanged();
    } catch (err: unknown) {
      if (requestGenRef.current !== reqGen || activeDocIdRef.current !== targetDocId) return;
      setArtifactError(formatDocumentError(err));
    } finally {
      if (requestGenRef.current === reqGen && activeDocIdRef.current === targetDocId) {
        busyRef.current = false;
        setArtifactBusy(null);
      }
    }
  }

  const headerLine = doc.headerSnapshot ? formatHeaderAddress(doc.headerSnapshot) : "";
  const patientDisplay = doc.patientSnapshot?.fullName ?? patientName;
  const patientMeta =
    doc.patientSnapshot?.documentLabel ?? (identityLine || "Sin documento registrado");
  const professionalDisplay = doc.professionalSnapshot?.publicName ?? "Profesional titular";
  const issuedDisplay = doc.issuedDate
    ? formatClinicalKnownDate(doc.issuedDate, doc.issuedTimeZone ?? zone)
    : doc.issuedAt
      ? formatClinicalKnownDate(doc.issuedAt, doc.issuedTimeZone ?? zone)
      : null;

  return (
    <div className="cd-preview-wrap">
      {isPrescription && (
        <div
          className="cd-tablist"
          role="tablist"
          aria-label="Copias del récipe"
        >
          {PRESCRIPTION_TABS.map((tab) => {
            const selected = activeRxTab === tab.kind;
            return (
              <button
                key={tab.kind}
                ref={(el) => {
                  tabRefs.current[tab.kind] = el;
                }}
                id={`${tabBaseId}-${tab.kind}-tab`}
                type="button"
                role="tab"
                className="cd-tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveRxTab(tab.kind)}
                onKeyDown={(event) => handleTabKeyDown(event, tab.kind)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {!isDraft && (
        <section className="cd-artifact-strip" aria-label="Archivo PDF privado">
          <div className="cd-artifact-info">
            <FilePdf size={18} aria-hidden="true" />
            <div>
              <strong>{COPY_KIND_LABELS[activeCopyKind]}</strong>
              <p className="small muted">
                {activeArtifact
                  ? ARTIFACT_STATUS_LABELS[activeArtifact.status]
                  : "PDF pendiente de generación"}
                {activeArtifact?.lastErrorCode ? ` · Código: ${activeArtifact.lastErrorCode}` : ""}
              </p>
            </div>
          </div>

          <div className="group">
            {activeArtifact?.status === "ready" || isPendingArtifact ? (
              <>
                <button
                  type="button"
                  className="btn btn--primary small-button"
                  disabled={artifactBusy !== null}
                  onClick={() => void handleOpenPdf()}
                >
                  {artifactBusy === "open" ? (
                    <CircleNotch size={14} className="spin" aria-hidden="true" />
                  ) : (
                    <Printer size={14} aria-hidden="true" />
                  )}
                  {artifactBusy === "open" ? "Abriendo…" : "Abrir / imprimir PDF"}
                </button>
                <button
                  type="button"
                  className="btn small-button"
                  disabled={artifactBusy !== null}
                  onClick={() => void handleDownloadPdf()}
                >
                  {artifactBusy === "download" ? (
                    <CircleNotch size={14} className="spin" aria-hidden="true" />
                  ) : (
                    <DownloadSimple size={14} aria-hidden="true" />
                  )}
                  {artifactBusy === "download" ? "Descargando…" : "Descargar PDF"}
                </button>
                {isPendingArtifact && (
                  <button
                    type="button"
                    className="btn btn--subtle small-button"
                    disabled={artifactBusy !== null}
                    onClick={() => void onChanged()}
                  >
                    <ArrowsClockwise size={14} aria-hidden="true" />
                    Actualizar estado
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                className="btn small-button"
                disabled={artifactBusy !== null}
                onClick={() => void handleRetryArtifact()}
              >
                {artifactBusy === "retry" ? (
                  <CircleNotch size={14} className="spin" aria-hidden="true" />
                ) : (
                  <ArrowsClockwise size={14} aria-hidden="true" />
                )}
                {artifactBusy === "retry" ? "Reintentando…" : "Reintentar PDF"}
              </button>
            )}
          </div>
        </section>
      )}

      {artifactError && (
        <p className="notice small" role="alert">
          {artifactError}
        </p>
      )}
      {artifactNotice && (
        <p className="notice small" role="status" aria-live="polite">
          {artifactNotice}
        </p>
      )}

      <article className="cd-sheet" aria-label="Vista previa del documento clínico">
        {isDraft && (
          <div className="cd-draft-banner" role="status">
            <WarningCircle size={18} aria-hidden="true" />
            <span>BORRADOR — NO EMITIDO</span>
          </div>
        )}

        <header className="cd-sheet-header">
          <div>
            <p className="cd-sheet-eyebrow">
              {doc.headerSnapshot?.displayName ?? "Nightingale · Vista previa de borrador"}
            </p>
            <h3 className="cd-sheet-title">{DOCUMENT_TYPE_LABELS[doc.documentType]}</h3>
            {headerLine ? (
              <p className="small muted">{headerLine}</p>
            ) : isDraft ? (
              <p className="small muted">
                Los datos de sede, número oficial y código de verificación se fijan al emitir.
              </p>
            ) : null}
          </div>

          <div className="cd-sheet-meta">
            {doc.documentNumber && (
              <p className="cd-doc-number tabular">{doc.documentNumber}</p>
            )}
            {issuedDisplay && (
              <p className="small muted tabular">Fecha de emisión: {issuedDisplay}</p>
            )}
            {isPrescription && (
              <p className="small cd-copy-tag">{COPY_KIND_LABELS[activeCopyKind]}</p>
            )}
          </div>
        </header>

        <dl className="cd-sheet-parties">
          <div>
            <dt>Paciente</dt>
            <dd>
              <strong>{patientDisplay}</strong>
              <span className="small muted">{patientMeta}</span>
            </dd>
          </div>
          <div>
            <dt>Profesional</dt>
            <dd>
              <strong>{professionalDisplay}</strong>
            </dd>
          </div>
        </dl>

        {isPrescription ? (
          PRESCRIPTION_TABS.map((tab) => {
            const isActive = activeRxTab === tab.kind;
            return (
              <div
                key={tab.kind}
                role="tabpanel"
                aria-labelledby={`${tabBaseId}-${tab.kind}-tab`}
                hidden={!isActive}
                tabIndex={isActive ? 0 : undefined}
              >
                <div className="cd-panel-body">
                  {doc.prescriptionItems.length === 0 ? (
                    <p className="muted">Sin medicamentos registrados.</p>
                  ) : tab.kind === "pharmacy" ? (
                    <ol className="cd-rx-list">
                      {doc.prescriptionItems.map((item) => (
                        <li key={item.id} className="cd-rx-item">
                          <div className="cd-rx-item-head">
                            <strong>
                              <span className="tabular">{item.position}.</span>{" "}
                              {item.medicationName}
                            </strong>
                            {(item.strength || item.dosageForm || item.quantity) && (
                              <span className="small muted">
                                {[item.strength, item.dosageForm, item.quantity ? `Cant.: ${item.quantity}` : null]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <>
                      {(() => {
                        const fixedItems = doc.prescriptionItems.filter(
                          (item) => item.scheduleKind !== "conditional",
                        );
                        const conditionalItems = doc.prescriptionItems.filter(
                          (item) => item.scheduleKind === "conditional",
                        );
                        const renderPatientItem = (item: (typeof doc.prescriptionItems)[number]) => (
                          <li key={item.id} className="cd-rx-item">
                            <div className="cd-rx-item-head">
                              <strong>
                                <span className="tabular">{item.position}.</span>{" "}
                                {item.medicationName}
                              </strong>
                              {(item.strength || item.bottlesCount) && (
                                <span className="small muted tabular-nums">
                                  {[
                                    item.strength,
                                    item.bottlesCount ? `${item.bottlesCount} frasco(s)` : null,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                              )}
                            </div>
                            {item.scheduleKind === "conditional" && item.conditionText && (
                              <p className="small">
                                <span className="badge" data-tone="amber">
                                  Condicional
                                </span>{" "}
                                {item.conditionText}
                              </p>
                            )}
                            <p className="cd-prose">{item.dosageInstructions}</p>
                            {(item.route || item.frequency || item.duration) && (
                              <p className="small muted">
                                {[
                                  item.route ? `Vía: ${item.route}` : null,
                                  item.frequency ? `Frecuencia: ${item.frequency}` : null,
                                  item.duration ? `Duración: ${item.duration}` : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            )}
                            {(item.weightKgBasis || item.mgPerKgBasis) && (
                              <p className="small muted tabular-nums">
                                Referencia ponderal:{" "}
                                {[
                                  item.weightKgBasis ? `${item.weightKgBasis} kg` : null,
                                  item.mgPerKgBasis
                                    ? `${item.mgPerKgBasis} ${
                                        item.doseBasisMode === "per_dose"
                                          ? "mg/kg/dosis"
                                          : "mg/kg/día"
                                      }`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            )}
                            {item.itemNotes && (
                              <p className="small cd-prose">Nota: {item.itemNotes}</p>
                            )}
                          </li>
                        );

                        return (
                          <div className="cd-panel-body">
                            {fixedItems.length > 0 && (
                              <section aria-label="Medicamentos de horario fijo">
                                <h4 className="cd-rx-group-title">Medicamentos de horario fijo</h4>
                                <ol className="cd-rx-list">{fixedItems.map(renderPatientItem)}</ol>
                              </section>
                            )}
                            {conditionalItems.length > 0 && (
                              <section aria-label="Medicamentos condicionales">
                                <h4 className="cd-rx-group-title">
                                  Medicamentos condicionales (solo si aplica)
                                </h4>
                                <ol className="cd-rx-list">
                                  {conditionalItems.map(renderPatientItem)}
                                </ol>
                              </section>
                            )}
                          </div>
                        );
                      })()}
                    </>
                  )}

                  {tab.kind === "patient" && doc.generalInstructions && (
                    <div className="cd-instructions-box">
                      <h4>Indicaciones generales</h4>
                      <p className="cd-prose">{doc.generalInstructions}</p>
                    </div>
                  )}

                  {tab.kind === "patient" && doc.safetyNettingNotes && (
                    <div className="cd-instructions-box">
                      <h4>Signos de alarma (safety-netting)</h4>
                      <p className="cd-prose">{doc.safetyNettingNotes}</p>
                    </div>
                  )}

                  {tab.kind === "patient" && doc.anticipatoryGuidanceNotes && (
                    <div className="cd-instructions-box">
                      <h4>Guías anticipatorias</h4>
                      <p className="cd-prose">{doc.anticipatoryGuidanceNotes}</p>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        ) : doc.documentType === "parent_guidance" ? (
          <div className="cd-panel-body">
            {doc.safetyNettingNotes && (
              <div className="cd-instructions-box">
                <h4>Signos de alarma (safety-netting)</h4>
                <p className="cd-prose">{doc.safetyNettingNotes}</p>
              </div>
            )}

            {doc.anticipatoryGuidanceNotes && (
              <div className="cd-instructions-box">
                <h4>Guías anticipatorias</h4>
                <p className="cd-prose">{doc.anticipatoryGuidanceNotes}</p>
              </div>
            )}

            {doc.generalInstructions && (
              <div className="cd-instructions-box">
                <h4>Indicaciones generales</h4>
                <p className="cd-prose">{doc.generalInstructions}</p>
              </div>
            )}

            {!doc.safetyNettingNotes && !doc.anticipatoryGuidanceNotes && !doc.generalInstructions && (
              <p className="muted">Sin contenido clínico registrado en esta guía.</p>
            )}
          </div>
        ) : doc.documentType === "informed_consent" ? (
          <div className="cd-panel-body">
            <div className="cd-instructions-box">
              <h4>Procedimiento propuesto</h4>
              <p className="cd-prose">{doc.procedureName || "—"}</p>
            </div>

            {doc.teethFdi && doc.teethFdi.length > 0 && (
              <div className="cd-instructions-box">
                <h4>Piezas FDI involucradas</h4>
                <p className="cd-prose tabular-nums">{doc.teethFdi.join(", ")}</p>
              </div>
            )}

            <div className="cd-instructions-box">
              <h4>Riesgos específicos informados</h4>
              <p className="cd-prose">{doc.specificRisks || "—"}</p>
            </div>

            {doc.alternativesDiscussed && (
              <div className="cd-instructions-box">
                <h4>Alternativas explicadas</h4>
                <p className="cd-prose">{doc.alternativesDiscussed}</p>
              </div>
            )}

            {doc.generalInstructions && (
              <div className="cd-instructions-box">
                <h4>Indicaciones generales</h4>
                <p className="cd-prose">{doc.generalInstructions}</p>
              </div>
            )}
          </div>
        ) : doc.documentType === "vaccination_certificate" ? (
          <div className="cd-panel-body">
            <div className="cd-instructions-box">
              <h4>Esquema certificado</h4>
              <p className="cd-prose">
                {doc.scheduleProfile === "cdc_cdsi"
                  ? "CDC CDSi (2026)"
                  : "PAI Venezuela (MPPS) + SVPP (2026)"}
                {" · "}
                Privado (sin Portal del Paciente ni WhatsApp; QR mínimo no-PHI al emitir).
              </p>
            </div>

            {doc.guardianSnapshot && (
              <div className="cd-instructions-box">
                <h4>Representante legal / responsable</h4>
                <p className="cd-prose">
                  <strong>{doc.guardianSnapshot.fullName}</strong> (
                  {({
                    mother: "Madre",
                    father: "Padre",
                    legal_guardian: "Tutor legal",
                    grandparent: "Abuelo/a",
                    sibling: "Hermano/a",
                    relative: "Familiar",
                    other: "Otro responsable",
                  } as Record<string, string>)[doc.guardianSnapshot.relationshipKind] ??
                    doc.guardianSnapshot.relationshipKind}
                  )
                  {doc.guardianSnapshot.documentLabel
                    ? ` · ${doc.guardianSnapshot.documentLabel}`
                    : ""}
                  {doc.guardianSnapshot.phone ? ` · ${doc.guardianSnapshot.phone}` : ""}
                </p>
              </div>
            )}

            {doc.vaccinationSnapshot ? (
              <>
                <div className="table-scroll" tabIndex={0} role="region" aria-label="Dosis válidas certificadas">
                  <table className="data-table cd-order-table data-table--cards">
                    <thead>
                      <tr>
                        <th scope="col">Fecha</th>
                        <th scope="col">Vacuna</th>
                        <th scope="col">CVX</th>
                        <th scope="col">Lote</th>
                        <th scope="col">Vía / Sitio</th>
                      </tr>
                    </thead>
                    <tbody>
                      {doc.vaccinationSnapshot.doses.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="muted">
                            Sin dosis válidas registradas al momento de emitir.
                          </td>
                        </tr>
                      ) : (
                        doc.vaccinationSnapshot.doses.map((dose) => (
                          <tr key={dose.immunizationId}>
                            <td className="tabular-nums" data-label="Fecha">
                              {dose.occurrenceDate}
                            </td>
                            <th scope="row">{dose.vaccineName}</th>
                            <td className="tabular-nums" data-label="CVX">
                              {dose.cvxCode || "—"}
                            </td>
                            <td data-label="Lote">{dose.lotNumber || "—"}</td>
                            <td data-label="Vía / Sitio">
                              {[dose.route, dose.bodySite].filter(Boolean).join(" / ") || "—"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {doc.vaccinationSnapshot.vaccinationSummary.length > 0 && (
                  <div className="table-scroll" tabIndex={0} role="region" aria-label="Resumen de cobertura del esquema">
                    <table className="data-table cd-order-table data-table--cards">
                      <thead>
                        <tr>
                          <th scope="col">Antígeno</th>
                          <th scope="col">Programa</th>
                          <th scope="col">Dosis</th>
                          <th scope="col">Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {doc.vaccinationSnapshot.vaccinationSummary.map((series) => (
                          <tr key={series.antigen}>
                            <th scope="row">{series.label}</th>
                            <td data-label="Programa">
                              {series.programTier === "pai_mpps"
                                ? "PAI MPPS"
                                : series.programTier === "svpp_complementary"
                                  ? "SVPP"
                                  : "Estándar"}
                            </td>
                            <td className="tabular-nums" data-label="Dosis">
                              {series.validDosesRecorded}/{series.targetDoses}
                            </td>
                            <td data-label="Estado">
                              {({
                                complete: "Completo",
                                due_now: "Corresponde ahora",
                                catch_up_due: "Catch-up (sin reiniciar)",
                                upcoming: "Próxima dosis",
                                aged_out: "Fuera de ventana",
                                contraindicated: "Contraindicada",
                              } as Record<string, string>)[series.status] ?? series.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : (
              <p className="muted">
                Borrador sin instantánea congelada. Al emitir en línea, Nightingale API
                fijará las dosis válidas registradas, los datos del representante legal y el
                resumen de cobertura bajo un número oficial VAC-YYYY-000001.
              </p>
            )}

            {doc.generalInstructions && (
              <div className="cd-instructions-box">
                <h4>Observaciones generales</h4>
                <p className="cd-prose">{doc.generalInstructions}</p>
              </div>
            )}
          </div>
        ) : doc.documentType === "medical_leave" ? (
          <div className="cd-panel-body">
            <div className="cd-instructions-box">
              <h4>Reposo médico</h4>
              <p className="cd-prose tabular">
                Ámbito:{" "}
                {({
                  work: "Laboral",
                  school: "Escolar / académico",
                  physical_activity: "Actividad física",
                  other: "Otro",
                } as Record<string, string>)[doc.medicalLeave?.scope ?? "work"] ?? "Laboral"}
                {doc.medicalLeave
                  ? ` · Del ${formatClinicalKnownDate(doc.medicalLeave.startDate, doc.issuedTimeZone ?? zone)} al ${formatClinicalKnownDate(doc.medicalLeave.endDate, doc.issuedTimeZone ?? zone)} (${doc.medicalLeave.restDays} ${doc.medicalLeave.restDays === 1 ? "día" : "días"} inclusive)`
                  : ""}
              </p>
            </div>
            {doc.medicalLeave?.includeDiagnosis && doc.medicalLeave.diagnosisText && (
              <div className="cd-instructions-box">
                <h4>Diagnóstico incluido</h4>
                <p className="cd-prose">{doc.medicalLeave.diagnosisText}</p>
              </div>
            )}
            {doc.medicalLeave?.recommendations && (
              <div className="cd-instructions-box">
                <h4>Recomendaciones</h4>
                <p className="cd-prose">{doc.medicalLeave.recommendations}</p>
              </div>
            )}
          </div>
        ) : doc.documentType === "medical_certificate" ? (
          <div className="cd-panel-body">
            <div className="cd-instructions-box">
              <h4>Propósito</h4>
              <p className="cd-prose">{doc.medicalCertificate?.purpose || "—"}</p>
            </div>
            {doc.medicalCertificate?.recipient && (
              <div className="cd-instructions-box">
                <h4>Destinatario</h4>
                <p className="cd-prose">{doc.medicalCertificate.recipient}</p>
              </div>
            )}
            <div className="cd-instructions-box">
              <h4>Texto de la constancia</h4>
              <p className="cd-prose">{doc.medicalCertificate?.certificateBody || "—"}</p>
            </div>
          </div>
        ) : doc.documentType === "specialist_referral" ? (
          <div className="cd-panel-body">
            <div className="cd-instructions-box">
              <h4>Especialidad destino</h4>
              <p className="cd-prose">
                {doc.specialistReferral?.targetSpecialty || "—"}
                {doc.specialistReferral?.targetProfessionalName
                  ? ` · ${doc.specialistReferral.targetProfessionalName}`
                  : ""}
                {" · Prioridad: "}
                {({
                  routine: "Rutinaria",
                  priority: "Prioritaria",
                  urgent: "Urgente",
                } as Record<string, string>)[doc.specialistReferral?.priority ?? "routine"] ?? "Rutinaria"}
              </p>
            </div>
            <div className="cd-instructions-box">
              <h4>Motivo de referencia</h4>
              <p className="cd-prose">{doc.specialistReferral?.referralReason || "—"}</p>
            </div>
            {doc.specialistReferral?.clinicalSummary && (
              <div className="cd-instructions-box">
                <h4>Resumen clínico</h4>
                <p className="cd-prose">{doc.specialistReferral.clinicalSummary}</p>
              </div>
            )}
            {doc.specialistReferral?.studiesSummary && (
              <div className="cd-instructions-box">
                <h4>Estudios relevantes</h4>
                <p className="cd-prose">{doc.specialistReferral.studiesSummary}</p>
              </div>
            )}
          </div>
        ) : (
          <div className="cd-panel-body">
            {doc.clinicalReason && (
              <div className="cd-instructions-box">
                <h4>Motivo clínico</h4>
                <p className="cd-prose">{doc.clinicalReason}</p>
              </div>
            )}

            <div className="table-scroll" tabIndex={0} role="region" aria-label="Exámenes solicitados">
              <table className="data-table cd-order-table data-table--cards">
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Examen</th>
                    <th scope="col">Indicaciones / notas</th>
                  </tr>
                </thead>
                <tbody>
                  {doc.diagnosticOrderItems.map((item) => (
                    <tr key={item.id}>
                      <td className="tabular" data-label="#">{item.position}</td>
                      <th scope="row">{item.examName}</th>
                      <td data-label="Indicaciones / notas">{item.itemNotes || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {doc.generalInstructions && (
              <div className="cd-instructions-box">
                <h4>Indicaciones generales</h4>
                <p className="cd-prose">{doc.generalInstructions}</p>
              </div>
            )}
          </div>
        )}

        <footer className="cd-sheet-footer">
          <div className="cd-signature-block">
            <span className="cd-signature-line" aria-hidden="true" />
            <p className="small">Firma y sello manuscrito del profesional</p>
            {doc.professionalSnapshot?.publicName && (
              <p className="small muted">{doc.professionalSnapshot.publicName}</p>
            )}
            {doc.professionalSnapshot?.professionalSubtitle && (
              <p className="small muted">{doc.professionalSnapshot.professionalSubtitle}</p>
            )}
            {(doc.professionalSnapshot?.specialtyTitle ||
              doc.professionalSnapshot?.licenseMpps ||
              doc.professionalSnapshot?.medicalBoardNumber) && (
              <p className="small muted tabular">
                {[
                  doc.professionalSnapshot.specialtyTitle,
                  doc.professionalSnapshot.licenseMpps
                    ? `MPPS ${doc.professionalSnapshot.licenseMpps}`
                    : null,
                  doc.professionalSnapshot.medicalBoardNumber
                    ? `CM ${doc.professionalSnapshot.medicalBoardNumber}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>
          <p className="small muted">
            {isDraft ? "Pendiente de emisión" : COPY_KIND_LABELS[activeCopyKind]}
          </p>
        </footer>
      </article>
    </div>
  );
}
