import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveAuthGateMode } from "../../src/features/identity/auth-gate-logic.ts";
import {
  clearWizardRole,
  formatSelectedWeekdays,
  isValidRegistrationEmail,
  isValidRegistrationUsername,
  loadSavedWizardRole,
  normalizeRegistrationEmail,
  saveWizardRole,
  validateRegistrationInput,
} from "../../src/features/identity/wizard/types.ts";

test("resolveAuthGateMode protege rutas operativas, mantiene /registro en AuthShell y respeta arranque offline", () => {
  const noSession = { signedIn: false, accountId: null, access: null };
  const signedInNoAccount = { signedIn: true, accountId: null, access: null };
  const activeOffline = {
    signedIn: true,
    accountId: "acc-1",
    access: "active",
    outcome: "offline",
  };
  const revoked = { signedIn: true, accountId: "acc-1", access: "revoked" };
  const inactive = { signedIn: true, accountId: "acc-1", access: "inactive" };

  assert.deepEqual(resolveAuthGateMode(null, "/agenda", false), { mode: "loading" });

  for (const path of ["/agenda", "/pacientes", "/inventario", "/configuracion"]) {
    assert.deepEqual(resolveAuthGateMode(noSession, path, false), {
      mode: "redirect",
      to: "/acceso",
    });
  }

  for (const path of ["/acceso", "/registro", "/diagnostico"]) {
    assert.deepEqual(resolveAuthGateMode(noSession, path, false), { mode: "auth_shell" });
  }

  assert.deepEqual(resolveAuthGateMode(noSession, "/desarrollo", true), { mode: "auth_shell" });
  assert.deepEqual(resolveAuthGateMode(noSession, "/desarrollo", false), {
    mode: "redirect",
    to: "/acceso",
  });

  assert.deepEqual(resolveAuthGateMode(signedInNoAccount, "/agenda", false), {
    mode: "redirect",
    to: "/acceso",
  });
  assert.deepEqual(resolveAuthGateMode(signedInNoAccount, "/acceso", false), {
    mode: "auth_shell",
  });
  assert.deepEqual(resolveAuthGateMode(signedInNoAccount, "/registro", false), {
    mode: "auth_shell",
  });

  // Permanece en AuthShell durante los Pasos 4–5 aunque la cuenta ya esté activa.
  assert.deepEqual(resolveAuthGateMode(activeOffline, "/registro", false), {
    mode: "auth_shell",
  });
  // Arranque offline con sesión+cuenta en SQLite entra directo a AppLayout.
  assert.deepEqual(resolveAuthGateMode(activeOffline, "/agenda", false), {
    mode: "app_layout",
  });
  // Cuentas revocadas o inactivas conservan acceso a /cambios y /acceso.
  assert.deepEqual(resolveAuthGateMode(revoked, "/cambios", false), { mode: "app_layout" });
  assert.deepEqual(resolveAuthGateMode(inactive, "/acceso", false), { mode: "app_layout" });
});

test("wizard/types valida credenciales en espejo con Rust y aísla el rol por userId", () => {
  assert.equal(normalizeRegistrationEmail("  Dra.Perez@Clinic.COM "), "dra.perez@clinic.com");
  assert.equal(isValidRegistrationEmail("dra.perez@clinic.com"), true);
  assert.equal(isValidRegistrationEmail("a..b@clinic.com"), false);
  assert.equal(isValidRegistrationEmail("a@b"), false);
  assert.equal(isValidRegistrationEmail("a@127.0.0.1"), false);
  assert.equal(isValidRegistrationEmail("a b@clinic.com"), false);
  assert.equal(isValidRegistrationEmail("a@clinic.com\n"), false);

  assert.equal(isValidRegistrationUsername("dra.perez"), true);
  assert.equal(isValidRegistrationUsername("dra_perez+1@clinica"), true);
  assert.equal(isValidRegistrationUsername("ab"), false);
  assert.equal(isValidRegistrationUsername("bad name"), false);

  assert.equal(
    validateRegistrationInput({
      fullName: "Dra. Ana Pérez",
      email: "ana@clinic.com",
      username: "dra.perez",
      password: "Password123!",
      confirmPassword: "Password123!",
    }),
    null,
  );
  assert.equal(
    validateRegistrationInput({
      fullName: "   ",
      email: "ana@clinic.com",
      username: "dra.perez",
      password: "Password123!",
      confirmPassword: "Password123!",
    })?.field,
    "fullName",
  );
  assert.equal(
    validateRegistrationInput({
      fullName: "Ana",
      email: "invalido",
      username: "dra.perez",
      password: "Password123!",
      confirmPassword: "Password123!",
    })?.field,
    "email",
  );
  assert.equal(
    validateRegistrationInput({
      fullName: "Ana",
      email: "ana@clinic.com",
      username: "a",
      password: "Password123!",
      confirmPassword: "Password123!",
    })?.field,
    "username",
  );
  assert.equal(
    validateRegistrationInput({
      fullName: "Ana",
      email: "ana@clinic.com",
      username: "dra.perez",
      password: "short",
      confirmPassword: "short",
    })?.field,
    "password",
  );
  assert.equal(
    validateRegistrationInput({
      fullName: "Ana",
      email: "ana@clinic.com",
      username: "dra.perez",
      password: "Password123!",
      confirmPassword: "OtherPassword123!",
    })?.field,
    "confirmPassword",
  );

  assert.equal(formatSelectedWeekdays([1, 2, 3, 4, 5]), "Lun–Vie");
  assert.equal(formatSelectedWeekdays([1, 2, 3, 4, 5, 6]), "Lun–Sáb");
  assert.equal(formatSelectedWeekdays([1, 2, 3, 4, 5, 6, 7]), "Lun–Dom");
  assert.equal(formatSelectedWeekdays([5, 1, 3]), "Lun, Mié, Vie");

  const previousWindow = globalThis.window;
  const store = new Map();
  globalThis.window = {
    sessionStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
  };
  try {
    saveWizardRole("assistant", "user-a");
    assert.equal(loadSavedWizardRole("user-a"), "assistant");
    assert.equal(loadSavedWizardRole("user-b"), null);
    clearWizardRole();
    assert.equal(loadSavedWizardRole("user-a"), null);
    store.set("nightingale.registration.role", "assistant");
    assert.equal(loadSavedWizardRole("user-c"), "assistant");
  } finally {
    globalThis.window = previousWindow;
  }
});

test("AuthGate, AuthShell, wizard y CSS cumplen seguridad, accesibilidad, móvil y cero estilos inline", () => {
  const files = {
    authGate: readFileSync("src/features/identity/AuthGate.tsx", "utf8"),
    authShell: readFileSync("src/features/identity/AuthShell.tsx", "utf8"),
    wizard: readFileSync("src/features/identity/RegistrationWizard.tsx", "utf8"),
    step1: readFileSync("src/features/identity/wizard/StepRoleAndAccount.tsx", "utf8"),
    invitations: readFileSync("src/features/identity/wizard/AssistantInvitationsStep.tsx", "utf8"),
    step2: readFileSync("src/features/identity/wizard/StepPracticeLocation.tsx", "utf8"),
    step3: readFileSync("src/features/identity/wizard/StepInitialSetup.tsx", "utf8"),
  };
  const appLayout = readFileSync("src/app/AppLayout.tsx", "utf8");
  const authCss = readFileSync("src/styles/auth-wizard.css", "utf8");
  const printCss = readFileSync("src/styles/print.css", "utf8");

  for (const [name, source] of Object.entries(files)) {
    assert.doesNotMatch(source, /style=\{\{/, `${name} no debe usar style={{...}}`);
    assert.doesNotMatch(source, /\bfetch\s*\(/, `${name} no debe llamar fetch()`);
  }

  assert.match(files.authGate, /getCoreStatus\(/);
  assert.match(files.authGate, /handleAuthChanged = useCallback/);
  assert.doesNotMatch(appLayout, /useState\(true\)\s*;\s*\/\/\s*signedIn|const \[signedIn, setSignedIn\] = useState\(true\)/);

  // T19: conserva contraseñas ante errores y limpia solo al autenticar.
  assert.match(files.step1, /outcome\.status === "authenticated"[\s\S]*setPassword\(""\)/);
  assert.match(files.step1, /outcome\.status === "authenticated"[\s\S]*setConfirmPassword\(""\)/);
  assert.match(files.step1, /autoComplete="new-password"/);
  assert.match(files.step1, /<Eye/);
  assert.match(files.step1, /<EyeSlash/);
  assert.match(files.step1, /ALREADY_EXISTS/);
  assert.match(files.step1, /to="\/acceso"/);

  assert.match(files.invitations, /accountDisplayName/);
  assert.match(files.invitations, /listOwnInvitations/);
  assert.match(files.invitations, /acceptInvitation/);
  assert.match(files.invitations, /redeemInvitation/);
  assert.match(files.invitations, /activateAccount/);
  assert.match(files.invitations, /welcomeStatus:\s*"completed"/);

  assert.match(files.step2, /<Select/);
  assert.doesNotMatch(files.step2, /<select\b/);
  assert.match(files.step2, /SPECIALTY_CLUSTERS/);
  assert.match(files.step2, /createPractice\(/);
  assert.match(files.step2, /activateAccount\(/);
  assert.match(files.step2, /syncNow\(/);
  assert.match(files.step2, /isSyncCycleComplete\(/);
  assert.match(files.step2, /createdAccount/);

  assert.match(files.step3, /createService\(/);
  assert.match(files.step3, /offerService\(/);
  assert.match(files.step3, /createRule\(/);
  assert.match(files.step3, /isSyncCycleComplete\(/);
  assert.match(files.step3, /row\.accepted\?\.status !== "inactive"/);
  assert.match(files.step3, /Omitir e ir a la agenda/);
  assert.match(files.step3, /Reintentar sincronización/);
  assert.match(files.step3, /Omitir por ahora e ir a la agenda/);

  assert.match(files.wizard, /total:\s*3/);
  assert.doesNotMatch(files.wizard, /StepSummary|StepSpecialties|"summary"/);
  assert.match(files.wizard, /welcomeStatus:\s*"completed"/);
  assert.match(files.wizard, /role="progressbar"/);
  assert.match(files.wizard, /aria-valuenow=/);
  assert.match(files.wizard, /aria-valuemin=\{1\}/);
  assert.match(files.wizard, /aria-valuemax=/);
  assert.match(files.wizard, /bootGenerationRef/);
  assert.doesNotMatch(files.wizard, /initializedRef/);

  assert.match(authCss, /env\(safe-area-inset-bottom,\s*0px\)/);
  assert.match(authCss, /input:not\(\[type="checkbox"\],\s*\[type="radio"\]\)/);
  assert.match(authCss, /min-block-size:\s*44px/);
  assert.match(authCss, /\.auth-wizard__progress[\s\S]*position:\s*sticky/);
  assert.match(authCss, /\.auth-wizard__actions[\s\S]*position:\s*sticky/);

  for (const selector of [
    /\.auth-shell__header/,
    /\.auth-wizard__progress/,
    /\.auth-wizard__actions/,
    /\.auth-access-switch/,
  ]) {
    assert.match(printCss, selector);
  }
});

test("los 3 nuevos comandos IPC de registro e invitaciones tienen ACL completa en Tauri 2", () => {
  const libRs = readFileSync("src-tauri/src/lib.rs", "utf8");
  const buildRs = readFileSync("src-tauri/build.rs", "utf8");
  const capJson = readFileSync("src-tauri/capabilities/default.json", "utf8");
  const identityApi = readFileSync("src/shared/api/identity.ts", "utf8");

  const entries = [
    ["identity_register_with_credentials", "allow-identity-register-with-credentials"],
    ["identity_list_own_invitations", "allow-identity-list-own-invitations"],
    ["identity_accept_invitation", "allow-identity-accept-invitation"],
    ["identity_redeem_invitation", "allow-identity-redeem-invitation"],
  ];

  for (const [command, permission] of entries) {
    assert.match(libRs, new RegExp(command));
    assert.match(buildRs, new RegExp(`"${command}"`));
    assert.match(capJson, new RegExp(`"${permission}"`));
    assert.match(identityApi, new RegExp(`"${command}"`));
  }

  for (const [command, permission] of [
    ["account_get_member_permissions", "allow-account-get-member-permissions"],
    ["account_update_member_permissions_bundle", "allow-account-update-member-permissions-bundle"],
    ["account_create_invitation_code", "allow-account-create-invitation-code"],
  ]) {
    assert.match(libRs, new RegExp(command));
    assert.match(buildRs, new RegExp(`"${command}"`));
    assert.match(capJson, new RegExp(`"${permission}"`));
  }

  assert.match(identityApi, /userId:\s*string\s*\|\s*null/);
  assert.match(identityApi, /export const registerWithCredentials/);
  assert.match(identityApi, /export const listOwnInvitations/);
  assert.match(identityApi, /export const acceptInvitation/);
  assert.match(identityApi, /export const redeemInvitation/);
});
