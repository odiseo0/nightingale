import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useBlocker, useNavigate, useParams } from "react-router-dom";
import { CircleNotch, PencilSimple } from "@phosphor-icons/react";
import { PatientRecordHeader } from "./PatientRecordHeader";
import Modal from "../../components/primitives/Modal";
import { getAccountView } from "../../shared/api/account";
import { getClinicalAccess } from "../../shared/api/clinical";
import {
  baseOfPatient,
  getContact,
  getPatient,
  listPatientContacts,
  listPatientIdentifiers,
  setPatientProfileStatus,
  visibleOf,
  type ContactState,
  type EntityRow,
  type ProfileState,
} from "../../shared/api/patients";
import { formatPatientDisplayName } from "../../shared/ui/format";
import { useKeyboardShortcuts } from "../../shared/ui/useKeyboardShortcuts";
import { civilToday, mutationErrorMessage } from "../appointments/presentation";
import {
  formatAdministrativeExactAge,
  formatMedicalRecordNumber,
  PEDIATRIC_AGE_STAGE_LABELS,
  pediatricAgeStageOf,
} from "./directory-helpers";
import PatientForm, { type PatientFormEditSeed } from "./PatientForm";
import { isNoActiveAccountError } from "../settings/NoActiveAccountState";

type Phase = "loading" | "ready" | "no-session" | "error";

/** Edición administrativa de paciente existente sobre el formulario único PatientForm. */
export default function PatientEditorPage() {
  const navigate = useNavigate();
  const { patientId: editPatientId } = useParams<{ patientId: string }>();

  const [phase, setPhase] = useState<Phase>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [zone, setZone] = useState("UTC");
  const [pediatricsActive, setPediatricsActive] = useState(false);
  const [canReadClinical, setCanReadClinical] = useState(false);
  const [editSeed, setEditSeed] = useState<PatientFormEditSeed | null>(null);
  const [profileRow, setProfileRow] = useState<EntityRow<ProfileState> | null>(null);
  const [statusConfirm, setStatusConfirm] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const formRef = useRef<HTMLFormElement>(null);
  const dirtyRef = useRef(false);
  const savedRef = useRef(false);
  const statusSavingRef = useRef(false);
  const statusCancelBtnRef = useRef<HTMLButtonElement>(null);
  const blockerSafeBtnRef = useRef<HTMLButtonElement>(null);

  dirtyRef.current = dirty;

  useKeyboardShortcuts([
    {
      key: "s",
      ctrlOrMeta: true,
      allowInInputs: true,
      allowInDialog: false,
      enabled: phase === "ready",
      handler: () => {
        if (!dirtyRef.current || saving || statusConfirm) return;
        formRef.current?.requestSubmit();
      },
    },
  ]);

  const blocker = useBlocker(() => dirtyRef.current && !savedRef.current);

  useEffect(() => {
    if (statusConfirm) {
      statusCancelBtnRef.current?.focus({ preventScroll: true });
    }
  }, [statusConfirm]);

  useEffect(() => {
    if (!dirty || savedRef.current) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!editPatientId) return;
    let cancelled = false;
    setPhase("loading");
    setLoadError(null);
    setStatusConfirm(false);
    setStatusMessage(null);
    setStatusError(null);
    setDirty(false);
    savedRef.current = false;

    async function loadScreen() {
      try {
        const [screen, clinical, row, idRows, relRows] = await Promise.all([
          getAccountView(),
          getClinicalAccess().catch(() => null),
          getPatient(editPatientId!),
          listPatientIdentifiers(editPatientId!),
          listPatientContacts({ patientId: editPatientId! }),
        ]);
        if (cancelled) return;

        const resolvedZone = screen.account?.timeZone ?? "UTC";
        const mods = screen.account?.enabledSpecialtyModules ?? [];
        setZone(resolvedZone);
        setPediatricsActive(
          mods.includes("pediatrics") || mods.includes("pediatric_dentistry"),
        );

        if (clinical) {
          const hasAnyDocRead =
            clinical.clinicalDocumentPermissions?.clinicalDocumentsRead === "granted";
          const hasAnyRead =
            Object.values(clinical.clinicalPermissions).some((level) => level !== "none") ||
            hasAnyDocRead;
          setCanReadClinical(hasAnyRead);
        }

        const activeRelRow =
          relRows.find((r) => {
            const v = visibleOf(r);
            return v?.relationship.status === "active" && v.relationship.isResponsibleContact;
          }) ?? null;

        let fetchedContact: EntityRow<ContactState> | null = null;
        let failedContact = false;
        if (activeRelRow) {
          const relView = visibleOf(activeRelRow)!;
          try {
            fetchedContact = await getContact(relView.relationship.contactPersonId);
          } catch {
            failedContact = true;
          }
          if (cancelled) return;
        }

        setProfileRow(row);
        setEditSeed({
          patientId: editPatientId!,
          profileRow: row,
          identifierRows: idRows,
          relationshipRows: relRows,
          responsibleRow: activeRelRow,
          contactRow: fetchedContact,
          contactLoadFailed: failedContact,
        });
        setPhase("ready");
      } catch (error: unknown) {
        if (cancelled) return;
        if (isNoActiveAccountError(error)) {
          setPhase("no-session");
        } else {
          setLoadError(mutationErrorMessage(error) || "No se pudo cargar la ficha para editar.");
          setPhase("error");
        }
      }
    }

    void loadScreen();
    return () => {
      cancelled = true;
    };
  }, [editPatientId, reloadNonce]);

  if (!editPatientId) {
    return <Navigate to="/pacientes?registrar=1" replace />;
  }

  async function toggleStatus() {
    if (!editPatientId || !profileRow || statusSavingRef.current) return;
    statusSavingRef.current = true;
    setSaving(true);
    setStatusError(null);
    try {
      const state = visibleOf(profileRow);
      const next = state?.status === "active" ? "inactive" : "active";
      await setPatientProfileStatus({
        patientId: editPatientId,
        base: baseOfPatient(profileRow),
        status: next,
      });
      const refreshed = await getPatient(editPatientId);
      setProfileRow(refreshed);
      setEditSeed((prev) => (prev ? { ...prev, profileRow: refreshed } : prev));
      setStatusMessage(
        next === "inactive"
          ? "Ficha desactivada en este equipo. Las citas existentes no se cancelan."
          : "Ficha activada en este equipo.",
      );
    } catch (err: unknown) {
      setStatusError(mutationErrorMessage(err));
    } finally {
      statusSavingRef.current = false;
      setSaving(false);
      setStatusConfirm(false);
    }
  }

  if (phase === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando ficha del paciente…</p>
      </div>
    );
  }

  if (phase === "no-session") {
    return (
      <div className="state-block" role="alert">
        <p>No hay una sesión lista en este equipo.</p>
        <p className="muted">Activa una cuenta para editar pacientes y vuelve a intentarlo.</p>
        <button type="button" className="btn" onClick={() => setReloadNonce((n) => n + 1)}>
          Reintentar
        </button>
      </div>
    );
  }

  if (phase === "error" || !editSeed) {
    return (
      <div className="state-block" role="alert">
        <p>{loadError ?? "No se pudo cargar la ficha."}</p>
        <div className="toolbar">
          <button type="button" className="btn" onClick={() => setReloadNonce((n) => n + 1)}>
            Reintentar
          </button>
          <Link className="btn" to="/pacientes">
            Volver al directorio
          </Link>
        </div>
      </div>
    );
  }

  const profileState = profileRow ? visibleOf(profileRow) : null;
  const patientDisplayName = formatPatientDisplayName(profileState?.fullName ?? null);
  const todayCivil = civilToday(zone);
  const birthDate = profileState?.birthDate ?? "";
  const ageStage = pediatricAgeStageOf(birthDate, todayCivil);
  const ageExact = formatAdministrativeExactAge(birthDate, todayCivil);
  const mrn = formatMedicalRecordNumber(profileState?.medicalRecordNumber ?? null);

  return (
    <article className="patient-profile" aria-labelledby="page-title">
      <PatientRecordHeader
        patientId={editPatientId}
        patientName={patientDisplayName}
        activeTab="administrative"
        canReadClinical={canReadClinical}
        actionsAriaLabel="Navegación de la ficha"
        badges={
          <div className="profile-badges">
            <span className="badge" data-tone="neutral">
              Editando datos
            </span>
            {pediatricsActive && (
              <span className="badge tabular" data-tone={mrn.pending ? "amber" : "neutral"}>
                {mrn.pending ? "Pendiente de sincronizar" : mrn.text}
              </span>
            )}
            {pediatricsActive && birthDate && (
              <>
                <span className="badge tabular" data-tone="neutral">
                  {ageExact}
                </span>
                <span className="badge" data-tone="neutral">
                  {PEDIATRIC_AGE_STAGE_LABELS[ageStage]}
                </span>
              </>
            )}
            {profileState && profileState.status !== "active" && (
              <span className="badge" data-tone="neutral">
                Inactivo
              </span>
            )}
          </div>
        }
        actions={
          <Link className="btn profile-back-desktop" to={`/paciente/${editPatientId}?vista=datos`}>
            Volver a la ficha
          </Link>
        }
      />

      {statusError && (
        <div className="notice" role="alert">
          <p>{statusError}</p>
        </div>
      )}

      <PatientForm
        key={`${editSeed.patientId}:${reloadNonce}`}
        mode="edit"
        zone={zone}
        pediatricsActive={pediatricsActive}
        editSeed={editSeed}
        formRef={formRef}
        onDirtyChange={setDirty}
        onSavingChange={setSaving}
        onProfileRowChange={(updatedRow) => {
          setProfileRow(updatedRow);
          setEditSeed((prev) => (prev ? { ...prev, profileRow: updatedRow } : prev));
        }}
        onCancel={() => navigate(`/paciente/${editPatientId}?vista=datos`)}
        onSaved={() => {
          savedRef.current = true;
          dirtyRef.current = false;
          setDirty(false);
          navigate(`/paciente/${editPatientId}?vista=datos`);
        }}
        statusMessage={statusMessage}
        statusConfirmSlot={
          profileRow && statusConfirm ? (
            <div className="notice" role="alertdialog" aria-label="Confirmar cambio de estado">
              <p>
                {profileState?.status === "active"
                  ? "Desactivar la ficha no cancela sus citas. El cambio queda guardado en este equipo."
                  : "La ficha volverá a estar activa. El cambio queda guardado en este equipo."}
              </p>
              <div className="toolbar">
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={saving}
                  onClick={() => void toggleStatus()}
                >
                  Confirmar
                </button>
                <button
                  ref={statusCancelBtnRef}
                  type="button"
                  className="btn"
                  onClick={() => setStatusConfirm(false)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : null
        }
        leftActions={
          profileRow && !statusConfirm ? (
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => setStatusConfirm(true)}
            >
              <PencilSimple size={16} aria-hidden="true" />
              {profileState?.status === "active" ? "Desactivar ficha" : "Activar ficha"}
            </button>
          ) : null
        }
      />

      <Modal
        open={blocker.state === "blocked"}
        onClose={() => blocker.reset?.()}
        alert
        initialFocusRef={blockerSafeBtnRef}
        labelledBy="descartar-registro"
      >
        <h2 id="descartar-registro">Cambios sin guardar</h2>
        <p className="muted">Si sales ahora, los cambios sin guardar se perderán.</p>
        <div className="form-actions">
          <button
            ref={blockerSafeBtnRef}
            type="button"
            className="btn btn--primary"
            onClick={() => blocker.reset?.()}
          >
            Seguir editando
          </button>
          <button type="button" className="btn" onClick={() => blocker.proceed?.()}>
            Descartar y salir
          </button>
        </div>
      </Modal>
    </article>
  );
}
