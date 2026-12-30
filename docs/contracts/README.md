# Contratos de Nightingale API: copia fija y actualización

Nightingale API posee la fuente editable: `src.application:app`, los esquemas Pydantic de `src/api/*/domain` y `scripts/export_contracts.py`. El escritorio conserva una copia de consumo; no mantiene una segunda definición del contrato remoto.

## Paquete fijado

| Campo | Valor |
|---|---|
| Corte | 2026-12-30 |
| Contrato / revisión | `1` / `api-v1.3` |
| API HEAD / árbol | `bf668fe8e9c855f1123b000a6be5ede24dd0a027` (con cambios de `P-20261227-02-ux-automation-ai-api` Fases 1–3 sin commitear reflejados en `sourceSha256`, `alembic head: 20261230_02`) |
| `sourceHead` | `bf668fe8e9c855f1123b000a6be5ede24dd0a027` |
| `sourceSha256` | `64fdf6c6679d82dc03d642c41204fe81b4154a98ce5040c3979b037c2057872d` |
| Rutas / esquemas / acciones | 243 / 509 / 193 (23 online-only) |
| Permisos clínicos / documentos / inventario / proyecciones | 12 permisos clínicos + 2 permisos de documentos clínicos + 3 permisos de inventario + 3 permisos de facturación / 60 proyecciones (Desktop Ola 1 añade soporte de proyección para `encounter_diagnosis` y `general_physical_exam`) |

Este corte procede de la exportación oficial completa publicada en `nightingale-api/contracts/api-v1/` tras completar las Fases 1–3 (`C01`–`C03`, `alembic head: 20261230_02`) de `P-20261227-02-ux-automation-ai-api` (`sourceHead = bf668fe8e9c855f1123b000a6be5ede24dd0a027`, cambios sin commitear reflejados en `sourceSha256 = 64fdf6c6679d82dc03d642c41204fe81b4154a98ce5040c3979b037c2057872d`; los 6 JSON de `api-v1/` coinciden byte a byte con `nightingale-api`). Incorpora **Fase 1 (`C01`)**: `GET .../members/{user_id}/permissions`, acción online `SetMemberPermissions`, invitaciones por código/token (`POST .../invitations/code`, `POST /v1/me/invitations/redeem`) y frescura de tasa BCV (`fetchedAt`/`source`); **Fase 2 (`C02`)**: acciones online atómicas `CreateAndIssuePatientCharge` y `CreateAndEmitClinicalDocument`, subida binaria multipart `POST /v1/accounts/{account_id}/patients/{patient_id}/report-attachments` (15 MiB archivo / 16 MiB cuerpo HTTP) y retiro de `UploadReportAttachment` de `sync/operations`; y **Fase 3 (`C03`, `D67`)**: 14 rutas / 16 operaciones HTTP online de `ai_credits` (proxy stateless OpenRouter ZDR, cotización/recargas USD y VES +20% BCV, evidencia multipart ≤5 MiB / 6 MiB, balance/ledger transparente para cuenta y resumen/ledger de conciliación financiera para operador, sin cambiar las `193` acciones batch). La disponibilidad de estas capacidades en el contrato API no acredita por sí sola su consumidor, UI o migración en Desktop. El corte anterior `2026-12-30` Fases 1–2 (`229 / 487 / 193`, `alembic head: 20261230_01`, `sourceHead = 082f24a92569e2fe303c2d7a238a645de9050b2f`, `sourceSha256 = a4cbbf1a494417d1ff05da0e740eb848864baae75932872e764045c404ca275d`), el corte `2026-12-28` (`P-20261227-01-general-medicine-core-api` `C01`–`C03`, `225 / 482 / 191`, `20 online-only`, `alembic head: 20261227_03`, `API HEAD = df39a8cce0b311fe81531528792371ec3d23afaa`, `sourceHead = 8914587f7bdb5dbf902d8c971c5d6b85f6b2a895`, `sourceSha256 = 2fc03186f3909452114e564272b9b21ab2a663ddcac1584b0652cfbf1c34b183`) y los cortes previos (`2026-12-21`, `211 / 452 / 174`, `d2f38ebfce2ea903d9537492d0ca7138b40d0428`, `464a43b1a8da8979483c86d9ed5e564d79dc418e6a08ef50c4540be352d7b653`; `2026-12-18`, `207 / 423 / 166`) quedan como referencia histórica.

## Propiedad de los archivos

Son importaciones fijas y no se editan a mano:

- `api-v1/openapi.json`: rutas y modelos HTTP.
- `api-v1/public-models.schema.json`: modelos públicos y referencias locales.
- `api-v1/accepted-operations.schema.json`: envoltorio y payloads por acción.
- `api-v1/sse.schema.json`: eventos SSE.
- `api-v1/capabilities.json`: acciones, acciones online y límites.
- `api-v1/manifest.json`: origen, revisión, conteos y huellas.
- `api-v1/nightingale-api.md`: guía portable importada; puede conservar narrativa histórica, subordinada a los JSON.
- `examples.json`: ejemplos ficticios importados desde la misma entrega.

Este `README.md` sí pertenece al escritorio: registra procedencia y el procedimiento de actualización. La [especificación de consumo](../specifications/desktop-api-v1.3.md) define el objetivo local sin crear otra fuente de rutas o modelos.

## Procedimiento para cada actualización

### 1. Fijar una fuente intencional y reproducible

Desde la raíz de `nightingale-api`:

```powershell
git status --short --branch
git log -1 --format="%H%n%cs%n%s"
.\.venv\Scripts\python.exe -m scripts.export_contracts --check
```

Confirmar que el árbol contiene únicamente el estado que se quiere consumir y registrar HEAD, cambios locales relevantes y plan/procedencia. Un commit por sí solo no basta: `sourceSha256` también cubre fuentes modificadas localmente.

Si `--check` falla, **no editar JSON ni copiar una mezcla de archivos**. Generar una revisión completa con un destino nuevo dentro de `.tmp`:

```powershell
.\.venv\Scripts\python.exe -m scripts.export_contracts --output .tmp/contracts-review-<id>
.\.venv\Scripts\python.exe -m scripts.export_contracts --check --output .tmp/contracts-review-<id>
```

Comparar esa salida con los artefactos publicados y con la copia anterior del escritorio. Usar solo una salida completa que supere su propio `--check`; documentar si difiere en contenido o únicamente en `x-generated`/procedencia. La actualización de los artefactos publicados en API pertenece a una tarea de ese repositorio. Eliminar el directorio temporal propio al terminar.

### 2. Importar el paquete completo

Copiar juntos los seis JSON generados, `manifest.json` ya incluido entre ellos, `nightingale-api.md` y `examples.json`. En una exportación normal todos proceden de `nightingale-api/contracts/`. Si fue necesario regenerar, los seis JSON proceden de la salida oficial comprobada y la guía/ejemplos del mismo árbol de API; registrar esta excepción.

No copiar `docs/database-schema.md`, credenciales, datos reales ni fuentes internas de API como si fueran contratos del escritorio. No adaptar el contenido de la guía o los ejemplos durante la copia.

### 3. Comprobar integridad y diff semántico

Verificar:

- Igualdad byte por byte origen/destino para los ocho archivos importados.
- SHA-256 de los cinco archivos listados en `manifest.json`.
- Referencias JSON locales resueltas.
- Conteos reales de rutas, esquemas, acciones, permisos clínicos y proyecciones.
- Altas, bajas y cambios de rutas, esquemas, acciones, acciones online, `payloadModels`, campos requeridos, nulabilidad, claves y enumerados.
- Cambios de `sourceHead` y `sourceSha256`, aunque `modelRevision` no cambie.

Una igualdad de recuentos no prueba compatibilidad. Registrar explícitamente los cambios de payload o respuesta y toda retirada. Los JSON generados prevalecen sobre narrativa histórica.

### 4. Actualizar la documentación afectada en la misma entrega

Como mínimo revisar:

1. Este índice y `docs/README.md` con corte, fuente, huellas, conteos y excepciones.
2. `AGENTS.md` y `docs/specifications/nightingale-api.md`.
3. `docs/specifications/desktop-api-v1.3.md` con delta histórico y reglas normativas actuales.
4. Master Plan, SRS, arquitectura y plan de diseño cuando cambie el alcance o una regla de producto.
5. Guías de `identity`, `account`, `sync`, `clinical_records` y cualquier otro componente afectado.
6. `docs/operations/development.md` y esta guía de mantenimiento si cambia el procedimiento.

Separar siempre lo publicado por API, lo implementado en el escritorio y el objetivo pendiente. Una nueva capacidad de API no acredita consumidor, pantalla, migración o aceptación de producto. Si amplía el alcance aprobado, presentar esa decisión al usuario en vez de adoptarla silenciosamente.

### 5. Actualizar la línea base contractual de pruebas

En `src-tauri/src/tests/components/sync/contract_tests.rs`, actualizar intencionalmente las expectativas de:

- `sourceHead`.
- `sourceSha256`.
- Número de acciones del catálogo.

No relajar hashes, referencias, fixtures o validaciones para ocultar una incompatibilidad. Los modelos y proyectores de producto se actualizan únicamente mediante sus planes aprobados.

### 6. Verificar y registrar evidencia

Desde la raíz del escritorio:

```powershell
cargo test --workspace --locked tests::components::sync::contract_tests
pnpm quality
git diff --check
git status --short
```

Añadir la comparación estructural/semántica, revisión de enlaces relativos y búsqueda de provenance/counts obsoletos en fuentes vigentes. Las ocurrencias históricas deben quedar etiquetadas; las copias importadas no se corrigen para eliminar narrativa antigua.

Conservar el trabajo ajeno, eliminar solo temporales propios y registrar cualquier fallo no relacionado sin atribuirlo al nuevo contrato. La importación documental no ejecuta ni acredita por sí sola API/OIDC real, S3, producción o datos reales.

## Alcance de este mecanismo

El procedimiento hace repetible una actualización explícita; no afirma por sí solo que la copia sea la más reciente ni ejecuta vigilancia entre repositorios. Cada mantenedor debe fijar y revisar una nueva fuente. No hay watchers, servicios, dependencias ni sincronización automática en segundo plano.
