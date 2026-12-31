import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readAppCss } from "./_css.mjs";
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
  assert.equal(activeWorkArea("/registro"), null);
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
  assert.deepEqual(breadcrumbFor("/configuracion"), { current: "Configuración" });
  assert.deepEqual(breadcrumbFor("/configuracion/cuenta"), {
    parent: { label: "Configuración", to: "/configuracion" },
    current: "Cuenta y preferencias",
  });
  assert.deepEqual(breadcrumbFor("/configuracion/servicios"), {
    parent: { label: "Configuración", to: "/configuracion" },
    current: "Servicios",
  });
  assert.deepEqual(breadcrumbFor("/configuracion/horarios"), {
    parent: { label: "Configuración", to: "/configuracion" },
    current: "Horarios y bloqueos",
  });
  assert.deepEqual(breadcrumbFor("/configuracion/comunicaciones"), {
    parent: { label: "Configuración", to: "/configuracion" },
    current: "Comunicaciones",
  });
  assert.deepEqual(breadcrumbFor("/configuracion/permisos-clinicos"), {
    parent: { label: "Configuración", to: "/configuracion" },
    current: "Equipo y permisos",
  });
  assert.deepEqual(breadcrumbFor("/configuracion/dispositivos"), {
    parent: { label: "Configuración", to: "/configuracion" },
    current: "Dispositivos",
  });
  assert.deepEqual(breadcrumbFor("/configuracion/plantillas"), {
    parent: { label: "Configuración", to: "/configuracion" },
    current: "Plantillas clínicas",
  });
  assert.deepEqual(breadcrumbFor("/configuracion/exportacion"), {
    parent: { label: "Configuración", to: "/configuracion" },
    current: "Respaldo y exportación",
  });
  assert.deepEqual(breadcrumbFor("/configuracion/auditoria"), {
    parent: { label: "Configuración", to: "/configuracion" },
    current: "Auditoría",
  });
  assert.deepEqual(breadcrumbFor("/configuracion/inteligencia-artificial"), {
    parent: { label: "Configuración", to: "/configuracion" },
    current: "Inteligencia artificial",
  });
  assert.deepEqual(breadcrumbFor("/cambios"), { current: "Por revisar" });
  assert.deepEqual(breadcrumbFor("/acceso"), { current: "Acceso y preparación" });
  assert.deepEqual(breadcrumbFor("/registro"), { current: "Crear cuenta" });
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
  const cycleCount = readFileSync("src/features/inventory/InventoryCycleCountPage.tsx", "utf8");
  const timeline = readFileSync("src/features/appointments/DailyTimeline.tsx", "utf8");
  const lifecycle = readFileSync("src/features/appointments/LifecycleActions.tsx", "utf8");
  const patientsPage = readFileSync("src/features/patients/PatientsPage.tsx", "utf8");
  const patientEditor = readFileSync("src/features/patients/PatientEditorPage.tsx", "utf8");
  const patientForm = [
    readFileSync("src/features/patients/PatientForm.tsx", "utf8"),
    readFileSync("src/features/patients/PatientFormFields.tsx", "utf8"),
    readFileSync("src/features/patients/PatientFormFooter.tsx", "utf8"),
    readFileSync("src/features/patients/patient-form-persistence.ts", "utf8"),
  ].join("\n");
  const bookingFields = readFileSync("src/features/appointments/BookingFields.tsx", "utf8");
  const rescheduleForm = readFileSync("src/features/appointments/RescheduleForm.tsx", "utf8");
  const reschedulePage = readFileSync("src/features/appointments/ReschedulePage.tsx", "utf8");
  const appointmentPage = readFileSync("src/features/appointments/AppointmentPage.tsx", "utf8");
  const appointmentEditorPage = readFileSync("src/features/appointments/AppointmentEditorPage.tsx", "utf8");
  const perioPanel = readFileSync("src/features/clinical/ClinicalPeriodontogramPanel.tsx", "utf8");
  const growthPanel = readFileSync("src/features/clinical/ClinicalGrowthPanel.tsx", "utf8");
  const syncReview = readFileSync("src/features/sync/SyncReviewPage.tsx", "utf8");
  const accessPage = readFileSync("src/features/identity/AccessPage.tsx", "utf8");
  const identityApi = readFileSync("src/shared/api/identity.ts", "utf8");
  const diagnosticsPage = readFileSync("src/features/diagnostics/DiagnosticsPage.tsx", "utf8");
  const clinicalVisitModals = readFileSync("src/features/clinical/ClinicalVisitModals.tsx", "utf8");
  const inventoryItemModal = readFileSync("src/features/inventory/InventoryItemModal.tsx", "utf8");
  const inventoryQuickRestockModal = readFileSync("src/features/inventory/InventoryQuickRestockModal.tsx", "utf8");
  const inventoryCatalogModal = readFileSync("src/features/inventory/InventoryCatalogSettingsModal.tsx", "utf8");
  const inventoryTemplatesModal = readFileSync("src/features/inventory/InventoryTemplatesModal.tsx", "utf8");
  const vademecumCatalogBanner = readFileSync("src/features/vademecum/VademecumCatalogBanner.tsx", "utf8");
  const vademecumPage = readFileSync("src/features/vademecum/VademecumPage.tsx", "utf8");
  const vademecumMonographPage =
    readFileSync("src/features/vademecum/VademecumMonographPage.tsx", "utf8") +
    "\n" +
    readFileSync("src/features/vademecum/VademecumMonographSections.tsx", "utf8");
  const vademecumProductPage = readFileSync("src/features/vademecum/VademecumProductPage.tsx", "utf8");
  const vademecumSafetyPanel = readFileSync("src/features/vademecum/VademecumSafetyPanel.tsx", "utf8");
  const devicesPage = readFileSync("src/features/settings/DevicesSettingsPage.tsx", "utf8");
  const agendaPage = readFileSync("src/features/appointments/AgendaPage.tsx", "utf8");
  const scheduleSettings = readFileSync("src/features/scheduling/ScheduleSettingsPage.tsx", "utf8");
  const servicesPage = readFileSync("src/features/services/ServicesPage.tsx", "utf8");
  const teamSettings = readFileSync("src/features/settings/TeamClinicalSettingsPage.tsx", "utf8");
  const itemDetail = readFileSync("src/features/inventory/InventoryItemDetailPage.tsx", "utf8");
  const itemRestock = readFileSync("src/features/inventory/InventoryRestockPage.tsx", "utf8");
  const cycleCountPage = readFileSync("src/features/inventory/InventoryCycleCountPage.tsx", "utf8");
  const clinicalRecordPage = [
    readFileSync("src/features/clinical/ClinicalRecordPage.tsx", "utf8"),
    readFileSync("src/features/clinical/ClinicalRecordHeader.tsx", "utf8"),
    readFileSync("src/features/clinical/ClinicalRecordSectionView.tsx", "utf8"),
  ].join("\n");
  const clinicalProfileHub = readFileSync("src/features/clinical/ClinicalProfileHub.tsx", "utf8");
  const clinicalPairTabs = readFileSync("src/features/clinical/ClinicalPairTabs.tsx", "utf8");
  const diagnosticReportsSection = readFileSync(
    "src/features/clinical/ClinicalDiagnosticReportsSection.tsx",
    "utf8",
  );
  const toastHost = readFileSync("src/components/primitives/ToastHost.tsx", "utf8");
  const css = readAppCss();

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

  assert.match(layout, /document\.querySelector\('dialog\[open\], \[role="alertdialog"\]'\)/);
  assert.match(layout, /id="contenido"[^>]*tabIndex=\{-1\}/);
  assert.match(layout, /mobile-topbar-context/);
  assert.match(layout, /phone-more-links/);
  assert.match(layout, /aria-modal="true"/);
  assert.match(layout, /matchMedia\("\(max-width: 44rem\)"\)/);
  assert.match(layout, /inert=\{phoneMenu !== null\}/);
  assert.match(layout, /pendingPaletteRef/);
  assert.match(layout, /\/diagnostico/);
  assert.match(layout, /\/desarrollo/);
  assert.match(layout, /\/acceso/);
  assert.match(layout, /!sessionActive &&/);
  assert.match(layout, /account-switcher-menu/);
  assert.match(layout, /desktop-create-menu/);
  assert.match(layout, /\/cambios/);

  assert.match(timeline, /className="event-badges"/);
  assert.match(lifecycle, /addEventListener\("keydown",\s*onKeyDown,\s*true\)/);
  assert.match(lifecycle, /closest\("dialog\[open\]"\)/);
  assert.doesNotMatch(toastHost, /MutationObserver/);
  assert.doesNotMatch(toastHost, /setInterval/);
  assert.match(toastHost, /el\.showPopover\(\)/);
  assert.match(cycleCountPage, /profile-back-desktop/);
  assert.doesNotMatch(patientsPage, /<[^>]*role="menuitemradio"[^>]*aria-pressed=/);
  assert.match(syncReview, /<dl className="fact-grid"/);
  assert.match(syncReview, /className="stack-list"/);
  assert.match(accessPage, /className="stack-list/);
  assert.match(accessPage, /listLocalAccounts/);
  assert.match(accessPage, /switchAccount/);
  assert.match(accessPage, /activateAccount/);
  assert.match(accessPage, /Cuentas en este equipo/);
  assert.match(accessPage, /Buscar otras cuentas en el servidor/);
  assert.match(accessPage, /displayedServerAccounts/);
  assert.match(accessPage, /localUnavailable/);
  assert.match(accessPage, /generation\.current \+= 1/);
  assert.match(identityApi, /"identity_login_with_credentials"/);
  assert.match(identityApi, /"identity_complete_mfa"/);
  for (const legacyCmd of ["identity_begin_login", "identity_complete_login", "identity_cancel_login"]) {
    assert.doesNotMatch(identityApi, new RegExp(legacyCmd));
  }
  assert.match(accessPage, /<form\b/);
  assert.match(accessPage, /autoComplete="username"/);
  assert.match(accessPage, /autoComplete="current-password"/);
  assert.match(accessPage, /autoComplete="one-time-code"/);
  assert.match(accessPage, /inputMode="numeric"/);
  assert.match(accessPage, /setPassword\(""\)/);
  for (const iconName of ["Eye", "EyeSlash", "ShieldCheck"]) {
    assert.match(accessPage, new RegExp(`\\b${iconName}\\b`));
  }
  assert.doesNotMatch(accessPage, /navegador externo/i);
  assert.doesNotMatch(accessPage, /\bKeycloak\b/i);
  assert.match(css, /\.access-otp-input\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/);
  assert.match(devicesPage, /data-table--cards/);
  assert.match(scheduleSettings, /data-table--cards/);
  assert.match(servicesPage, /data-table--cards/);
  assert.match(teamSettings, /data-table--cards/);
  assert.match(itemDetail, /data-table--cards/);
  assert.match(itemRestock, /data-table--cards/);

  assert.match(palette, /palette-item/);
  assert.doesNotMatch(palette, /style=\{\{/);
  assert.match(inventoryCatalogModal, /data-table--cards/);
  assert.match(inventoryTemplatesModal, /data-table--cards/);
  for (const modalSource of [clinicalVisitModals, inventoryItemModal, inventoryQuickRestockModal]) {
    assert.match(modalSource, /initialFocusRef=/);
    assert.doesNotMatch(modalSource, /\bautoFocus\b/);
  }

  for (const source of [layout, diagnosticsPage, accessPage, syncReview, devicesPage, agendaPage, patientsPage]) {
    assert.doesNotMatch(source, /style=\{\{/);
  }

  assert.match(cycleCount, /data-label="Sistema"/);
  assert.match(cycleCount, /data-label="Conteo físico"/);
  assert.match(cycleCount, /data-label="Diferencia"/);

  assert.match(patientForm, /phone-row/);
  assert.match(patientForm, /doc-row/);
  assert.match(patientEditor, /profile-back-desktop/);
  assert.match(bookingFields, /field-pair--clocks/);
  assert.match(rescheduleForm, /field-pair--clocks/);
  assert.doesNotMatch(reschedulePage, /profile-back-desktop/);
  assert.match(appointmentPage, /profile-back-desktop/);
  assert.match(appointmentEditorPage, /profile-back-desktop/);
  assert.match(perioPanel, /\bCheck\b/);
  assert.match(perioPanel, /data-site=/);
  assert.match(growthPanel, /growth-axis/);
  assert.match(growthPanel, /viewBox="0 0 760 320"/);

  assert.match(css, /--radius-sheet:\s*22px;/);
  assert.match(css, /\.badge\[data-tone\]:has\(> svg\)::before\s*\{\s*display:\s*none;/);
  assert.match(css, /\.directory-tools \.directory-menu/);
  assert.match(css, /\.avatar--tone-1/);
  assert.match(css, /\.ped-aapd-table tbody td \.badge/);
  assert.match(css, /data-table--cards/);
  assert.match(css, /@media screen and \(max-width: 44rem\)/);
  assert.match(css, /\.ng-select\.select/);
  assert.match(css, /@media print\s*\{[\s\S]*$/);
  const collectCssBlocks = (header) => {
    const blocks = [];
    let from = 0;
    while (true) {
      const start = css.indexOf(header, from);
      if (start < 0) break;
      const open = css.indexOf("{", start);
      if (open < 0) break;
      let depth = 0;
      let end = css.length;
      for (let i = open; i < css.length; i += 1) {
        if (css[i] === "{") depth += 1;
        else if (css[i] === "}") {
          depth -= 1;
          if (depth === 0) {
            end = i + 1;
            break;
          }
        }
      }
      blocks.push(css.slice(open, end));
      from = end;
    }
    return blocks;
  };
  const coarseBlocks = collectCssBlocks("@media (pointer: coarse), (max-width: 44rem)");
  assert.ok(
    coarseBlocks.some((block) => /\.ng-date-day\s*\{[^}]*min-inline-size:\s*0/.test(block)),
    "Falta min-inline-size: 0 en .ng-date-day bajo @media (pointer: coarse), (max-width: 44rem)",
  );
  assert.match(css, /@media \(max-width: 62rem\)/);
  assert.match(css, /@media \(max-width: 44rem\)/);
  assert.match(css, /@media \(hover: hover\)/);
  assert.match(css, /prefers-reduced-motion: no-preference/);
  assert.match(css, /\.phone-links:not\(\[hidden\]\)/);
  assert.match(css, /scroll-padding-bottom/);
  assert.match(css, /\.settings-mobile-strip/);
  assert.match(css, /\.ng-toast-stack\s*\{[^}]*--mobile-tabbar-height/s);
  assert.match(css, /\.modal\s*\{[^}]*margin:\s*auto/);
  assert.match(css, /\.modal:not\(\.modal--shell\) > \.dialog-head/);
  assert.match(css, /\.modal:not\(\.modal--shell\) > form > \.form-actions/);
  assert.match(css, /\.modal::backdrop(?:\s*,\s*dialog::backdrop)?\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /\.modal::backdrop(?:\s*,\s*dialog::backdrop)?\s*\{[^}]*overscroll-behavior:\s*contain/);
  const printBlock = collectCssBlocks("@media print").join("\n");
  assert.ok(printBlock.length > 0, "Falta @media print");
  assert.match(printBlock, /\.ng-toast-stack/);
  assert.match(css, /\.modal\[role="alertdialog"\]\s+\.modal-footer\s*>\s*\.btn--primary/);
  assert.equal(
    (css.match(/@media\s*\(min-width:\s*44\.0625rem\)\s*and\s*\(max-width:\s*63\.9375rem\)\s*\{\s*\.settings-mobile-strip/g) ?? []).length,
    1,
  );
  assert.match(vademecumCatalogBanner, /localStorage/);
  assert.match(vademecumCatalogBanner, /Ocultar aviso del catálogo/);
  assert.match(vademecumPage, /<h1 className="page-heading">Vademecum<\/h1>/);
  assert.doesNotMatch(vademecumPage, /Vademecum venezolano/);
  assert.doesNotMatch(vademecumPage, /vad-monograph-grid|vad-monograph-card/);
  assert.doesNotMatch(vademecumPage, />Revisión</);
  assert.doesNotMatch(vademecumPage, />Vinculación</);
  assert.match(vademecumPage, /const atcCode = item\.atc\.code\.trim\(\)/);
  assert.match(vademecumPage, /\{atcCode &&/);
  assert.match(vademecumPage, /filterDistinctAliases/);
  assert.match(vademecumPage, /vad-table-product-link/);
  assert.match(vademecumPage, /vad-table-ingredient/);
  assert.match(vademecumPage, /vad-nowrap/);
  assert.match(css, /\.vad-nowrap\s*\{[^}]*white-space:\s*nowrap;/);
  assert.doesNotMatch(css, /\.vad-table--products\s+td:nth-child\(2\)/);
  assert.match(css, /\.vad-table-ingredient\s*\{/);
  assert.ok(
    css.indexOf(".vad-alert-card--danger") > css.indexOf(".vad-disclosure {"),
    ".vad-alert-card--danger must come after .vad-disclosure so severity styling wins",
  );
  assert.match(css, /\.vad-disclosure\[open\]\s*>\s*\.vad-disclosure__summary\s+\.vad-disclosure__preview/);
  assert.doesNotMatch(
    css,
    /\.vad-(?:alert-card|pop-card|safety-card|precaution-item)[^{]*\{[^}]*border-inline-start/,
  );
  assert.match(css, /\.vad-section\s*\{[^}]*align-content:\s*start;/);
  assert.match(vademecumMonographPage, /vad-hero-metrics/);
  assert.match(vademecumMonographPage, /vad-posology-list/);
  assert.match(vademecumMonographPage, /vad-disclosure/);
  assert.match(vademecumMonographPage, /<details/);
  assert.match(vademecumMonographPage, /<VademecumSafetyPanel\s+key=\{monograph\.id\}/);
  assert.match(vademecumMonographPage, /isRedundantPopulationNote/);
  assert.match(vademecumMonographPage, /setProducts\(\[\]\)/);
  assert.match(vademecumMonographPage, /setProductsTotal\(0\)/);
  assert.match(vademecumMonographPage, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(vademecumMonographPage, /\bShieldCheck\b/);
  assert.doesNotMatch(vademecumSafetyPanel, /\bShieldCheck\b/);
  assert.match(vademecumProductPage, /formatMonographIdLabel/);
  assert.match(vademecumProductPage, /formatRegistryText/);
  assert.doesNotMatch(vademecumProductPage, /vad-monograph-hero__badges/);
  for (const iconName of ["Atom", "UsersThree", "Prescription", "ShieldWarning", "Flask"]) {
    assert.match(vademecumMonographPage, new RegExp(`\\b${iconName}\\b`));
  }

  assert.match(css, /\.vad-table thead th\s*\{[^}]*text-align:\s*start;/);
  assert.match(css, /@media \(min-width: 48rem\)\s*\{\s*\.vad-population-grid\s*\{\s*grid-template-columns:\s*repeat\(2,/);
  assert.match(css, /\.vad-empty-inline\s*\{[^}]*var\(--color-surface-secondary\)/);
  assert.doesNotMatch(css, /\.vad-empty-inline\s*\{[^}]*var\(--color-status-success/);
  for (const hiddenInPrint of [
    ".vad-toc",
    ".vad-search-toolbar",
    ".vad-pagination",
    ".clinical-profile-hub__nav",
    ".clinical-pair-tabs",
  ]) {
    assert.ok(printBlock.includes(hiddenInPrint), `Falta ${hiddenInPrint} en @media print`);
  }
  for (const permKey of ["clinicalProfile", "allergies", "conditions", "antecedents", "immunizations"]) {
    assert.match(
      clinicalProfileHub,
      new RegExp(`canReadChartSection\\(permissions,\\s*"${permKey}"\\)`),
    );
  }
  assert.match(clinicalRecordPage, /clinical-safety-strip/);
  assert.match(clinicalRecordPage, /isProfileHubSection\(activeSection\)/);
  assert.doesNotMatch(clinicalProfileHub, /Datos de referencia, alergias, condiciones/);
  assert.match(clinicalProfileHub, /scrollNonce/);
  assert.match(clinicalProfileHub, /preventScroll:\s*true/);
  assert.match(clinicalRecordPage, /canonicalNavSection/);
  assert.match(clinicalRecordPage, /<ClinicalPairTabs/);
  assert.match(clinicalRecordPage, /sameUrl/);
  assert.match(clinicalRecordPage, /recordStatus !== "entered-in-error"/);
  assert.match(diagnosticReportsSection, /onSelectId\(first\.reportId,\s*\{\s*replace:\s*true\s*\}\)/);
  assert.match(clinicalPairTabs, /clinical-pair-tabs/);
  assert.match(css, /\.clinical-pair-tabs\s*\{/);
  assert.match(css, /\.clinical-pair-tab\.btn\s*\{[^}]*margin-block-end:\s*-1px;/);
  const mobileMediaBlocks = collectCssBlocks("@media screen and (max-width: 44rem)");
  assert.ok(
    mobileMediaBlocks.some((block) => /\.clinical-pair-tab\.btn\s*\{[^}]*flex-wrap:\s*wrap;/.test(block)),
    "Falta flex-wrap en .clinical-pair-tab.btn bajo @media screen and (max-width: 44rem)",
  );
  assert.match(css, /\.clinical-detail h4/);
  assert.match(css, /\.clinical-safety-chip--btn\.is-alert:hover/);
  assert.match(css, /\.clinical-safety-chip > span\s*\{[^}]*text-overflow:\s*ellipsis;/);
  const coarseOrMobileBlocks = collectCssBlocks("@media (max-width: 44rem), (pointer: coarse)");
  assert.ok(
    coarseOrMobileBlocks.some((block) =>
      /\.clinical-pair-tab\.btn,\s*\.clinical-safety-chip--btn\s*\{\s*min-block-size:\s*44px;/.test(block),
    ),
    "Falta min-block-size: 44px para .clinical-pair-tab.btn y .clinical-safety-chip--btn",
  );
  assert.doesNotMatch(
    css,
    /\.(?:clinical-hub-block|clinical-safety-chip|clinical-pair-tab)[^{]*\{[^}]*border-(?:inline-start|left)/,
  );
  assert.doesNotMatch(css, /font-size:\s*(11|13|14|15)px/);
  assert.doesNotMatch(css, /#fff\b|#ffffff\b/i);
});

test("T21 · los 10 paneles legacy de /desarrollo y requestWelcomeWizard fueron eliminados", async () => {
  const { existsSync } = await import("node:fs");
  const removed = [
    "src/CorePanel.tsx",
    "src/features/settings/SettingsPanel.tsx",
    "src/features/services/ServicesPanel.tsx",
    "src/features/scheduling/SchedulingPanel.tsx",
    "src/features/scheduling/AgendaEditor.tsx",
    "src/features/scheduling/AvailabilityPanel.tsx",
    "src/features/appointments/AppointmentsPanel.tsx",
    "src/features/appointments/AgendaPanel.tsx",
    "src/features/appointments/BookingPanel.tsx",
    "src/features/appointments/AppointmentActions.tsx",
  ];
  for (const rel of removed) {
    assert.equal(existsSync(rel), false, `${rel} debe estar eliminado`);
  }
  const onboarding = readFileSync("src/features/onboarding/OnboardingContext.tsx", "utf8");
  assert.doesNotMatch(onboarding, /requestWelcomeWizard|pendingAutoWizardRef/);
  const devPage = readFileSync("src/app/DevelopmentPage.tsx", "utf8");
  assert.doesNotMatch(devPage, /CorePanel|SettingsPanel|ServicesPanel|SchedulingPanel|AppointmentsPanel/);
});
