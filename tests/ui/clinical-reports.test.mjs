import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAtomicCorrectionPayload,
  bytesToBase64,
  DENTAL_IMAGING_MODALITY_LABELS,
  formatByteSize,
  formatDiagnosticReference,
  formatDiagnosticResultValue,
  generateUuidV7,
  isCanonicalUuidV7,
  isValidDecimalString,
  parseTeethFdiInput,
  partitionDiagnosticReports,
  partitionDiagnosticResults,
  partitionReportAttachments,
  sha256Hex,
  validateAttachmentFile,
  validateDiagnosticResultDraft,
} from "../../src/features/clinical/report-helpers.ts";

test("preserves exact zero decimal strings and formats without normality interpretation", () => {
  assert.equal(isValidDecimalString("0"), true);
  assert.equal(isValidDecimalString("0.0"), true);
  assert.equal(isValidDecimalString("-1.25"), true);
  assert.equal(isValidDecimalString("abc"), false);

  assert.equal(
    formatDiagnosticResultValue({
      resultKind: "numeric",
      value: "0",
      unit: "UI/L",
      textValue: null,
    }),
    "0 UI/L",
  );
  assert.equal(
    formatDiagnosticResultValue({
      resultKind: "text",
      value: null,
      unit: null,
      textValue: "Negativo",
    }),
    "Negativo",
  );
  assert.equal(
    formatDiagnosticReference({
      referenceLow: "0",
      referenceHigh: "5",
      referenceText: "Ayunas",
      unit: "UI/L",
    }),
    "0 – 5 UI/L · Ayunas",
  );
});

test("validates typed numeric and text result drafts", () => {
  const badNumeric = validateDiagnosticResultDraft({
    resultId: "",
    analyteName: "Glucosa",
    resultKind: "numeric",
    value: "0",
    unit: "",
    referenceLow: "",
    referenceHigh: "",
    referenceText: "",
    textValue: "",
  });
  assert.equal(badNumeric.ok, false);
  if (!badNumeric.ok) assert.equal(badNumeric.field, "unit");

  const okZero = validateDiagnosticResultDraft({
    resultId: "019a1234-0000-7000-8000-000000000001",
    analyteName: "Bilirrubina",
    resultKind: "numeric",
    value: "0",
    unit: "mg/dL",
    referenceLow: "0",
    referenceHigh: "1.2",
    referenceText: "",
    textValue: "",
  });
  assert.equal(okZero.ok, true);
  if (okZero.ok) {
    assert.equal(okZero.value.value, "0");
    assert.equal(okZero.value.textValue, null);
  }
});

test("generates canonical UUIDv7 and builds atomic correction payload with diff", () => {
  const id1 = generateUuidV7(1700000000000);
  const id2 = generateUuidV7(1700000000001);
  assert.equal(isCanonicalUuidV7(id1), true);
  assert.equal(isCanonicalUuidV7(id2), true);
  assert.notEqual(id1, id2);
  assert.equal(isCanonicalUuidV7("not-a-uuid"), false);

  const existing = [
    {
      resultId: id1,
      reportId: "rep-1",
      patientId: "pat-1",
      analyteName: "Hemoglobina",
      resultKind: "numeric",
      value: "13.0",
      unit: "g/dL",
      referenceLow: "12.0",
      referenceHigh: "16.0",
      referenceText: null,
      textValue: null,
      recordStatus: "valid",
      correctionReason: null,
      version: 1,
    },
    {
      resultId: "019a1234-0000-7000-8000-000000000099",
      reportId: "rep-1",
      patientId: "pat-1",
      analyteName: "Obsoleto",
      resultKind: "text",
      value: null,
      unit: null,
      referenceLow: null,
      referenceHigh: null,
      referenceText: null,
      textValue: "N/A",
      recordStatus: "valid",
      correctionReason: null,
      version: 1,
    },
  ];

  const built = buildAtomicCorrectionPayload(
    "Corrección de transcripción",
    [
      {
        resultId: id1,
        analyteName: "Hemoglobina",
        resultKind: "numeric",
        value: "13.5",
        unit: "g/dL",
        referenceLow: "12.0",
        referenceHigh: "16.0",
        referenceText: "",
        textValue: "",
      },
      {
        resultId: id2,
        analyteName: "Hematocrito",
        resultKind: "numeric",
        value: "41",
        unit: "%",
        referenceLow: "",
        referenceHigh: "",
        referenceText: "",
        textValue: "",
      },
    ],
    existing,
  );
  assert.equal(built.ok, true);
  if (built.ok) {
    assert.deepEqual(built.diff, {
      added: 1,
      modified: 1,
      removed: 1,
      unchanged: 0,
    });
    assert.equal(built.payload.results.length, 2);
  }
});

test("partitions reports, results, and attachments by status and deduplicates", () => {
  const repParts = partitionDiagnosticReports([
    {
      accepted: {
        version: 1,
        state: {
          reportId: "r1",
          patientId: "p",
          sourceName: "Lab Viejo",
          sourceType: null,
          attachmentId: null,
          reportKind: "laboratory",
          reportStatus: "final",
          encounterId: null,
          sampleDate: null,
          issuedDate: "2026-01-01",
          clinicalSummary: null,
          capturedAtLocal: null,
          recordStatus: "valid",
          correctionReason: null,
          version: 1,
        },
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        version: 1,
        state: {
          reportId: "r2",
          patientId: "p",
          sourceName: "Lab Reciente",
          sourceType: null,
          attachmentId: null,
          reportKind: "imaging",
          reportStatus: "preliminary",
          encounterId: null,
          sampleDate: null,
          issuedDate: "2026-06-01",
          clinicalSummary: null,
          capturedAtLocal: null,
          recordStatus: "valid",
          correctionReason: null,
          version: 1,
        },
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        version: 2,
        state: {
          reportId: "r3",
          patientId: "p",
          sourceName: "Anulado",
          sourceType: null,
          attachmentId: null,
          reportKind: "other",
          reportStatus: "final",
          encounterId: null,
          sampleDate: null,
          issuedDate: "2026-07-01",
          clinicalSummary: null,
          capturedAtLocal: null,
          recordStatus: "entered-in-error",
          correctionReason: "Error",
          version: 2,
        },
      },
      provisional: null,
      operations: [],
    },
  ]);
  assert.equal(repParts.valid.length, 2);
  assert.equal(repParts.valid[0].accepted.state.reportId, "r2");
  assert.equal(repParts.invalidated.length, 1);

  const resParts = partitionDiagnosticResults([
    {
      accepted: {
        version: 1,
        state: {
          resultId: "1",
          reportId: "r1",
          patientId: "p",
          analyteName: "Zinc",
          resultKind: "numeric",
          value: "80",
          unit: "ug/dL",
          referenceLow: null,
          referenceHigh: null,
          referenceText: null,
          textValue: null,
          recordStatus: "valid",
          correctionReason: null,
          version: 1,
        },
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        version: 1,
        state: {
          resultId: "2",
          reportId: "r1",
          patientId: "p",
          analyteName: "Albúmina",
          resultKind: "numeric",
          value: "4.2",
          unit: "g/dL",
          referenceLow: null,
          referenceHigh: null,
          referenceText: null,
          textValue: null,
          recordStatus: "valid",
          correctionReason: null,
          version: 1,
        },
      },
      provisional: null,
      operations: [],
    },
  ]);
  assert.equal(resParts.valid[0].accepted.state.analyteName, "Albúmina");

  const attRow = {
    accepted: {
      version: 1,
      state: {
        attachmentId: "att-1",
        patientId: "p",
        reportId: "r1",
        fileName: "informe.pdf",
        contentType: "application/pdf",
        byteSize: 120,
        sha256: "a".repeat(64),
        recordStatus: "valid",
        version: 1,
      },
    },
    provisional: null,
    operations: [],
  };
  const attParts = partitionReportAttachments([attRow], attRow);
  assert.equal(attParts.valid.length, 1);
});

test("validates attachment types, size ceiling, RFC 4648 base64, and SHA-256", async () => {
  assert.equal(
    validateAttachmentFile({
      fileName: "malware.html",
      contentType: "text/html",
      byteSize: 100,
    }).ok,
    false,
  );
  assert.equal(
    validateAttachmentFile({
      fileName: "large-ok.pdf",
      contentType: "application/pdf",
      byteSize: 2 * 1024 * 1024,
    }).ok,
    true,
  );
  assert.equal(
    validateAttachmentFile({
      fileName: "too-huge.pdf",
      contentType: "application/pdf",
      byteSize: 16 * 1024 * 1024,
    }).ok,
    false,
  );
  assert.equal(
    validateAttachmentFile({
      fileName: "ok.txt",
      contentType: "text/plain",
      byteSize: 12,
    }).ok,
    true,
  );

  const payloadBytes = new TextEncoder().encode("hola mundo");
  const b64 = bytesToBase64(payloadBytes);
  assert.equal(b64, "aG9sYSBtdW5kbw==");
  // Multi-chunk (> 24,576 bytes) RFC 4648 base64 matches Node Buffer encoding bit-for-bit.
  const large = new Uint8Array(70_001);
  for (let i = 0; i < large.length; i += 1) large[i] = i & 255;
  assert.equal(bytesToBase64(large), Buffer.from(large).toString("base64"));

  const sha = await sha256Hex(payloadBytes);
  assert.equal(sha.length, 64);
  assert.equal(/^[0-9a-f]{64}$/.test(sha), true);

  assert.equal(formatByteSize(512), "512 B");
  assert.equal(formatByteSize(2048), "2.0 KB");
});

test("typed dental imaging modalities and FDI teeth list validation", () => {
  assert.equal(Object.keys(DENTAL_IMAGING_MODALITY_LABELS).length, 6);
  assert.equal(DENTAL_IMAGING_MODALITY_LABELS.cbct.includes("CBCT"), true);
  assert.deepEqual(parseTeethFdiInput("16, 46"), { ok: true, teeth: [16, 46] });
  assert.deepEqual(parseTeethFdiInput("  "), { ok: true, teeth: null });
  assert.equal(parseTeethFdiInput("16, 16").ok, false);
  assert.equal(parseTeethFdiInput("19").ok, false);
});
