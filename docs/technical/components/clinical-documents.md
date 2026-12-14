# Documentos clínicos imprimibles

Responsabilidad: gestión local-first de borradores de récipes médicos y órdenes de
diagnóstico, emisión/sustitución/anulación en línea con recuperación de
`operationId`, descarga e impresión efímera de PDF privados y emisión/revocación
de accesos temporales limitados para el paciente.

## Límites duros

- **Permisos independientes:** usa exclusivamente `clinicalDocumentsRead` y
  `clinicalDocumentsDraft` (`none` | `granted` en `identity_account_access`,
  migración `0016`). Nunca se infiere desde `notes` ni desde los 12 permisos
  clínicos base.
- **Autoridad del titular:** asistentes con `clinicalDocumentsDraft` solo pueden
  crear y editar borradores locales; emitir (`EmitClinicalDocument`), sustituir
  (`SupersedeClinicalDocument`), anular (`VoidClinicalDocument`), gestionar
  accesos del paciente (`POST .../grants`, `POST .../grants/{grant_id}/revoke`)
  y cambiar permisos (`SetMemberClinicalDocumentPermissions`) requieren rol
  `owner` verificado localmente antes de llamar a la API y confirmado por
  Nightingale API.
- **Sin persistencia de secretos ni PDF:** los bytes PDF descargados y los códigos
  secretos de un solo uso (`DocumentGrantIssued.secret`) permanecen solo en
  memoria y nunca se escriben en SQLite, `sync_outbox` ni registros locales. Para
  imprimir/abrir en visor del sistema se escribe un archivo temporal efímero en
  `std::env::temp_dir()` abierto con `tauri_plugin_opener::open_path`.
- **Sin prescripción electrónica ni redes externas:** no crea medicación declarada,
  dispensación, firmas digitales ni integraciones con farmacias o laboratorios.

## Persistencia SQLite y sincronización

- **Migración `0016_identity_clinical_document_access.sql`:** añade
  `clinical_document_permissions` en `identity_account_access` con respaldo
  seguro (`null` = `none` fail-closed).
- **Migración `0017_clinical_documents.sql`:** crea `clinical_document_accepted`
  (proyección de `RemoteState::ClinicalDocument`, `entityType = "clinical_document"`)
  y `clinical_document_local` (borradores locales vinculados al `sync_outbox`
  en transacciones `IMMEDIATE`), sin `ON DELETE CASCADE` para preservar borradores
  locales ante `reset` o `remove` del proyector.
- **Reconciliación Outbox:** solo las 4 acciones de borrador
  (`CreatePrescriptionDraft`, `UpdatePrescriptionDraft`,
  `CreateDiagnosticOrderDraft`, `UpdateDiagnosticOrderDraft`) entran al Outbox
  con encadenamiento `depends_on` cuando editan borradores aún no aceptados.
- **Historial clínico:** `ClinicalRecords::clinical_history` emite referencias
  `"clinical_document"` únicamente para documentos emitidos, sustituidos o
  anulados cuando `can_read_clinical_documents()` es verdadero.

## Ciclo de vida en línea y recuperación

- `EmitClinicalDocument`, `SupersedeClinicalDocument` y `VoidClinicalDocument`
  refrescan `GET A/access` antes de enviar `POST A/sync/operations` sin sostener
  el mutex de SQLite durante la llamada HTTP y sin escribir en `sync_outbox`.
- Ante fallo transitorio o resultado desconocido, el error preserva
  `operationId` para consultar `GET A/sync/operations/{operation_id}` mediante
  `clinical_documents_check_operation_result` (`"Comprobar resultado"`) y evitar
  duplicar números oficiales.
- Tras aceptación, `desktop.rs` dispara `sync_now` fuera de la puerta de sesión.

## Comandos IPC (`src/shared/api/clinical-documents.ts`)

19 comandos específicos registrados en `src-tauri/src/lib.rs`, `build.rs` y
`capabilities/default.json` (sin comandos genéricos HTTP/SQL, con
`deny_unknown_fields` y ámbito derivado de sesión):

- Lectura/borradores locales: `clinical_documents_list`, `clinical_documents_get`,
  `clinical_documents_create_prescription_draft`,
  `clinical_documents_update_prescription_draft`,
  `clinical_documents_create_diagnostic_order_draft`,
  `clinical_documents_update_diagnostic_order_draft`.
- Ciclo de vida e historial en línea: `clinical_documents_emit`,
  `clinical_documents_supersede`, `clinical_documents_void`,
  `clinical_documents_check_operation_result`, `clinical_documents_get_history`.
- Artefactos PDF y accesos: `clinical_documents_download_artifact`,
  `clinical_documents_open_artifact_pdf`, `clinical_documents_retry_artifact`,
  `clinical_documents_create_grant`, `clinical_documents_list_grants`,
  `clinical_documents_revoke_grant`.
- Permisos del equipo (`src/shared/api/account.ts`):
  `account_set_member_clinical_document_permissions`.

## Interfaz de escritorio (`src/features/clinical/`)

- `ClinicalRecordPage.tsx` y `record-helpers.ts`: sección `"Documentos clínicos"`
  bajo `"Atención y seguimiento"` y enlaces profundos desde `ClinicalHistoryPanel.tsx`.
- `ClinicalDocumentsSection.tsx` y `document-helpers.ts`: maestro–detalle, barra
  `<search>` con filtros, insignias con icono+texto y banners de sustitución/anulación.
- `ClinicalDocumentPreview.tsx`: hoja imprimible `#FCFDFE`, pestañas accesibles
  `Copia farmacia` / `Copia paciente`, tabla de exámenes, pie de firma manuscrita
  y franja independiente de PDF (`ready`/`pending`/`failed`).
- `ClinicalPrescriptionEditorModal.tsx` y `ClinicalDiagnosticOrderEditorModal.tsx`:
  validación post-interacción (`blur`/`submit`), limpieza en `input`, Enter seguro
  para IME y guardia `closedBy="none"` con espacio reservado sin desplazamiento.
- `ClinicalDocumentLifecycleModals.tsx` y `ClinicalDocumentGrantsModal.tsx`:
  emisión con selector de identificador y recuperación de `operationId`,
  sustitución con creación de borrador prellenado, anulación en `alertdialog` con
  foco inicial en `Cancelar`, historial cronológico y enlaces temporales con
  código de un solo uso.
- `AppointmentDetail.tsx` (`Documentos de esta cita` con `cita=` pre-vinculado)
  y `TeamClinicalSettingsPage.tsx` (permisos de documentos del equipo).

## Pruebas

```powershell
cargo test --workspace --locked tests::components::clinical_documents
pnpm quality
pnpm build:desktop
```

## Extensiones pediátricas (`2D`, `P-20261213-01-pediatrics-module-desktop`)

- **Migración `0022_clinical_documents_parent_guidance.sql`:** amplía el `CHECK` de `document_type` en `clinical_document_accepted` y `clinical_document_local` para aceptar `"parent_guidance"` conservando los borradores y vistas previas existentes.
- **Metadatos ponderales editables (`PrescriptionItemInput` / `PrescriptionItemResponse`):** añade `weightKgBasis`, `mgPerKgBasis`, `scheduleKind` (`fixed` | `conditional`), `conditionText` (obligatorio cuando es `conditional`) y `bottlesCount` (`1..=99`). La calculadora aritmética de 4 pasos (`src/features/clinical/pediatric-dosing-helpers.ts`) en `ClinicalPrescriptionEditorModal.tsx` permanece **100% aislada de `vademecum`** (`SC-O02`): no importa ni consulta monografías y todo campo queda editable por el médico.
- **Entregables para padres y separación fijo/condicional (`ClinicalDocumentPreview.tsx`):** la pestaña `Copia paciente` separa medicamentos de horario fijo vs. condicionales y presenta `safetyNettingNotes` (*signos de alarma*) y `anticipatoryGuidanceNotes` (*guías anticipatorias*), además de soportar la proyección de documentos `parent_guidance` (`copyKind = "parent_guidance"`).

## Consentimientos informados odontológicos privados (`3D`, `P-20261213-02-dentistry-module-desktop`)

- **Migración `0025_clinical_documents_informed_consent.sql`:** amplía el `CHECK` de `document_type` y `action` en `clinical_document_accepted` y `clinical_document_local` para aceptar `"informed_consent"` junto con `CreateInformedConsentDraft` y `UpdateInformedConsentDraft`.
- **Borradores y vista previa (`domain.rs`, `drafts.rs`, `ClinicalInformedConsentEditorModal.tsx`, `ClinicalDocumentPreview.tsx`):** soporta `procedureName`, `teethFdi`, `specificRisks`, `alternativesDiscussed` y `generalInstructions` mediante `clinical_documents_create_informed_consent_draft` y `clinical_documents_update_informed_consent_draft`.
- **Aislamiento estricto del Portal del Paciente (`artifacts_grants.rs`, `desktop.rs`, `ClinicalDocumentsSection.tsx`):** `ensure_grantable_document` rechaza cualquier solicitud de enlace del Portal (`create_grant`) para documentos `informed_consent`, y la interfaz oculta los controles de *Accesos del paciente* mostrando la insignia `Privado (sin Portal)`.
