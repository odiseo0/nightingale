import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  ALL_ONBOARDING_TARGET_IDS,
  buildOnboardingCapabilities,
  getAvailableTours,
  getWizardSteps,
  isOwnerManager,
  isTourAvailableOnPath,
} from "../../src/features/onboarding/catalog.ts";
import { evaluateSetupReadiness } from "../../src/features/onboarding/readiness.ts";

function collectTsxFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectTsxFiles(full));
    } else if (full.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

const NONE_CLINICAL = {
  clinicalProfile: "none",
  conditions: "none",
  allergies: "none",
  encounters: "none",
  notes: "none",
  measurements: "none",
  immunizations: "none",
  antecedents: "none",
  carePlans: "none",
  declaredMedications: "none",
  diagnosticReports: "none",
  specialtyTemplates: "none",
};

const FULL_CLINICAL = {
  clinicalProfile: "read_write",
  conditions: "read_write",
  allergies: "read_write",
  encounters: "read_write",
  notes: "read_write",
  measurements: "read_write",
  immunizations: "read_write",
  antecedents: "read_write",
  carePlans: "read_write",
  declaredMedications: "read_write",
  diagnosticReports: "read_write",
  specialtyTemplates: "read_write",
};

test("catalog filtra tours y pasos del wizard según viewerRole, canManage y permisos reales", () => {
  const ownerFull = buildOnboardingCapabilities({
    viewerRole: "owner",
    canManage: true,
    clinicalPermissions: FULL_CLINICAL,
    clinicalDocumentPermissions: {
      clinicalDocumentsRead: "granted",
      clinicalDocumentsDraft: "granted",
    },
    canReadInventory: true,
    canManageInventory: true,
    enabledSpecialtyModules: ["pediatrics", "dentistry"],
  });

  assert.equal(isOwnerManager(ownerFull), true);
  assert.deepEqual(
    getWizardSteps(ownerFull).map((s) => s.id),
    ["welcome", "workflow", "setup", "tours"],
  );
  const ownerTours = getAvailableTours(ownerFull);
  assert.deepEqual(
    ownerTours.map((t) => t.id),
    ["agenda", "patients", "clinical", "inventory", "vademecum", "settings"],
  );
  const clinicalTour = ownerTours.find((t) => t.id === "clinical");
  assert.ok(clinicalTour);
  assert.equal(clinicalTour.kind, "contextual");
  assert.equal(clinicalTour.route, undefined);
  assert.ok(
    clinicalTour.steps.some((s) => s.targetId === "clinical-specialty-section"),
  );

  // Nunca inferir rol desde canManage: un owner con canManage:false no ve el paso setup
  const ownerReadOnly = buildOnboardingCapabilities({
    viewerRole: "owner",
    canManage: false,
    clinicalPermissions: NONE_CLINICAL,
    canReadInventory: false,
  });
  assert.equal(isOwnerManager(ownerReadOnly), false);
  assert.deepEqual(
    getWizardSteps(ownerReadOnly).map((s) => s.id),
    ["welcome", "workflow", "tours"],
  );

  // Asistente puramente administrativo: sin clínica ni inventario
  const adminAssistant = buildOnboardingCapabilities({
    viewerRole: "assistant",
    canManage: false,
    clinicalPermissions: NONE_CLINICAL,
    canReadInventory: false,
  });
  assert.equal(isOwnerManager(adminAssistant), false);
  assert.deepEqual(
    getAvailableTours(adminAssistant).map((t) => t.id),
    ["agenda", "patients", "vademecum", "settings"],
  );

  // Asistente con solo lectura de alergias y sin permisos de escritura ni especialidades
  const allergyReaderAssistant = buildOnboardingCapabilities({
    viewerRole: "assistant",
    canManage: false,
    clinicalPermissions: { ...NONE_CLINICAL, allergies: "read" },
    canReadInventory: true,
    canManageInventory: false,
    enabledSpecialtyModules: ["pediatrics"],
  });
  const assistantTours = getAvailableTours(allergyReaderAssistant);
  assert.deepEqual(
    assistantTours.map((t) => t.id),
    ["agenda", "patients", "clinical", "inventory", "vademecum", "settings"],
  );
  const assistantClinical = assistantTours.find((t) => t.id === "clinical");
  assert.ok(assistantClinical);
  assert.deepEqual(
    assistantClinical.steps.map((s) => s.targetId),
    ["clinical-safety-strip", "clinical-sections-nav"],
  );

  // Vademecum sigue el orden visual real: banner -> buscador -> pestañas
  const vademecumTour = assistantTours.find((t) => t.id === "vademecum");
  assert.ok(vademecumTour);
  assert.deepEqual(
    vademecumTour.steps.map((s) => s.targetId),
    ["vademecum-banner", "vademecum-search", "vademecum-tabs"],
  );

  // El texto de clinical-specialty-step nunca menciona especialidades sin permiso real
  const encountersOnlyWithBothModules = buildOnboardingCapabilities({
    viewerRole: "assistant",
    canManage: false,
    clinicalPermissions: { ...NONE_CLINICAL, encounters: "read" },
    canReadInventory: false,
    enabledSpecialtyModules: ["pediatrics", "dentistry"],
  });
  const encStep = getAvailableTours(encountersOnlyWithBothModules)
    .find((t) => t.id === "clinical")
    ?.steps.find((s) => s.id === "clinical-specialty-step");
  assert.ok(encStep);
  assert.match(encStep.body, /Pediatría/);
  assert.doesNotMatch(encStep.body, /Odontología/);

  const dentalOnlyWithBothModules = buildOnboardingCapabilities({
    viewerRole: "assistant",
    canManage: false,
    clinicalPermissions: { ...NONE_CLINICAL, specialtyTemplates: "read" },
    canReadInventory: false,
    enabledSpecialtyModules: ["pediatrics", "dentistry"],
  });
  const dentalStep = getAvailableTours(dentalOnlyWithBothModules)
    .find((t) => t.id === "clinical")
    ?.steps.find((s) => s.id === "clinical-specialty-step");
  assert.ok(dentalStep);
  assert.match(dentalStep.body, /Odontología/);
  assert.doesNotMatch(dentalStep.body, /Pediatría/);
});

test("clinical tour es estrictamente contextual y nunca navega sin ficha abierta", () => {
  const caps = buildOnboardingCapabilities({
    viewerRole: "owner",
    canManage: true,
    clinicalPermissions: FULL_CLINICAL,
    canReadInventory: false,
  });
  const tours = getAvailableTours(caps);
  const agenda = tours.find((t) => t.id === "agenda");
  const clinical = tours.find((t) => t.id === "clinical");
  assert.ok(agenda && clinical);

  assert.equal(isTourAvailableOnPath(agenda, "/pacientes"), true);
  assert.equal(isTourAvailableOnPath(clinical, "/agenda"), false);
  assert.equal(isTourAvailableOnPath(clinical, "/pacientes"), false);
  assert.equal(isTourAvailableOnPath(clinical, "/paciente/p-123"), false);
  assert.equal(isTourAvailableOnPath(clinical, "/paciente/p-123/clinica"), true);
  assert.equal(
    isTourAvailableOnPath(clinical, "/paciente/p-123/clinica?section=notes"),
    true,
  );
});

test("evaluateSetupReadiness calcula progreso local real sin llamadas online-only", () => {
  const empty = evaluateSetupReadiness({
    accountScreen: null,
    bookingContext: null,
    scheduleRules: [],
  });
  assert.equal(empty.completedRequired, 0);
  assert.equal(empty.totalRequired, 4);

  const partial = evaluateSetupReadiness({
    accountScreen: {
      viewerRole: "owner",
      canManage: true,
      preferences: {
        theme: "light",
        servicesShowInactive: true,
        hourFormat: "24",
        onboardingState: {
          schemaVersion: 1,
          welcomeStatus: "pending",
          bannerDismissed: false,
          tours: {
            agenda: false,
            patients: false,
            clinical: false,
            inventory: false,
            vademecum: false,
            settings: false,
          },
        },
      },
      account: {
        accountId: "acc-1",
        displayName: "Consulta de Prueba",
        timeZone: "America/Caracas",
        locationName: "Centro",
        locationAddress: "Av 1",
        locationCity: "Caracas",
        locationState: "DC",
        locationCountry: "VE",
        policy: {
          noShowGraceMinutes: 15,
          remindersEnabled: false,
          reminderIncludeAppointmentLink: false,
        },
        status: "active",
        version: 1,
        updatedAt: null,
      },
    },
    bookingContext: {
      timeZone: "America/Caracas",
      noShowGraceMinutes: 15,
      patients: [],
      professionals: [
        {
          accepted: {
            professionalId: "prof-1",
            userId: "u-1",
            publicName: "Dra. Prueba",
            status: "active",
            version: 1,
          },
          provisional: null,
          isProvisional: false,
          localChanges: [],
        },
      ],
      offers: [
        {
          accepted: {
            professionalId: "prof-1",
            serviceId: "srv-1",
            name: "Consulta",
            defaultDurationMinutes: 30,
            durationMinutesOverride: null,
            effectiveDurationMinutes: 30,
            serviceStatus: "active",
            status: "active",
            version: 1,
            serviceVersion: 1,
          },
          provisional: null,
          isProvisional: false,
          localChanges: [],
        },
      ],
    },
    scheduleRules: [
      {
        accepted: {
          version: 1,
          state: {
            ruleId: "r-1",
            professionalId: "prof-1",
            isoWeekday: 1,
            localStartMinute: 480,
            localEndMinute: 720,
            validFrom: "2026-01-01",
            validUntil: null,
            status: "active",
          },
        },
        provisional: null,
        operations: [],
      },
    ],
  });
  assert.equal(partial.completedRequired, 4);
  assert.equal(partial.totalRequired, 4);

  // Una oferta desactivada en estado provisional local no debe contar como activa
  const inactiveProvisionalOffer = evaluateSetupReadiness({
    accountScreen: null,
    bookingContext: {
      timeZone: "America/Caracas",
      noShowGraceMinutes: 15,
      patients: [],
      professionals: [],
      offers: [
        {
          accepted: {
            professionalId: "prof-1",
            serviceId: "srv-1",
            name: "Consulta",
            defaultDurationMinutes: 30,
            durationMinutesOverride: null,
            effectiveDurationMinutes: 30,
            serviceStatus: "active",
            status: "active",
            version: 1,
            serviceVersion: 1,
          },
          provisional: {
            professionalId: "prof-1",
            serviceId: "srv-1",
            durationMinutesOverride: null,
            status: "inactive",
          },
          isProvisional: true,
          localChanges: [],
        },
      ],
    },
    scheduleRules: [],
  });
  assert.equal(
    inactiveProvisionalOffer.items.find((item) => item.id === "services")?.done,
    false,
  );

  const readinessSrc = readFileSync("src/features/onboarding/readiness.ts", "utf8");
  assert.doesNotMatch(readinessSrc, /listAccountMembers|listAccountInvitations/);
});

test("correspondencia 1:1 de anclas data-onboarding-target y guardas de accesibilidad/diseño", () => {
  const foundTargets = new Set();
  for (const file of collectTsxFiles("src")) {
    const src = readFileSync(file, "utf8");
    for (const match of src.matchAll(/(?<!\[)data-onboarding-target=(?:"([^"]+)"|\{[^}"]*"([^"]+)"[^}]*\})/g)) {
      const id = match[1] ?? match[2];
      if (id) foundTargets.add(id);
    }
  }

  for (const expectedId of ALL_ONBOARDING_TARGET_IDS) {
    assert.equal(
      foundTargets.has(expectedId),
      true,
      `Falta data-onboarding-target="${expectedId}" en src/**/*.tsx`,
    );
  }
  for (const foundId of foundTargets) {
    assert.equal(
      ALL_ONBOARDING_TARGET_IDS.includes(foundId),
      true,
      `Ancla huérfana data-onboarding-target="${foundId}" no declarada en catalog.ts`,
    );
  }

  const wizardSrc = readFileSync("src/features/onboarding/WelcomeWizardModal.tsx", "utf8");
  assert.match(wizardSrc, /initialFocusRef=/);
  assert.match(wizardSrc, /restoreFocus=\{/);
  assert.match(wizardSrc, /wizardOpen && currentStep\.id === "setup"/);
  assert.doesNotMatch(wizardSrc, /\bautoFocus\b/);

  const spotlightSrc = readFileSync("src/features/onboarding/SpotlightTour.tsx", "utf8");
  assert.match(spotlightSrc, /popover="manual"/);
  assert.match(spotlightSrc, /role="dialog"/);
  assert.match(spotlightSrc, /aria-live="polite"/);
  assert.match(spotlightSrc, /event\.key === "Escape"/);
  assert.match(spotlightSrc, /hidden=\{!hasHighlight\}/);
  assert.match(spotlightSrc, /\.phone-links:not\(\[hidden\]\)/);
  assert.match(spotlightSrc, /hasBlockingLayer/);
  assert.match(spotlightSrc, /onTourRoute/);
  assert.match(spotlightSrc, /isElementRenderable/);
  assert.match(spotlightSrc, /!popover\.contains\(document\.activeElement\)/);
  assert.match(spotlightSrc, /},\s*\[visible\]\);/);
  assert.match(spotlightSrc, /setHasHighlight\(false\)/);
  assert.doesNotMatch(spotlightSrc, /if \(visible \|\| !popover\) return;/);

  const onboardingCss = readFileSync("src/styles/onboarding.css", "utf8");
  assert.match(onboardingCss, /\.onboarding-popover\s*\{[^}]*inset:\s*auto;/);
  assert.match(onboardingCss, /\.onboarding-popover\[data-mode="measuring"\]\s*\{[^}]*opacity:\s*0;/);
  assert.doesNotMatch(onboardingCss, /\[data-open="false"\]/);

  const layoutSrc = readFileSync("src/app/AppLayout.tsx", "utf8");
  assert.match(layoutSrc, /helpOpen && \(\s*<HelpOnboardingHub/);

  const hubSrc = readFileSync("src/features/onboarding/HelpOnboardingHub.tsx", "utf8");
  assert.doesNotMatch(hubSrc, /showToast/);
  assert.match(hubSrc, /role=\{resetFeedback\.tone === "error" \? "alert" : "status"\}/);

  const patientsSrc = readFileSync("src/features/patients/PatientsPage.tsx", "utf8");
  assert.doesNotMatch(
    patientsSrc,
    /className="patient-directory"[^>]*data-onboarding-target="patients-list"/,
  );

  const bannerSrc = readFileSync("src/features/onboarding/OnboardingBanner.tsx", "utf8");
  assert.doesNotMatch(bannerSrc, /role="tab(?:list)?"/);

  const printCss = readFileSync("src/styles/print.css", "utf8");
  assert.match(printCss, /\.onboarding-banner/);
  assert.match(printCss, /\.onboarding-spotlight-ring/);
  assert.match(printCss, /\.onboarding-popover/);
});

test("initial practice setup flow and calm no-account settings states", () => {
  const accessSrc = readFileSync("src/features/identity/AccessPage.tsx", "utf8");
  assert.match(accessSrc, /accounts\.length === 0/);
  assert.match(accessSrc, /to="\/registro"/);

  const locationSrc = readFileSync("src/features/identity/wizard/StepPracticeLocation.tsx", "utf8");
  assert.match(locationSrc, /className="settings-fieldset"/);
  assert.match(locationSrc, /<Select/);

  const specialtiesSrc = readFileSync("src/features/identity/wizard/StepSpecialties.tsx", "utf8");
  assert.match(specialtiesSrc, /createPractice\(/);
  assert.match(specialtiesSrc, /className="specialty-modules-clusters"/);

  const summarySrc = readFileSync("src/features/identity/wizard/StepSummary.tsx", "utf8");
  assert.match(summarySrc, /welcomeStatus:\s*"completed"/);

  const buildRs = readFileSync("src-tauri/build.rs", "utf8");
  assert.match(buildRs, /"identity_create_practice"/);
  const capJson = readFileSync("src-tauri/capabilities/default.json", "utf8");
  assert.match(capJson, /"allow-identity-create-practice"/);

  const noAccountSrc = readFileSync("src/features/settings/NoActiveAccountState.tsx", "utf8");
  assert.match(noAccountSrc, /to="\/acceso"/);

  for (const pagePath of [
    "src/features/settings/AccountSettingsPage.tsx",
    "src/features/services/ServicesPage.tsx",
    "src/features/scheduling/ScheduleSettingsPage.tsx",
    "src/features/settings/CommunicationsSettingsPage.tsx",
    "src/features/settings/TeamClinicalSettingsPage.tsx",
  ]) {
    const src = readFileSync(pagePath, "utf8");
    assert.match(src, /NoActiveAccountState/);
    assert.match(src, /isNoActiveAccountError/);
  }
});

test("isNoActiveAccountError distinguishes missing session from real permission denials", async () => {
  const ts = await import("typescript");
  const source = readFileSync("src/features/settings/NoActiveAccountState.tsx", "utf8");
  const compiled = ts.default.transpileModule(source, {
    compilerOptions: {
      module: ts.default.ModuleKind.ESNext,
      target: ts.default.ScriptTarget.ES2022,
      jsx: ts.default.JsxEmit.ReactJSX,
    },
  }).outputText;
  const runnable = compiled
    .replace(/^import .*$/gm, "")
    .replace(/export default function NoActiveAccountState[\s\S]*$/m, "");
  const mod = await import(`data:text/javascript;base64,${Buffer.from(runnable).toString("base64")}`);
  const { isNoActiveAccountError } = mod;

  assert.equal(isNoActiveAccountError({ code: "AUTHENTICATION_REQUIRED" }), true);
  assert.equal(
    isNoActiveAccountError({ code: "PERMISSION_DENIED", message: "la cuenta no tiene acceso activo" }),
    true,
  );
  assert.equal(
    isNoActiveAccountError({ code: "PERMISSION_DENIED", message: "el acceso a la cuenta no está activo" }),
    true,
  );
  assert.equal(
    isNoActiveAccountError({ code: "PERMISSION_DENIED", message: "la cuenta no está activa" }),
    true,
  );
  assert.equal(
    isNoActiveAccountError(JSON.stringify({ code: "PERMISSION_DENIED", message: "la cuenta no está activa" })),
    true,
  );
  assert.equal(
    isNoActiveAccountError({ code: "PERMISSION_DENIED" }),
    true,
  );
  assert.equal(
    isNoActiveAccountError({ code: "PERMISSION_DENIED", message: "la acción requiere permiso de propietario" }),
    false,
  );
  assert.equal(
    isNoActiveAccountError({ code: "PERMISSION_DENIED", message: "la acción no tiene permiso local" }),
    false,
  );
  assert.equal(
    isNoActiveAccountError({ code: "PERMISSION_DENIED", message: "no tiene permiso local para esta acción clínica" }),
    false,
  );
});
