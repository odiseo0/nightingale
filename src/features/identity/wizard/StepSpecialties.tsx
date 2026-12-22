import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, CheckCircle, CircleNotch, PlusCircle, Warning } from "@phosphor-icons/react";
import type { SpecialtyModule } from "../../../shared/api/account";
import {
  activateAccount,
  createPractice,
  extractIdentityErrorMessage,
  isSyncCycleComplete,
  syncNow,
  type AccountChoice,
} from "../../../shared/api/identity";
import { SPECIALTY_CLUSTERS, toggleSpecialtyModule } from "../../clinical/record-helpers";
import type { PracticeLocationDraft } from "./types";

interface StepSpecialtiesProps {
  practiceDraft: PracticeLocationDraft;
  modules: SpecialtyModule[];
  onModulesChange: (next: SpecialtyModule[]) => void;
  createdAccount: AccountChoice | null;
  onAccountCreated: (account: AccountChoice) => void;
  onBack: () => void;
  onCompleted: (result: { account: AccountChoice; syncOk: boolean }) => Promise<void>;
}

export default function StepSpecialties({
  practiceDraft,
  modules,
  onModulesChange,
  createdAccount,
  onAccountCreated,
  onBack,
  onCompleted,
}: StepSpecialtiesProps) {
  const baseId = useId();
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;

    submittingRef.current = true;
    setSubmitting(true);
    setErrorMessage(null);
    let account = createdAccount;
    try {
      if (!account) {
        account = await createPractice({
          displayName: practiceDraft.displayName.trim(),
          professionalName: practiceDraft.professionalName.trim(),
          timeZone: practiceDraft.timeZone.trim(),
          locationName: practiceDraft.locationName.trim(),
          locationAddress: practiceDraft.locationAddress.trim(),
          locationCountry: practiceDraft.locationCountry.trim().toUpperCase(),
          locationState: practiceDraft.locationState.trim(),
          locationCity: practiceDraft.locationCity.trim(),
          enabledSpecialtyModules: modules,
        });
        onAccountCreated(account);
      }

      try {
        await activateAccount(account.id);
      } catch (error: unknown) {
        if (mountedRef.current) {
          setErrorMessage(
            extractIdentityErrorMessage(
              error,
              "La consulta se creó, pero no se pudo activar en este equipo. Pulsa Reintentar activación para continuar.",
            ),
          );
        }
        return;
      }

      let syncOk = false;
      try {
        const report = await syncNow();
        syncOk = isSyncCycleComplete(report);
      } catch {
        syncOk = false;
      }

      await onCompleted({ account, syncOk });
    } catch (error: unknown) {
      if (mountedRef.current) {
        setErrorMessage(
          extractIdentityErrorMessage(
            error,
            "No se pudo crear la consulta. Revisa los datos e inténtalo de nuevo.",
          ),
        );
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) setSubmitting(false);
    }
  }

  const locked = submitting || Boolean(createdAccount);

  return (
    <form
      className="auth-wizard-step"
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
    >
      <div className="auth-card__head">
        <h1 id="registro-titulo" className="auth-card__title" tabIndex={-1}>
          Especialidades clínicas
        </h1>
        <p className="auth-card__subtitle">
          Activa únicamente los módulos que usa tu consulta. Podrás ajustarlos después desde Configuración.
        </p>
      </div>

      {errorMessage && (
        <div className="notice notice--danger" role="alert">
          <Warning size={18} aria-hidden="true" />
          <p>{errorMessage}</p>
        </div>
      )}

      {createdAccount && !submitting && (
        <div className="notice" role="status">
          <CheckCircle size={18} aria-hidden="true" />
          <p>
            Tu consulta <strong>{createdAccount.displayName}</strong> ya fue creada. Solo falta activarla en este equipo.
          </p>
        </div>
      )}

      <div className="auth-included-module">
        <CheckCircle size={18} aria-hidden="true" />
        <div className="auth-included-module__copy">
          <strong>Medicina general · Incluida por defecto</strong>
          <span className="small">Historia clínica base, alergias, condiciones, signos vitales y notas.</span>
        </div>
      </div>

      <fieldset
        className="specialty-modules-group"
        disabled={locked}
        aria-describedby={`${baseId}-modules-hint`}
      >
        <legend>Módulos adicionales (opcional)</legend>
        <p id={`${baseId}-modules-hint`} className="muted specialty-modules-hint">
          Marca las especialidades adicionales que necesitas habilitar en la historia clínica.
        </p>
        <div className="specialty-modules-clusters">
          {SPECIALTY_CLUSTERS.map((cluster, clusterIdx) => (
            <div
              key={clusterIdx}
              className={`specialty-module-cluster${cluster.length === 1 ? " specialty-module-cluster--wide" : ""}`}
            >
              {cluster.map((item) => {
                const parentMissing = item.parent !== null && !modules.includes(item.parent);
                const inputId = `${baseId}-module-${item.id}`;
                const depId = `${baseId}-module-dep-${item.id}`;
                return (
                  <div
                    key={item.id}
                    className={`specialty-module-row${item.parent ? " specialty-module-row--child" : ""}`}
                    data-disabled={parentMissing ? "true" : undefined}
                  >
                    <input
                      id={inputId}
                      name={`specialtyModule_${item.id}`}
                      type="checkbox"
                      checked={modules.includes(item.id)}
                      disabled={parentMissing || locked}
                      aria-describedby={parentMissing ? depId : undefined}
                      onChange={(event) =>
                        onModulesChange(
                          toggleSpecialtyModule(modules, item.id, event.target.checked),
                        )
                      }
                    />
                    <label htmlFor={inputId}>{item.label}</label>
                    {parentMissing && item.parentLabel && (
                      <span id={depId} className="specialty-module-dep">
                        Requiere {item.parentLabel}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </fieldset>

      <div className="auth-wizard__actions">
        <button
          type="button"
          className="btn"
          disabled={locked}
          onClick={onBack}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Anterior
        </button>
        <button
          type="submit"
          className="btn btn--primary"
          disabled={submitting}
        >
          {submitting ? (
            <CircleNotch size={16} className="spin" aria-hidden="true" />
          ) : (
            <PlusCircle size={16} aria-hidden="true" />
          )}
          {submitting
            ? createdAccount
              ? "Activando consulta…"
              : "Creando y preparando tu consulta…"
            : createdAccount
              ? "Reintentar activación"
              : "Crear consulta y continuar"}
        </button>
      </div>
    </form>
  );
}
