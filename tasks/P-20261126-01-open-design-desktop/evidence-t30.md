# Evidence T30 · Adjuntos privados de informes diagnósticos

## Cambios realizados

- `src-tauri/src/components/clinical_records/reports.rs`, `adapters/inbound_reports.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json` y `src-tauri/src/tests/components/clinical_records/ipc_tests.rs`: comando de solo lectura `clinical_list_report_attachments` (metadatos por estudio, nunca bytes), inclusión de `attachmentId` en el borrador provisional de `upload_report_attachment` y prueba unitaria `report_attachments_list_filters_by_report_and_enforces_access`.
- `src/shared/api/clinical.ts`: cliente `listReportAttachments`.
- `src/features/clinical/report-helpers.ts`: lista blanca de formatos (`application/pdf`, `image/png`, `image/jpeg`, `text/plain`), validación de límite por operación (`MAX_OPERATION_BYTES = 64 KB`), codificación RFC 4648 `bytesToBase64`, cálculo de huella `sha256Hex` y partición deduplicada.
- `src/features/clinical/ClinicalReportAttachmentsPanel.tsx`: subida verificada, listado de metadatos sin persistir ni registrar bytes, descarga y vista previa efímera bajo demanda (`Blob`/`URL.createObjectURL` revocado al cerrar, cambiar de estudio o desmontar), bloqueo claro para adjuntos pendientes de sincronización e invalidación con motivo obligatorio.

## Verificación

- `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked tests::components::clinical_records`: 68/68 pasaron (incluyendo `report_attachments_list_filters_by_report_and_enforces_access`).
- `node --test tests/ui/*.test.mjs`: 142/142 pasaron.
- `pnpm build`: compilación exitosa (0 errores).
- `git diff --check`: código de salida 0.
