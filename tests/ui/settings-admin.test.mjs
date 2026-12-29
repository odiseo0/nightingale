import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("T40 · Comunicaciones usa UpdateAccountPolicy real y mantiene vista previa administrativa", () => {
  const comm = readFileSync("src/features/settings/CommunicationsSettingsPage.tsx", "utf8");
  const api = readFileSync("src/shared/api/account.ts", "utf8");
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

test("T41 · Equipo y permisos clínicos carga miembros, permisos reales, membresías e invitaciones", () => {
  const team = readFileSync("src/features/settings/TeamClinicalSettingsPage.tsx", "utf8");
  const invites = readFileSync("src/features/settings/TeamInvitationsSection.tsx", "utf8");
  assert.match(team, /listAccountMembers/);
  assert.match(team, /getMemberClinicalPermissions/);
  assert.match(team, /setMembershipStatus/);
  assert.match(team, /listAccountInvitations/);
  assert.match(team, /checkAccountOperationResult/);
  assert.match(team, /role!=="owner"/);
  assert.match(team, /<option value="none">Sin acceso<\/option>/);
  assert.match(team, /<option value="read">Lectura<\/option>/);
  assert.match(team, /<option value="read_write">Lectura y escritura<\/option>/);
  assert.match(team, /<option value="granted">Permitido<\/option>/);
  assert.equal((team.match(/<option value=/g) || []).length, 7);
  assert.match(invites, /createInvitation/);
  assert.match(invites, /revokeInvitation/);
  assert.match(invites, /Volver a invitar/);
  assert.match(invites, /Invitación por código/);
  assert.match(invites, /directedInvitee != null/);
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
