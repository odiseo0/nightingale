import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  CircleNotch,
  Eye,
  EyeSlash,
  Stethoscope,
  UserCircle,
  Warning,
} from "@phosphor-icons/react";
import {
  extractIdentityErrorCode,
  extractIdentityErrorMessage,
  registerWithCredentials,
  type AccountChoice,
} from "../../../shared/api/identity";
import {
  normalizeRegistrationEmail,
  validateRegistrationInput,
  type WizardRole,
} from "./types";

interface StepRoleAndAccountProps {
  role: WizardRole;
  onRoleChange: (role: WizardRole) => void;
  configured: boolean;
  onRegistered: (result: {
    role: WizardRole;
    displayName: string;
    accounts: AccountChoice[];
  }) => Promise<void>;
}

const DEFAULT_REGISTER_ERROR =
  "No se pudo crear tu cuenta en este momento. Comprueba los datos y tu conexión.";

export default function StepRoleAndAccount({
  role,
  onRoleChange,
  configured,
  onRegistered,
}: StepRoleAndAccountProps) {
  const baseId = useId();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const fullNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmPasswordRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const focusField = (field: "fullName" | "email" | "username" | "password" | "confirmPassword") => {
    const map = {
      fullName: fullNameRef,
      email: emailRef,
      username: usernameRef,
      password: passwordRef,
      confirmPassword: confirmPasswordRef,
    };
    window.requestAnimationFrame(() => map[field].current?.focus());
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || !configured) return;

    const submittedPassword = password;
    const submittedConfirm = confirmPassword;

    const validation = validateRegistrationInput({
      fullName,
      email,
      username,
      password: submittedPassword,
      confirmPassword: submittedConfirm,
    });

    if (validation) {
      setErrorCode(null);
      setErrorMessage(validation.message);
      focusField(validation.field);
      return;
    }

    const cleanFullName = fullName.trim();
    const cleanEmail = normalizeRegistrationEmail(email);
    const cleanUsername = username.trim();

    submittingRef.current = true;
    setSubmitting(true);
    setErrorMessage(null);
    setErrorCode(null);
    try {
      const outcome = await registerWithCredentials({
        fullName: cleanFullName,
        email: cleanEmail,
        username: cleanUsername,
        password: submittedPassword,
      });
      if (outcome.status === "authenticated") {
        setPassword("");
        setConfirmPassword("");
        setShowPassword(false);
        setShowConfirmPassword(false);
        await onRegistered({
          role,
          displayName: outcome.displayName,
          accounts: outcome.accounts,
        });
        return;
      }
      if (mountedRef.current) {
        setErrorMessage(
          "La cuenta requiere verificación adicional. Inicia sesión desde Acceso para continuar.",
        );
      }
    } catch (error: unknown) {
      if (mountedRef.current) {
        setErrorCode(extractIdentityErrorCode(error));
        setErrorMessage(extractIdentityErrorMessage(error, DEFAULT_REGISTER_ERROR));
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) setSubmitting(false);
    }
  }

  const isDuplicateAccount =
    errorCode === "ALREADY_EXISTS" ||
    Boolean(errorMessage && /ya existe una cuenta/i.test(errorMessage));

  return (
    <form
      className="auth-wizard-step"
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
    >
      <div className="auth-card__head">
        <h1 id="registro-titulo" className="auth-card__title" tabIndex={-1}>
          Crea tu cuenta en Nightingale
        </h1>
        <p className="auth-card__subtitle">
          Elige cómo vas a usar Nightingale y define tus credenciales de acceso.
        </p>
      </div>

      {!configured && (
        <div className="notice" role="alert">
          <Warning size={18} aria-hidden="true" />
          <p>
            El servicio remoto no está configurado en este equipo.{" "}
            {import.meta.env.DEV
              ? "Revisa la configuración en Desarrollo."
              : "Revisa el estado en Diagnóstico técnico."}
          </p>
        </div>
      )}

      {errorMessage && (
        <div className="notice notice--danger" role="alert">
          <Warning size={18} aria-hidden="true" />
          <div className="auth-notice-body">
            <p>{errorMessage}</p>
            {isDuplicateAccount && (
              <p className="small">
                <Link to="/acceso">Iniciar sesión con esa cuenta</Link>
              </p>
            )}
          </div>
        </div>
      )}

      <fieldset className="settings-fieldset-root" disabled={submitting || !configured}>
        <fieldset className="auth-role-fieldset">
          <legend className="settings-fieldset-legend">¿Cuál es tu rol?</legend>
          <div className="auth-role-grid">
            <button
              type="button"
              className="auth-role-card"
              aria-pressed={role === "owner"}
              onClick={() => onRoleChange("owner")}
            >
              <Stethoscope size={24} aria-hidden="true" />
              <span className="auth-role-card__title">Médico titular</span>
              <span className="auth-role-card__desc">
                Crea y administra tu consulta, agenda, servicios y equipo.
              </span>
            </button>
            <button
              type="button"
              className="auth-role-card"
              aria-pressed={role === "assistant"}
              onClick={() => onRoleChange("assistant")}
            >
              <UserCircle size={24} aria-hidden="true" />
              <span className="auth-role-card__title">Asistente</span>
              <span className="auth-role-card__desc">
                Únete a una consulta existente mediante invitación del titular.
              </span>
            </button>
          </div>
        </fieldset>

        <div className="fields">
          <div className="field">
            <label htmlFor={`${baseId}-full-name`}>Nombre completo</label>
            <input
              ref={fullNameRef}
              id={`${baseId}-full-name`}
              name="fullName"
              type="text"
              autoComplete="name"
              maxLength={150}
              enterKeyHint="next"
              required
              placeholder="Ej. Dra. Ana Pérez"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
            />
          </div>

          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${baseId}-email`}>Correo electrónico</label>
              <input
                ref={emailRef}
                id={`${baseId}-email`}
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                enterKeyHint="next"
                required
                placeholder="nombre@consulta.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor={`${baseId}-username`}>Nombre de usuario</label>
              <input
                ref={usernameRef}
                id={`${baseId}-username`}
                name="username"
                type="text"
                autoComplete="username"
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                maxLength={150}
                enterKeyHint="next"
                required
                aria-describedby={`${baseId}-username-hint`}
                placeholder="ej. dra.perez"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
              <p id={`${baseId}-username-hint`} className="small muted">
                3 a 150 caracteres: letras, números y . _ @ + -
              </p>
            </div>
          </div>

          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${baseId}-password`}>Contraseña</label>
              <div className="access-password-field">
                <input
                  ref={passwordRef}
                  id={`${baseId}-password`}
                  name="password"
                  type={showPassword ? "text" : "password"}
                  className="access-password-input"
                  autoComplete="new-password"
                  enterKeyHint="next"
                  required
                  aria-describedby={`${baseId}-password-hint`}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button
                  type="button"
                  className="access-password-toggle"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? (
                    <EyeSlash size={16} aria-hidden="true" />
                  ) : (
                    <Eye size={16} aria-hidden="true" />
                  )}
                </button>
              </div>
              <p id={`${baseId}-password-hint`} className="small muted">
                Mínimo 8 caracteres.
              </p>
            </div>

            <div className="field">
              <label htmlFor={`${baseId}-confirm-password`}>Confirmar contraseña</label>
              <div className="access-password-field">
                <input
                  ref={confirmPasswordRef}
                  id={`${baseId}-confirm-password`}
                  name="confirmPassword"
                  type={showConfirmPassword ? "text" : "password"}
                  className="access-password-input"
                  autoComplete="new-password"
                  enterKeyHint="done"
                  required
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                />
                <button
                  type="button"
                  className="access-password-toggle"
                  aria-pressed={showConfirmPassword}
                  aria-label={
                    showConfirmPassword
                      ? "Ocultar confirmación de contraseña"
                      : "Mostrar confirmación de contraseña"
                  }
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                >
                  {showConfirmPassword ? (
                    <EyeSlash size={16} aria-hidden="true" />
                  ) : (
                    <Eye size={16} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </fieldset>

      <div className="auth-wizard__actions">
        <span className="small muted auth-wizard__actions-hint">
          {role === "assistant"
            ? "Luego podrás ver tu ID e invitaciones."
            : "Luego configurarás tu consulta."}
        </span>
        <button
          type="submit"
          className="btn btn--primary"
          disabled={submitting || !configured}
        >
          {submitting ? (
            <CircleNotch size={16} className="spin" aria-hidden="true" />
          ) : (
            <ArrowRight size={16} aria-hidden="true" />
          )}
          {submitting ? "Creando cuenta…" : "Crear cuenta y continuar"}
        </button>
      </div>

      <div className="auth-access-switch">
        <p className="auth-access-switch__copy">¿Ya tienes cuenta?</p>
        <Link to="/acceso" className="btn auth-access-cta">
          Iniciar sesión
        </Link>
      </div>
    </form>
  );
}
