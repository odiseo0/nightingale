# Evidence T28 · Estudios e informes diagnósticos y resultados tipados

## Cambios realizados

- `src/shared/api/clinical.ts`: tipos completos de Stage 3 (`DiagnosticReportKind`, `DiagnosticReportStatus`, `DiagnosticResultKind`, `DiagnosticReportState`, `DiagnosticResultState`, `ReportAttachmentState`, `CorrectionResultInput`, `CorrectionInput`).
- `src/features/clinical/report-helpers.ts`: partición y orden de informes/resultados, validación tipada de resultados numéricos y de texto, preservación exacta de `"0"` y referencias descriptivas sin inferencia de normalidad.
- `src/features/clinical/ClinicalDiagnosticReportModals.tsx`: modales accesibles para crear/editar metadatos del estudio, añadir/editar resultados tipados e invalidar registros con motivo obligatorio.
- `src/features/clinical/ClinicalDiagnosticReportsSection.tsx` y `src/features/clinical/ClinicalRecordPage.tsx`: vista maestro-detalle de estudios e informes conectada a `diagnosticReports`, salto a consulta vinculada y divulgación colapsable de anulados.
- `src/App.css`: estilos `.diagnostic-report-detail`, `.diagnostic-results`, `.diagnostic-result-list`, `.diagnostic-result-fields` y controles radio accesibles alineados con `prototype-v2/clinical.css` y `DESIGN-RULES.md`.

## Verificación

- `node --test tests/ui/*.test.mjs`: 142/142 pruebas pasaron (incluyendo `tests/ui/clinical-reports.test.mjs` y `tests/ui/clinical-product.test.mjs`).
- `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked tests::components::clinical_records`: 68/68 pasaron, 0 fallidas.
- `pnpm build`: compilación TypeScript y Vite exitosa (0 errores).
- `git diff --check`: código de salida 0.
