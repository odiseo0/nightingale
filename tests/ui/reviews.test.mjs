import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHART_SECTION_LABELS } from "../../src/features/clinical/record-helpers.ts";
import {
  needsIntervention,
  reviewRoute,
} from "../../src/features/sync/presentation.ts";

test("Solo conflicto, rechazo y revisión requerida exigen intervención", () => {
  assert.equal(needsIntervention("conflict"), true);
  assert.equal(needsIntervention("rejected"), true);
  assert.equal(needsIntervention("review_required"), true);
  assert.equal(needsIntervention("pending"), false);
  assert.equal(needsIntervention("in_flight"), false);
  assert.equal(needsIntervention("retryable"), false);
  assert.equal(needsIntervention("unknown"), false);
  assert.equal(needsIntervention("accepted"), false);
});

test("El resultado desconocido sigue automático: no se lista ni se duplica", () => {
  // unknown se recupera con la misma identidad; la clasificación lo trata
  // como espera, no como intervención.
  assert.equal(needsIntervention("unknown"), false);
});

test("Las citas enlazan por su clave de entidad", () => {
  assert.equal(reviewRoute("appointment", "019a1234-0000-7000-8000-000000000010"), "/cita/019a1234-0000-7000-8000-000000000010");
  assert.equal(reviewRoute("appointment", { appointmentId: "a1" }), "/cita/a1");
});

test("Las fichas enlazan por su clave de entidad", () => {
  assert.equal(reviewRoute("patient_profile", "p1"), "/paciente/p1");
  assert.equal(reviewRoute("patient_profile", { patientId: "p2" }), "/paciente/p2");
});

test("Las entidades de configuración y clínica mapean a sus rutas reales y ChartSectionId válidos", () => {
  assert.equal(reviewRoute("account", "acc-1"), "/configuracion/cuenta");
  assert.equal(reviewRoute("account_device", "dev-1"), "/configuracion/dispositivos");
  assert.equal(reviewRoute("schedule_rule", "r1"), "/configuracion/horarios");
  assert.equal(reviewRoute("schedule_exception", "e1"), "/configuracion/horarios");
  assert.equal(reviewRoute("schedule_block", "b1"), "/configuracion/horarios");
  assert.equal(reviewRoute("service", "s1"), "/configuracion/servicios");
  assert.equal(reviewRoute("service_offer", "o1"), "/configuracion/servicios");
  assert.equal(reviewRoute("specialty_template", "t1"), "/configuracion/plantillas");
  assert.equal(reviewRoute("inventory_movement", "m1"), "/inventario");

  const validSections = new Set(Object.keys(CHART_SECTION_LABELS));
  const clinicalCases = [
    ["clinical_encounter", { patientId: "p1", encounterId: "enc-1" }, "/paciente/p1/clinica?seccion=encounters&registro=enc-1"],
    ["clinical_encounter_addendum", { patientId: "p1", encounterId: "enc-1" }, "/paciente/p1/clinica?seccion=encounters&registro=enc-1"],
    ["encounter_diagnosis", { patientId: "p1" }, "/paciente/p1/clinica?seccion=encounters"],
    ["general_physical_exam", { patientId: "p1", encounterId: "enc-2" }, "/paciente/p1/clinica?seccion=encounters&registro=enc-2"],
    ["declared_medication", { patientId: "p1" }, "/paciente/p1/clinica?seccion=declaredMedications"],
    ["clinical_document", { patientId: "p1" }, "/paciente/p1/clinica?seccion=clinicalDocuments"],
    ["patient_clinical_profile", "p1", "/paciente/p1/clinica?seccion=clinicalProfile"],
    ["patient_clinical_section_review", "p1", "/paciente/p1/clinica?seccion=clinicalProfile"],
    ["patient_clinical_section_review", { patientId: "p1", section: "conditions" }, "/paciente/p1/clinica?seccion=conditions"],
    ["patient_clinical_section_review", { patientId: "p1", section: "allergies" }, "/paciente/p1/clinica?seccion=allergies"],
    ["patient_allergy_intolerance", { patientId: "p1" }, "/paciente/p1/clinica?seccion=allergies"],
    ["dental_finding", { patientId: "p1" }, "/paciente/p1/clinica?seccion=dental"],
    ["pediatric_dental_preventive_record", { patientId: "p1" }, "/paciente/p1/clinica?seccion=dental"],
    ["pediatric_screening", { patientId: "p1" }, "/paciente/p1/clinica?seccion=pediatric"],
    ["care_plan", { patientId: "p1" }, "/paciente/p1/clinica?seccion=carePlans"],
    ["care_plan_goal", { patientId: "p1" }, "/paciente/p1/clinica?seccion=carePlans"],
    ["care_plan_action", { patientId: "p1" }, "/paciente/p1/clinica?seccion=carePlans"],
    ["care_plan_review", { patientId: "p1" }, "/paciente/p1/clinica?seccion=carePlans"],
    ["diagnostic_report", { patientId: "p1" }, "/paciente/p1/clinica?seccion=diagnosticReports"],
    ["diagnostic_report_result", { patientId: "p1" }, "/paciente/p1/clinica?seccion=diagnosticReports"],
    ["report_attachment", { patientId: "p1" }, "/paciente/p1/clinica?seccion=diagnosticReports"],
    ["specialty_record", { patientId: "p1" }, "/paciente/p1/clinica?seccion=specialtyTemplates"],
  ];

  for (const [entityType, entityKey, expected] of clinicalCases) {
    const route = reviewRoute(entityType, entityKey);
    assert.equal(route, expected, `${entityType}`);
    const query = route.split("?")[1] ?? "";
    const seccion = new URLSearchParams(query).get("seccion");
    assert.ok(seccion && validSections.has(seccion), `Invalid seccion "${seccion}" for ${entityType}`);
  }

  assert.equal(reviewRoute("patient_contact", { patientId: "p1", contactPersonId: "c1" }), "/paciente/p1");
  assert.equal(reviewRoute("patient_contact_relationship", { patientId: "p1" }), "/paciente/p1");
  assert.equal(reviewRoute("inventory_item", { itemId: "item-1" }), "/inventario/articulo/item-1");
  assert.equal(reviewRoute("appointment", { appointmentId: "appt-1" }), "/cita/appt-1");

  // Plain record UUIDs without patientId return null so SyncReviewPage shows honest "Ir a pacientes"
  assert.equal(reviewRoute("clinical_encounter", "enc-uuid"), null);
  assert.equal(reviewRoute("declared_medication", "med-uuid"), null);
  assert.equal(reviewRoute("clinical_document", "doc-uuid"), null);
});

test("Sin ruta específica no se inventa enlace y SyncReviewPage no duplica hora", () => {
  assert.equal(reviewRoute("unknown_entity", "x1"), null);
  assert.equal(reviewRoute("appointment", ""), null);
  assert.equal(reviewRoute("appointment", null), null);
  assert.equal(reviewRoute("patient_identifier", "id-uuid"), null);
  assert.equal(reviewRoute("patient_identifier", { identifierId: "x" }), null);

  const syncPage = readFileSync("src/features/sync/SyncReviewPage.tsx", "utf8");
  assert.match(syncPage, /formatDateShort\(zone, accepted\.startsAt\)/);
  assert.match(syncPage, /formatDateShort\(zone, proposed!\.startsAt\)/);
  assert.doesNotMatch(syncPage, /formatDateTime\(zone, accepted\.startsAt\)\s*·\s*\{formatTime/);
  assert.match(syncPage, /Ir a pacientes/);
});
