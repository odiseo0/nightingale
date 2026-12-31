import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("T20/T40 · Comunicaciones integradas en Cuenta usan UpdateAccountPolicy real y mantienen vista previa administrativa", () => {
  const comm = readFileSync("src/features/settings/AccountCommunicationsSection.tsx", "utf8");
  const accountPage = readFileSync("src/features/settings/AccountSettingsPage.tsx", "utf8");
  const api = readFileSync("src/shared/api/account.ts", "utf8");
  assert.match(accountPage, /AccountCommunicationsSection/);
  assert.match(accountPage, /Descartar/);
  assert.doesNotMatch(accountPage, /Tema<\/span>/);
  assert.doesNotMatch(accountPage, /servicesShowInactive/);
  assert.match(comm, /updateAccountPolicy/);
  assert.match(comm, /remindersEnabled/);
  assert.match(comm, /reminderIncludeAppointmentLink/);
  assert.match(comm, /if \(!next\) setIncludeLink\(false\)/);
  assert.match(comm, /checkAccountOperationResult/);
  assert.match(comm, /nunca envía un mensaje/);
  assert.doesNotMatch(comm, /pendientes de extensión/);
  assert.match(api, /remindersEnabled\?: boolean/);
  assert.match(api, /reminderIncludeAppointmentLink\?: boolean/);
});

test("T19/T41 · Equipo y permisos unificados usa SetMemberPermissions, switches, presets e invitaciones por código", () => {
  const team = readFileSync("src/features/settings/TeamClinicalSettingsPage.tsx", "utf8");
  const modal = readFileSync("src/features/settings/TeamMemberPermissionsModal.tsx", "utf8");
  const invites = readFileSync("src/features/settings/TeamInvitationsSection.tsx", "utf8");
  const assistant = readFileSync("src/features/identity/wizard/AssistantInvitationsStep.tsx", "utf8");

  assert.match(team, /listAccountMembers/);
  assert.match(team, /setMembershipStatus/);
  assert.match(team, /listAccountInvitations/);
  assert.match(team, /checkAccountOperationResult/);
  assert.match(team, /role !== "owner"/);
  assert.match(team, /TeamMemberPermissionsModal/);
  assert.doesNotMatch(team, /team-member-user-id/);
  assert.doesNotMatch(team, /team-membership-version/);

  assert.match(modal, /getMemberPermissions/);
  assert.match(modal, /updateMemberPermissionsBundle/);
  assert.match(modal, /role="switch"/);
  assert.match(modal, /Solo agenda y recepción/);
  assert.match(modal, /Asistente clínica/);
  assert.match(modal, /Facturación e inventario/);
  assert.match(modal, /Aplicar a las 12/);
  assert.doesNotMatch(modal, /name="userId"/);
  assert.doesNotMatch(modal, /name="expectedMembershipVersion"/);

  assert.match(invites, /createInvitationCode/);
  assert.match(invites, /createInvitation/);
  assert.match(invites, /revokeInvitation/);
  assert.match(invites, /Volver a invitar/);
  assert.match(invites, /Invitación por código/);
  assert.match(invites, /directedInvitee != null/);
  assert.match(invites, /<details className="settings-disclosure">/);

  assert.match(assistant, /redeemInvitation/);
  assert.match(assistant, /acceptInvitation/);
  assert.match(assistant, /listOwnInvitations/);
});

test("T42 · Dispositivos lista equipos de la cuenta, revoca/restaura y comprueba recibos sin repetir", () => {
  const devices = readFileSync("src/features/settings/DevicesSettingsPage.tsx", "utf8");
  assert.match(devices, /listAccountDevices/);
  assert.match(devices, /currentDeviceId/);
  assert.match(devices, /revokeAccountDevice/);
  assert.match(devices, /restoreAccountDevice/);
  assert.match(devices, /checkAccountOperationResult/);
  assert.match(devices, /Comprobar resultado sin repetir/);
});

test("T20 · Horarios multi-día con edición e inactivos ocultos y Servicios unificado", () => {
  const sched =
    readFileSync("src/features/scheduling/ScheduleSettingsPage.tsx", "utf8") +
    "\n" +
    readFileSync("src/features/scheduling/ScheduleEditorModals.tsx", "utf8");
  assert.match(sched, /settings-schedule-day-pill/);
  assert.match(sched, /updateRule/);
  assert.match(sched, /updateException/);
  assert.match(sched, /updateBlock/);
  assert.match(sched, /useState\(false\)/);
  assert.match(sched, /Mostrar inactivos/);

  const services = readFileSync("src/features/services/ServicesPage.tsx", "utf8");
  assert.match(services, /offerPriceInput/);
  assert.match(services, /!canManage && editableOffer && canManagePrices/);
  assert.doesNotMatch(services, /Perfil profesional/);
});

test("T24 · Suscripciones, dispositivos propios, Vademécum paralelo y ACL simétrica", () => {
  const devices = readFileSync("src/features/settings/DevicesSettingsPage.tsx", "utf8");
  assert.match(devices, /listOwnDevices/);
  assert.match(devices, /revokeOwnDevice/);
  assert.match(devices, /rotateOwnDeviceToken/);
  assert.match(devices, /Mis dispositivos/);
  assert.doesNotMatch(devices, /accessToken/);

  const subPage = readFileSync("src/features/settings/SubscriptionSettingsPage.tsx", "utf8");
  assert.ok(subPage.split("\n").length < 1000, "SubscriptionSettingsPage debe tener < 1000 líneas");
  assert.match(subPage, /viewerRole === "owner"/);
  assert.match(subPage, /MAX_EVIDENCE_BYTES = 6 \* 1024 \* 1024/);
  assert.match(subPage, /URL\.revokeObjectURL/);
  assert.match(subPage, /createSubscriptionQuote/);
  assert.match(subPage, /uploadSubscriptionReportEvidence/);
  assert.match(subPage, /PlatformPaymentDetailsCard/);
  assert.match(subPage, /MultiCurrencyEquivalents/);
  assert.match(subPage, /reconcileSelectedPaymentMethod/);

  const vadPage = readFileSync("src/features/vademecum/VademecumPage.tsx", "utf8");
  assert.match(vadPage, /Promise\.allSettled\(\[/);
  assert.match(vadPage, /monographDetailUrl\(product\.monographIds\[0\]\)/);
  assert.match(vadPage, /nightingale:vademecum:recents:/);

  const monoPage = readFileSync("src/features/vademecum/VademecumMonographPage.tsx", "utf8");
  assert.ok(monoPage.split("\n").length < 1000, "VademecumMonographPage debe tener < 1000 líneas");
  assert.match(monoPage, /posology\.length >= 1 \? \{ 0: true \} : \{\}/);

  const libRs = readFileSync("src-tauri/src/lib.rs", "utf8");
  const buildRs = readFileSync("src-tauri/build.rs", "utf8");
  const caps = readFileSync("src-tauri/capabilities/default.json", "utf8");
  for (const [cmd, perm] of [
    ["identity_list_own_devices", "allow-identity-list-own-devices"],
    ["identity_revoke_own_device", "allow-identity-revoke-own-device"],
    ["identity_rotate_own_device_token", "allow-identity-rotate-own-device-token"],
    ["subscriptions_get_status", "allow-subscriptions-get-status"],
    ["subscriptions_get_payment_config", "allow-subscriptions-get-payment-config"],
    ["subscriptions_create_quote", "allow-subscriptions-create-quote"],
    ["subscriptions_list_reports", "allow-subscriptions-list-reports"],
    ["subscriptions_get_report", "allow-subscriptions-get-report"],
    ["subscriptions_submit_report", "allow-subscriptions-submit-report"],
    ["subscriptions_upload_report_evidence", "allow-subscriptions-upload-report-evidence"],
    ["subscriptions_download_report_evidence", "allow-subscriptions-download-report-evidence"],
    ["subscriptions_change_plan", "allow-subscriptions-change-plan"],
    ["subscriptions_cancel", "allow-subscriptions-cancel"],
  ]) {
    assert.match(libRs, new RegExp(cmd));
    assert.match(buildRs, new RegExp(`"${cmd}"`));
    assert.match(caps, new RegExp(`"${perm}"`));
  }
});
