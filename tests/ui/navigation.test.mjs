import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  activeWorkArea,
  avatarToneFor,
  breadcrumbFor,
  identitySummary,
  initialsFor,
} from "../../src/app/navigation.ts";
import {
  formatPhone,
  nextSearchIndex,
  toPatientSearchItem,
} from "../../src/features/search/patient-search.ts";

test("activeWorkArea conserva el área activa en rutas hijas y excluye soporte", () => {
  assert.equal(activeWorkArea("/agenda"), "agenda");
  assert.equal(activeWorkArea("/cita/nueva"), "agenda");
  assert.equal(activeWorkArea("/cita/a1/reprogramar"), "agenda");
  assert.equal(activeWorkArea("/pacientes"), "pacientes");
  assert.equal(activeWorkArea("/pacientes/nueva"), "pacientes");
  assert.equal(activeWorkArea("/paciente/p1"), "pacientes");
  assert.equal(activeWorkArea("/paciente/p1/clinica"), "pacientes");
  assert.equal(activeWorkArea("/paciente/p1/editar"), "pacientes");
  assert.equal(activeWorkArea("/configuracion"), "configuracion");
  assert.equal(activeWorkArea("/configuracion/permisos-clinicos"), "configuracion");
  assert.equal(activeWorkArea("/cambios"), null);
  assert.equal(activeWorkArea("/acceso"), null);
  assert.equal(activeWorkArea("/diagnostico"), null);
  assert.equal(activeWorkArea("/desarrollo"), null);
});

test("breadcrumbFor devuelve la jerarquía esperada de Consulta", () => {
  assert.deepEqual(breadcrumbFor("/agenda"), { current: "Agenda" });
  assert.deepEqual(breadcrumbFor("/cita/nueva"), {
    parent: { label: "Agenda", to: "/agenda" },
    current: "Nueva cita",
  });
  assert.deepEqual(breadcrumbFor("/cita/a1"), {
    parent: { label: "Agenda", to: "/agenda" },
    current: "Detalle de cita",
  });
  assert.deepEqual(breadcrumbFor("/cita/a1/reprogramar"), {
    parent: { label: "Agenda", to: "/agenda" },
    current: "Reprogramar cita",
  });
  assert.deepEqual(breadcrumbFor("/pacientes"), { current: "Pacientes" });
  assert.deepEqual(breadcrumbFor("/pacientes/nueva"), {
    parent: { label: "Pacientes", to: "/pacientes" },
    current: "Registrar paciente",
  });
  assert.deepEqual(breadcrumbFor("/paciente/p1"), {
    parent: { label: "Pacientes", to: "/pacientes" },
    current: "Ficha",
  });
  assert.deepEqual(breadcrumbFor("/paciente/p1/clinica"), {
    parent: { label: "Pacientes", to: "/pacientes" },
    current: "Ficha",
  });
  assert.deepEqual(breadcrumbFor("/paciente/p1/editar"), {
    parent: { label: "Pacientes", to: "/pacientes" },
    current: "Editar paciente",
  });
  assert.deepEqual(breadcrumbFor("/configuracion/cuenta"), { current: "Configuración" });
  assert.deepEqual(breadcrumbFor("/cambios"), { current: "Por revisar" });
  assert.deepEqual(breadcrumbFor("/acceso"), { current: "Acceso y preparación" });
  assert.deepEqual(breadcrumbFor("/diagnostico"), { current: "Diagnóstico" });
  assert.deepEqual(breadcrumbFor("/desarrollo"), { current: "Desarrollo" });
});

test("identitySummary refleja Titular, Asistente, cuenta inactiva, acceso revocado y sin sesión", () => {
  const baseAccount = {
    accountId: "acc-1",
    displayName: "Consulta de Elena Arias",
    timeZone: "America/Caracas",
    locationName: "Los Olivos",
    locationAddress: "",
    locationCity: "Caracas",
    locationState: "DC",
    locationCountry: "VE",
    policy: { noShowGraceMinutes: 15 },
    status: "active",
    version: 1,
    updatedAt: null,
  };
  const prefs = { theme: "light", servicesShowInactive: false };

  const owner = identitySummary({ viewerRole: "owner", account: baseAccount, preferences: prefs, canManage: true }, true, "active");
  assert.equal(owner.practiceName, "Consulta de Elena Arias");
  assert.equal(owner.roleLabel, "Titular");
  assert.equal(owner.roleLine, "Titular");
  assert.equal(owner.canCreate, true);
  assert.equal(owner.canSearchPatients, true);
  assert.equal(owner.initials, "EA");

  const assistant = identitySummary({ viewerRole: "assistant", account: baseAccount, preferences: prefs, canManage: false }, true, "active");
  assert.equal(assistant.roleLabel, "Asistente");
  assert.equal(assistant.roleLine, "Asistente");
  assert.equal(assistant.canCreate, true);
  assert.equal(assistant.canSearchPatients, true);

  const inactiveAccount = identitySummary(
    { viewerRole: "owner", account: { ...baseAccount, status: "inactive" }, preferences: prefs, canManage: true },
    true,
    "active",
  );
  assert.equal(inactiveAccount.roleLine, "Titular · Cuenta inactiva");
  assert.equal(inactiveAccount.canCreate, false);
  assert.equal(inactiveAccount.canSearchPatients, true);

  const revoked = identitySummary({ viewerRole: "assistant", account: baseAccount, preferences: prefs, canManage: false }, true, "revoked");
  assert.equal(revoked.roleLine, "Asistente · Acceso revocado");
  assert.equal(revoked.canCreate, false);
  assert.equal(revoked.canSearchPatients, false);

  const signedOut = identitySummary(null, false, null);
  assert.equal(signedOut.practiceName, "Sin cuenta activa");
  assert.equal(signedOut.roleLine, "Sin sesión");
  assert.equal(signedOut.canCreate, false);
  assert.equal(signedOut.canSearchPatients, false);
  assert.equal(initialsFor("Dra. Valeria León"), "VL");
  assert.ok([0, 1, 2, 3, 4].includes(avatarToneFor("acc-1")));
});

test("toPatientSearchItem expone solo datos de directorio, prioriza provisional y usa responsable", () => {
  const row = {
    accepted: {
      version: 1,
      state: {
        patientId: "p-1",
        fullName: "Nombre Aceptado",
        birthDate: "2018-05-01",
        phoneCode: null,
        phone: null,
        identificationBasis: "minor_without_document",
        completionStatus: "incomplete",
        status: "active",
      },
    },
    provisional: {
      operationId: "op-1",
      expectedVersion: 1,
      state: {
        patientId: "p-1",
        fullName: "Mateo Rojas",
        birthDate: "2018-05-01",
        phoneCode: null,
        phone: null,
        identificationBasis: "minor_without_document",
        completionStatus: "complete",
        status: "active",
      },
    },
    operations: [],
  };

  const withResponsible = toPatientSearchItem(row, "+58 4125550199");
  assert.deepEqual(withResponsible, {
    patientId: "p-1",
    fullName: "Mateo Rojas",
    initials: "MR",
    avatarTone: avatarToneFor("p-1"),
    contactText: "Responsable · +58 4125550199",
    incomplete: false,
    to: "/paciente/p-1",
  });

  const withoutPhone = toPatientSearchItem({
    accepted: {
      version: 1,
      state: {
        patientId: "p-2",
        fullName: "",
        birthDate: null,
        phoneCode: "+58",
        phone: "4140001122",
        identificationBasis: "own_document",
        completionStatus: "incomplete",
        status: "active",
      },
    },
    provisional: null,
    operations: [],
  });
  assert.equal(withoutPhone?.fullName, "Paciente sin nombre registrado");
  assert.equal(withoutPhone?.contactText, "+58 4140001122");
  assert.equal(withoutPhone?.incomplete, true);
  assert.equal(formatPhone("+58", ""), null);
  assert.equal(formatPhone(null, "04121234567"), "04121234567");
});

test("nextSearchIndex recorre resultados y vuelve al campo de búsqueda", () => {
  assert.equal(nextSearchIndex(-1, 3, "ArrowDown"), 0);
  assert.equal(nextSearchIndex(0, 3, "ArrowDown"), 1);
  assert.equal(nextSearchIndex(2, 3, "ArrowDown"), 2);
  assert.equal(nextSearchIndex(2, 3, "ArrowUp"), 1);
  assert.equal(nextSearchIndex(0, 3, "ArrowUp"), -1);
  assert.equal(nextSearchIndex(-1, 0, "ArrowDown"), -1);
});

test("CommandPalette, Modal, AppLayout y App.css cumplen contratos de búsqueda, diálogo y navegación", () => {
  const palette = readFileSync("src/features/search/CommandPalette.tsx", "utf8");
  const modal = readFileSync("src/components/primitives/Modal.tsx", "utf8");
  const layout = readFileSync("src/app/AppLayout.tsx", "utf8");
  const css = readFileSync("src/App.css", "utf8");

  assert.match(palette, /listPatients/);
  assert.match(palette, /title="Buscar paciente"/);
  assert.match(palette, /htmlFor=\{inputId\}/);
  assert.doesNotMatch(palette, /listAppointments/);
  assert.doesNotMatch(palette, /clinical/);
  assert.doesNotMatch(palette, /role="option"/);

  assert.match(modal, /onCancel/);
  assert.match(modal, /previousFocusRef/);
  assert.match(modal, /restoreFocus/);
  assert.match(modal, /closedby/);
  assert.match(modal, /getBoundingClientRect/);
  assert.doesNotMatch(modal, /role="dialog"/);
  assert.doesNotMatch(modal, /aria-modal/);

  assert.match(layout, /document\.querySelector\("dialog\[open\]"\)/);
  assert.match(layout, /id="contenido"[^>]*tabIndex=\{-1\}/);
  assert.match(layout, /\/diagnostico/);
  assert.match(layout, /\/desarrollo/);
  assert.match(layout, /\/acceso/);
  assert.match(layout, /\/cambios/);

  assert.match(css, /@media \(max-width: 62rem\)/);
  assert.match(css, /@media \(max-width: 44rem\)/);
  assert.match(css, /@media \(hover: hover\)/);
  assert.match(css, /prefers-reduced-motion: no-preference/);
  assert.match(css, /\.phone-links:not\(\[hidden\]\)/);
  assert.match(css, /\.modal\s*\{[^}]*margin:\s*auto/);
  assert.match(css, /\.modal::backdrop(?:\s*,\s*dialog::backdrop)?\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /\.modal::backdrop(?:\s*,\s*dialog::backdrop)?\s*\{[^}]*overscroll-behavior:\s*contain/);
  assert.doesNotMatch(css, /font-size:\s*(11|13|14|15)px/);
  assert.doesNotMatch(css, /#fff\b|#ffffff\b/i);
});
