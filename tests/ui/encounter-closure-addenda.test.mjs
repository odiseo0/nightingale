import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  countConfidentialRecords,
  filterPrintableEncounterAddenda,
} from "../../src/features/clinical/history-print-helpers.ts";
import { resolveHistoryEntry } from "../../src/features/clinical/history-timeline-helpers.ts";

function makeView(state) {
  return {
    accepted: { state, version: state.version ?? 1 },
    provisional: null,
    operations: [],
  };
}

test("filterPrintableEncounterAddenda enforces LOPNNA and chronological order", () => {
  const rows = [
    makeView({
      addendumId: "019a1234-0000-7000-8000-000000000202",
      patientId: "pat-1",
      encounterId: "enc-1",
      body: "Segunda adenda",
      authorUserId: "u-1",
      isAdolescentConfidential: false,
      createdAt: "2026-12-20T15:00:00Z",
      version: 1,
    }),
    makeView({
      addendumId: "019a1234-0000-7000-8000-000000000201",
      patientId: "pat-1",
      encounterId: "enc-1",
      body: "Primera adenda confidencial",
      authorUserId: "u-1",
      isAdolescentConfidential: true,
      createdAt: "2026-12-20T14:00:00Z",
      version: 1,
    }),
  ];

  const hidden = filterPrintableEncounterAddenda(rows, { isOwner: true, includeConfidential: false });
  assert.deepEqual(hidden.map((r) => r.body), ["Segunda adenda"]);

  const assistant = filterPrintableEncounterAddenda(rows, { isOwner: false, includeConfidential: true });
  assert.deepEqual(assistant.map((r) => r.body), ["Segunda adenda"]);

  const ownerIncluded = filterPrintableEncounterAddenda(rows, { isOwner: true, includeConfidential: true });
  assert.deepEqual(
    ownerIncluded.map((r) => r.body),
    ["Primera adenda confidencial", "Segunda adenda"],
  );
});

test("countConfidentialRecords includes confidential addenda without double-counting closed encounters", () => {
  const encConf = makeView({
    encounterId: "enc-conf",
    patientId: "pat-1",
    isAdolescentConfidential: true,
    recordStatus: "valid",
    version: 1,
  });
  const addOnConf = makeView({
    addendumId: "add-1",
    patientId: "pat-1",
    encounterId: "enc-conf",
    body: "Dentro de encuentro confidencial",
    authorUserId: "u-1",
    isAdolescentConfidential: true,
    createdAt: "2026-12-20T14:00:00Z",
    version: 1,
  });
  const addOrphanConf = makeView({
    addendumId: "add-2",
    patientId: "pat-1",
    encounterId: "enc-other",
    body: "Adenda confidencial independiente",
    authorUserId: "u-1",
    isAdolescentConfidential: true,
    createdAt: "2026-12-20T15:00:00Z",
    version: 1,
  });

  const count = countConfidentialRecords({
    encounters: [encConf],
    notes: [],
    adolescentAssessments: [],
    encounterAddenda: [addOnConf, addOrphanConf],
  });
  assert.equal(count, 2);
});

test("resolveHistoryEntry maps clinical_encounter_addendum to its parent encounter", () => {
  const entry = resolveHistoryEntry(
    {
      entityType: "clinical_encounter_addendum",
      entityId: "add-1",
      patientId: "pat-1",
      sourceSection: "encounters",
      occurredAt: "2026-12-20T15:00:00Z",
      datePrecision: "minute",
      version: 1,
      recordStatus: "valid",
    },
    {
      encounterAddenda: [
        makeView({
          addendumId: "add-1",
          patientId: "pat-1",
          encounterId: "enc-42",
          body: "Evolución favorable a las 48 horas",
          authorUserId: "u-1",
          isAdolescentConfidential: false,
          createdAt: "2026-12-20T15:00:00Z",
          version: 1,
        }),
      ],
    },
  );
  assert.equal(entry.title, "Adenda clínica");
  assert.equal(entry.targetSection, "encounters");
  assert.equal(entry.targetEntityId, "enc-42");
  assert.equal(entry.canOpen, true);
});

test("T12 UX invariants: safe friction, no nested modals, editor lock, and print inclusion", () => {
  const closureModal = readFileSync("src/features/clinical/EncounterClosureModal.tsx", "utf8");
  const generalModal = readFileSync("src/features/clinical/ClinicalGeneralConsultationModal.tsx", "utf8");
  const workspace = readFileSync("src/features/clinical/ClinicalConsultationWorkspace.tsx", "utf8");
  const editor = readFileSync("src/features/clinical/ClinicalEditorPage.tsx", "utf8");
  const visits = readFileSync("src/features/clinical/ClinicalVisitsSection.tsx", "utf8");
  const invModal = readFileSync("src/features/clinical/EncounterInvalidateModal.tsx", "utf8");
  const printBlock = readFileSync("src/features/clinical/ClinicalHistoryEncounterBlock.tsx", "utf8");
  const addendaPanel = readFileSync("src/features/clinical/EncounterAddendaPanel.tsx", "utf8");

  assert.match(closureModal, /Entiendo que no podré modificar el texto original después de cerrar/);
  assert.match(closureModal, /EncounterClosureInlineConfirm/);
  assert.doesNotMatch(closureModal, /"Confirmar cierre"/);
  assert.doesNotMatch(closureModal, /preventScroll:\s*true/);
  assert.match(generalModal, /EncounterClosureInlineConfirm/);
  assert.doesNotMatch(generalModal, /<EncounterClosureModal\b/);
  assert.equal((generalModal.match(/^\s*<Modal\b/gm) ?? []).length, 1);
  assert.equal((generalModal.match(/<\/Modal>/g) ?? []).length, 1);
  assert.match(generalModal, /if \(c\.canWriteEncounters && stepIndex === 0/);
  assert.match(workspace, /EncounterClosureModal/);
  assert.match(workspace, /EncounterAddendaPanel/);
  assert.match(workspace, /sectionId="consulta-adendas"/);
  assert.match(workspace, /c\.canCloseEncounter\s*\?\s*"Guarda los cambios pendientes antes de cerrar la consulta\."\s*:\s*"Tienes cambios sin guardar en esta consulta\."/);
  assert.match(workspace, /setClosureOpen\(false\);\s*setClosureError\(null\);\s*\}, \[patientId, routeEncounterId\]\)/);
  assert.match(editor, /isClosedEncounter/);
  assert.match(editor, /fieldset disabled=\{isLockedReadOnly\}/);
  assert.match(editor, /Atención cerrada · Versión/);
  assert.match(editor, /<p className="notice" role="alert">\s*<span>Este registro fue anulado por error/);
  assert.match(visits, /EncounterClosureModal/);
  assert.match(visits, /EncounterInvalidateModal/);
  assert.match(visits, /ClinicalNotesSection/);
  assert.match(visits, /professional\?\.status === "active"/);
  assert.doesNotMatch(visits, /getRemoteNoteHistory/);
  assert.match(visits, /setClosureOpen\(false\);[\s\S]*?setInvalidateOpen\(false\);/);
  const notesSection = readFileSync("src/features/clinical/ClinicalNotesSection.tsx", "utf8");
  assert.match(notesSection, /prefers-reduced-motion: reduce/);
  assert.match(notesSection, /clinicalRecordVersionStatusLabel/);
  assert.match(notesSection, /className="small muted tabular">Editada/);
  assert.match(invModal, /missingRequiredReason/);
  assert.match(printBlock, /Adendas posteriores al cierre/);
  assert.match(printBlock, /resolveEncounterAuthorLabel/);
  assert.match(printBlock, /from "\.\/history-print-helpers"/);
  assert.match(addendaPanel, /maxLength=\{MAX_ADDENDUM_LENGTH\}/);
  assert.match(addendaPanel, /Adenda guardada en este equipo/);
  assert.match(addendaPanel, /Confidencial \(LOPNNA\)/);
  assert.doesNotMatch(addendaPanel, /id="consulta-adendas"/);
  assert.match(addendaPanel, /setBody\(""\);\s*setError\(null\);\s*\}, \[encounter\.encounterId\]\)/);

  const controlsCss = readFileSync("src/styles/controls.css", "utf8");
  assert.match(controlsCss, /\.sync-review-card > p\s*\{[^}]*max-inline-size:\s*65ch/);

  const syncPresentation = readFileSync("src/features/sync/presentation.ts", "utf8");
  assert.match(syncPresentation, /ClosePatientEncounter:/);
  assert.match(syncPresentation, /AddPatientEncounterAddendum:/);
  assert.match(syncPresentation, /clinical_encounter:/);
  assert.match(syncPresentation, /clinical_encounter_addendum:/);
  assert.match(syncPresentation, /case "ENCOUNTER_CLOSED":/);

  const useConsultation = readFileSync("src/features/clinical/useGeneralConsultation.ts", "utf8");
  assert.match(useConsultation, /professional\?\.status === "active"/);
  assert.match(useConsultation, /if \(isReadOnlyEncounter\) return null;/);
});
