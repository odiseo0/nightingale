import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle, CircleNotch, Warning } from "@phosphor-icons/react";
import {
  getPreferences,
  setPreference,
  type SpecialtyModule,
} from "../../shared/api/account";
import {
  getCoreStatus,
  listAccounts,
  logout,
  type AccountChoice,
  type CoreStatus,
} from "../../shared/api/identity";
import { SPECIALTY_CLUSTERS } from "../clinical/record-helpers";
import { DEFAULT_ONBOARDING_STATE } from "../onboarding/catalog";
import { useOptionalAuthGate } from "./AuthGate";
import AssistantInvitationsStep from "./wizard/AssistantInvitationsStep";
import StepInitialSetup from "./wizard/StepInitialSetup";
import StepPracticeLocation from "./wizard/StepPracticeLocation";
import StepRoleAndAccount from "./wizard/StepRoleAndAccount";
import StepSpecialties from "./wizard/StepSpecialties";
import StepSummary from "./wizard/StepSummary";
import {
  clearWizardRole,
  createDefaultPracticeDraft,
  loadSavedWizardRole,
  saveWizardRole,
  type InitialSetupSummary,
  type PracticeLocationDraft,
  type WizardRole,
} from "./wizard/types";

type WizardStep =
  | "loading"
  | "error"
  | "existing_accounts"
  | "already_active"
  | "role_account"
  | "assistant_invitations"
  | "practice_location"
  | "specialties"
  | "initial_setup"
  | "summary";

interface RegistrationLocationState {
  displayName?: string;
  role?: WizardRole;
}

const PROGRESS_META: Partial<
  Record<WizardStep, { label: string; current: number; total: number; fillClass: string }>
> = {
  role_account: {
    label: "Rol y cuenta",
    current: 1,
    total: 5,
    fillClass: "auth-wizard__bar-fill--1-5",
  },
  practice_location: {
    label: "Consulta y ubicación",
    current: 2,
    total: 5,
    fillClass: "auth-wizard__bar-fill--2-5",
  },
  specialties: {
    label: "Especialidades clínicas",
    current: 3,
    total: 5,
    fillClass: "auth-wizard__bar-fill--3-5",
  },
  initial_setup: {
    label: "Primer servicio y horario",
    current: 4,
    total: 5,
    fillClass: "auth-wizard__bar-fill--4-5",
  },
  summary: {
    label: "Resumen final",
    current: 5,
    total: 5,
    fillClass: "auth-wizard__bar-fill--5-5",
  },
  assistant_invitations: {
    label: "Invitaciones pendientes",
    current: 2,
    total: 2,
    fillClass: "auth-wizard__bar-fill--2-2",
  },
};

export default function RegistrationWizard() {
  const location = useLocation();
  const navigate = useNavigate();
  const authGate = useOptionalAuthGate();
  const routeState = (location.state as RegistrationLocationState | null) ?? null;

  const [step, setStep] = useState<WizardStep>("loading");
  const [core, setCore] = useState<CoreStatus | null>(() => authGate?.core ?? null);
  const [role, setRole] = useState<WizardRole>(
    () => routeState?.role ?? loadSavedWizardRole() ?? "owner",
  );
  const [practiceDraft, setPracticeDraft] = useState<PracticeLocationDraft>(() =>
    createDefaultPracticeDraft(routeState?.displayName ?? ""),
  );
  const [modules, setModules] = useState<SpecialtyModule[]>([]);
  const [createdAccount, setCreatedAccount] = useState<AccountChoice | null>(null);
  const [initialSyncOk, setInitialSyncOk] = useState(true);
  const [setupSummary, setSetupSummary] = useState<InitialSetupSummary>({ skipped: true });
  const [existingAccountsCount, setExistingAccountsCount] = useState(0);

  const initialRouteStateRef = useRef(routeState);
  const bootGenerationRef = useRef(0);
  const mountedRef = useRef(true);
  const previousStepRef = useRef<WizardStep>("loading");

  const bootstrap = useCallback(async () => {
    const request = ++bootGenerationRef.current;
    setStep("loading");
    try {
      const status = await getCoreStatus();
      if (request !== bootGenerationRef.current || !mountedRef.current) return;
      setCore(status);

      if (!status.signedIn) {
        setStep("role_account");
        return;
      }

      if (status.accountId) {
        setStep("already_active");
        return;
      }

      const choices = await listAccounts().catch(() => null);
      if (request !== bootGenerationRef.current || !mountedRef.current) return;
      if (choices && choices.length > 0) {
        setExistingAccountsCount(choices.length);
        setStep("existing_accounts");
        return;
      }

      const preferredRole =
        initialRouteStateRef.current?.role ??
        loadSavedWizardRole(status.userId) ??
        "owner";
      setRole(preferredRole);
      setStep(
        preferredRole === "assistant" ? "assistant_invitations" : "practice_location",
      );
    } catch {
      if (request === bootGenerationRef.current && mountedRef.current) setStep("error");
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void bootstrap();
    return () => {
      mountedRef.current = false;
      bootGenerationRef.current += 1;
    };
  }, [bootstrap]);

  useEffect(() => {
    if (step === "loading") return;
    const prev = previousStepRef.current;
    previousStepRef.current = step;
    if (prev !== "loading" && prev !== step) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      window.requestAnimationFrame(() => {
        document.getElementById("registro-titulo")?.focus({ preventScroll: true });
      });
    }
  }, [step]);

  const markWelcomeCompletedBestEffort = useCallback(async () => {
    try {
      const prefs = await getPreferences().catch(() => null);
      await setPreference({
        key: "onboardingState",
        value: {
          ...(prefs?.onboardingState ?? DEFAULT_ONBOARDING_STATE),
          welcomeStatus: "completed",
        },
      });
    } catch {
      // Mejor esfuerzo: no bloquea la navegación hacia la agenda.
    }
  }, []);

  const finishToAgenda = useCallback(async () => {
    clearWizardRole();
    await authGate?.refreshCore();
    navigate("/agenda", { replace: true });
  }, [authGate, navigate]);

  const handleSkipToAgenda = useCallback(async () => {
    await markWelcomeCompletedBestEffort();
    await finishToAgenda();
  }, [finishToAgenda, markWelcomeCompletedBestEffort]);

  const handleLogout = useCallback(async () => {
    try {
      await logout();
    } finally {
      clearWizardRole();
      setCreatedAccount(null);
      setModules([]);
      setSetupSummary({ skipped: true });
      setInitialSyncOk(true);
      setPracticeDraft(createDefaultPracticeDraft(""));
      setExistingAccountsCount(0);
      const updated = authGate ? await authGate.refreshCore() : await getCoreStatus().catch(() => null);
      if (mountedRef.current) {
        setCore(updated);
        setStep("role_account");
      }
    }
  }, [authGate]);

  const specialtyLabels = useMemo(() => {
    const allItems = SPECIALTY_CLUSTERS.flat();
    return allItems
      .filter((item) => modules.includes(item.id))
      .map((item) => item.label);
  }, [modules]);

  const progress = useMemo(() => {
    if (step === "role_account" && role === "assistant") {
      return {
        label: "Rol y cuenta",
        current: 1,
        total: 2,
        fillClass: "auth-wizard__bar-fill--1-2",
      };
    }
    return PROGRESS_META[step] ?? null;
  }, [role, step]);

  const locationSummary = [practiceDraft.locationCity.trim(), practiceDraft.locationState.trim()]
    .filter(Boolean)
    .join(", ");

  if (step === "loading") {
    return (
      <section className="auth-card" aria-busy="true">
        <div className="state-block" role="status" aria-live="polite">
          <CircleNotch size={24} className="spin" aria-hidden="true" />
          <p className="muted">Preparando el registro…</p>
        </div>
      </section>
    );
  }

  if (step === "error") {
    return (
      <section className="auth-card" role="alert">
        <div className="auth-card__head">
          <Warning size={24} aria-hidden="true" />
          <h1 id="registro-titulo" className="auth-card__title" tabIndex={-1}>
            No se pudo cargar el registro
          </h1>
          <p className="auth-card__subtitle">
            No se pudo comprobar el estado local de tu sesión.
          </p>
        </div>
        <div className="auth-wizard__actions">
          <Link to="/acceso" className="btn">
            Volver a acceso
          </Link>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void bootstrap()}
          >
            Reintentar
          </button>
        </div>
      </section>
    );
  }

  if (step === "already_active") {
    return (
      <section className="auth-card" aria-labelledby="registro-titulo">
        <div className="auth-card__head">
          <div className="auth-summary-head">
            <CheckCircle size={24} aria-hidden="true" />
            <h1 id="registro-titulo" className="auth-card__title" tabIndex={-1}>
              Ya tienes una consulta activa
            </h1>
          </div>
          <p className="auth-card__subtitle">
            Tu sesión local ya está vinculada a una consulta. Puedes abrir la agenda o revisar tu acceso.
          </p>
        </div>
        <div className="auth-wizard__actions">
          <Link to="/acceso" className="btn">
            Ver acceso
          </Link>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => navigate("/agenda", { replace: true })}
          >
            Ir a la agenda
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  if (step === "existing_accounts") {
    return (
      <section className="auth-card" aria-labelledby="registro-titulo">
        <div className="auth-card__head">
          <h1 id="registro-titulo" className="auth-card__title" tabIndex={-1}>
            Ya tienes consultas asociadas
          </h1>
          <p className="auth-card__subtitle tabular">
            Encontramos {existingAccountsCount} consulta(s) en tu cuenta. Puedes elegir una en Acceso o crear una consulta nueva.
          </p>
        </div>
        <div className="auth-wizard__actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              saveWizardRole("owner", core?.userId);
              setRole("owner");
              setStep("practice_location");
            }}
          >
            Crear nueva consulta
          </button>
          <Link to="/acceso" className="btn btn--primary">
            Elegir consulta en Acceso
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="auth-card auth-wizard" aria-labelledby="registro-titulo">
      {progress && (
        <div className="auth-wizard__progress">
          <div className="auth-wizard__progress-meta">
            <span className="auth-wizard__progress-label">{progress.label}</span>
            <span className="auth-wizard__progress-count tabular">
              Paso {progress.current} de {progress.total}
            </span>
          </div>
          <div
            className="auth-wizard__bar"
            role="progressbar"
            aria-valuenow={progress.current}
            aria-valuemin={1}
            aria-valuemax={progress.total}
            aria-label={`Paso ${progress.current} de ${progress.total}: ${progress.label}`}
          >
            <div className={`auth-wizard__bar-fill ${progress.fillClass}`} aria-hidden="true" />
          </div>
        </div>
      )}

      <div className="auth-wizard__body">
        {step === "role_account" && (
          <StepRoleAndAccount
            role={role}
            onRoleChange={setRole}
            configured={Boolean(core?.configured ?? authGate?.core?.configured ?? true)}
            onRegistered={async ({ role: chosenRole, displayName, accounts }) => {
              const refreshed = authGate
                ? await authGate.refreshCore()
                : await getCoreStatus().catch(() => null);
              if (!mountedRef.current) return;
              if (refreshed) setCore(refreshed);
              saveWizardRole(chosenRole, refreshed?.userId);

              if (accounts.length > 0) {
                setExistingAccountsCount(accounts.length);
                setStep("existing_accounts");
                return;
              }

              setPracticeDraft((prev) =>
                prev.professionalName.trim()
                  ? prev
                  : { ...prev, professionalName: displayName },
              );
              setStep(
                chosenRole === "assistant" ? "assistant_invitations" : "practice_location",
              );
            }}
          />
        )}

        {step === "assistant_invitations" && (
          <AssistantInvitationsStep
            userId={core?.userId ?? authGate?.core?.userId ?? null}
            onAccepted={finishToAgenda}
            onSwitchToOwner={() => {
              saveWizardRole("owner", core?.userId);
              setRole("owner");
              setStep("practice_location");
            }}
            onLogout={handleLogout}
          />
        )}

        {step === "practice_location" && (
          <StepPracticeLocation
            draft={practiceDraft}
            onChange={setPracticeDraft}
            onNext={() => setStep("specialties")}
            onSwitchToAssistant={() => {
              saveWizardRole("assistant", core?.userId);
              setRole("assistant");
              setStep("assistant_invitations");
            }}
            onLogout={handleLogout}
          />
        )}

        {step === "specialties" && (
          <StepSpecialties
            practiceDraft={practiceDraft}
            modules={modules}
            onModulesChange={setModules}
            createdAccount={createdAccount}
            onAccountCreated={setCreatedAccount}
            onBack={() => setStep("practice_location")}
            onCompleted={async ({ account, syncOk }) => {
              setCreatedAccount(account);
              setInitialSyncOk(syncOk);
              const refreshed = authGate
                ? await authGate.refreshCore()
                : await getCoreStatus().catch(() => null);
              if (!mountedRef.current) return;
              if (refreshed) setCore(refreshed);
              setStep("initial_setup");
            }}
          />
        )}

        {step === "initial_setup" && (
          <StepInitialSetup
            timeZone={practiceDraft.timeZone}
            initialSyncOk={initialSyncOk}
            onComplete={(summary) => {
              setSetupSummary(summary);
              setStep("summary");
            }}
            onSkipToSummary={() => {
              setSetupSummary({ skipped: true });
              setStep("summary");
            }}
            onSkipToAgenda={handleSkipToAgenda}
          />
        )}

        {step === "summary" && (
          <StepSummary
            practiceName={createdAccount?.displayName ?? practiceDraft.displayName}
            professionalName={practiceDraft.professionalName}
            locationSummary={locationSummary}
            timeZone={practiceDraft.timeZone}
            specialtyLabels={specialtyLabels}
            setupSummary={setupSummary}
            onFinish={finishToAgenda}
          />
        )}
      </div>
    </section>
  );
}
