# P-20261116-01-api-v1-3: Consumo de API v1.3 y registro clínico

**Status:** Approved  
**Created:** 2026-11-16  
**Task list:** [todo.md](todo.md)  
**Especificación:** [Escritorio para Nightingale API v1.3](../../docs/specifications/desktop-api-v1.3.md)

El usuario aprobó este plan y pidió materializar únicamente `plan.md` y `todo.md`. Ninguna tarea de implementación ha comenzado. Cada checkpoint exigirá revisión del usuario antes de avanzar.

## Contexto

El escritorio ya implementa identidad, dispositivos, Outbox, capturas, delta, SSE, pacientes, servicios, agenda y citas. La copia contractual avanzó de `api-v1.1` a `api-v1.3`: mantiene `contractVersion=1`, conserva las 42 acciones administrativas y añade 24 acciones, permisos clínicos, nueve proyecciones clínicas y alcance clínico en capturas/cursores.

El working tree ya contiene el paquete `api-v1.3` y cambios parciales de revisión en sincronización. No contiene modelos, vistas, casos de uso ni proyecciones clínicas. Esos cambios existentes se conservarán; no se sustituirá trabajo del usuario ni se editarán los JSON generados.

El resultado debe ser una vertical completa y verificable: actualización administrativa compatible, ocho secciones clínicas con permisos `none/read/read_write`, trabajo offline, sincronización, consultas remotas, IPC, UI y pruebas reales de desarrollo. La activación de `includeClinical=true` será el último paso funcional, no el primero.

## Enfoque

Ejecutar un solo plan secuencial con nueve checkpoints. Mantener siempre una entrega administrativa funcional con `includeClinical=false`; construir la vertical clínica detrás de ese límite y activarla únicamente cuando dominio, persistencia, permisos, proyecciones, IPC, UI y pruebas estén completos.

No se crearán servidores, aplicaciones web, contratos HTTP ni migraciones PostgreSQL. Nightingale API conserva la autoridad remota. No se añadirán dependencias: se reutilizarán Serde, `serde_json`, Rusqlite, Reqwest, Chrono/Jiff, React Router, Phosphor y las primitivas existentes.

Un único integrador registrará migraciones, módulos, proyectores, comandos y permisos. No habrá tareas paralelas. Antes de cada cambio de código se trazará el flujo real y se aplicará `$minimal-code`; para APIs de bibliotecas o frameworks se utilizará `$docs-first-framework-code` y documentación oficial de la versión instalada.

## Decisiones de arquitectura

### Propietarios y casos de uso nativos

| Componente | Trabajo nuevo |
|---|---|
| `identity` | Modelar y persistir `ClinicalPermissions`; denegar secciones ausentes en instalaciones antiguas hasta refrescar `AccessResponse`. |
| `sync` | Añadir alcance clínico a captura/cursor, nueve `entityType`, modelos de estado y recuperación sin perder intenciones. |
| `clinical_records` | Dominio, 23 acciones de paciente, vistas aceptadas, intenciones, consultas, proyecciones, lecturas remotas y comandos de las ocho secciones. |
| `account` | Lectura de miembros/permisos y `SetMemberClinicalPermissions` online-only como propietario; no reutilizar sin cambios una función que fija la cuenta como `entityKey`. |
| React | Ficha clínica, editores específicos y configuración de permisos clínicos; sin reglas de negocio ni filtrado de seguridad en el navegador. |

`patients` seguirá siendo exclusivamente administrativo. `appointments` no creará ni invalidará atenciones. `clinical_records` tendrá un único propietario de tablas para evitar compartir almacenamiento entre atenciones, notas, mediciones, vacunas y antecedentes.

### Datos SQLite y migraciones reservadas

- `0011_identity_clinical_access`: añade permisos clínicos al acceso guardado. Las filas anteriores quedan sin alcance clínico efectivo; **no se les asigna `read_write` por defecto**. La primera respuesta `api-v1.3` válida completa ese alcance.
- `0012_clinical_records`: crea las nueve vistas aceptadas y `clinical_local`, con ámbito cuenta/usuario/dispositivo, índices y sin cascadas hacia intenciones.
- El alcance de captura se conservará en los metadatos JSON existentes de ventana/recovery/cursor cuando sea suficiente; no se añadirá una migración transversal duplicada si no hace falta.

Toda escritura local y su Outbox compartirán una transacción `IMMEDIATE`. `remove/reset` solo retirará vistas. La base de edición será versión aceptada positiva o última operación local encadenada; perfil inicial usa versión 0.

### Offline, contrato remoto y excepciones cloud

- Las 23 acciones clínicas de paciente funcionarán offline con la última autorización válida y se aceptarán después con los permisos vigentes de API.
- `SetMemberClinicalPermissions` será online-only y nunca pasará por Outbox.
- Las historias completas, cambios de nacimiento y detalles no descargados usarán GET remotos explícitos. Las capturas no contienen historias ni timeline.
- La lectura local no necesitará HTTP y sobrevivirá reinicios. Una sección sin datos descargados no se presentará como vacía.
- Hub, mensajería, lista de espera, analítica, medicación, prescripción, laboratorio, adjuntos, IMC/OMS y producción quedan fuera.
- Antes de datos reales seguirán siendo prerequisitos independientes cifrado, claves, bloqueo, copias y tratamiento de revocación.

### Activación y compatibilidad

- Hasta T28, producción seguirá creando capturas con `includeClinical=false`.
- T29 activará `includeClinical=true` solo después de C07.
- Cambiar de administrativo a clínico exigirá una captura nueva: no se reutilizará un cursor anterior sin `clinicalSections`, ni se mezclarán vistas de generaciones distintas.
- La captura nueva reinstalará vista aceptada y `baseCursor` atómicamente, conservando Outbox, recibos, conflictos e intenciones.

## Cambios clave por subsistema

### Documentación y contratos

Alinear `AGENTS.md`, `README.md`, SRS, Plan Maestro, arquitectura y Plan de Diseño con el alcance clínico aprobado. Mantener `docs/specifications/desktop-api-v1.3.md` como especificación derivada y los artefactos de `docs/contracts/api-v1/` como copia fija. Crear al final `docs/technical/components/clinical-records.md` y actualizar las guías transversales afectadas.

### Modelos y permisos

Actualizar `identity/api.rs`, `identity/domain.rs`, `identity/repository.rs` y los adaptadores que construyen `AccountAccess`. Añadir modelos exactos para ocho permisos, nueve proyecciones y `MemberClinicalPermissionsResponse`. Validar resultados clínicos sin convertir recibos en vistas aceptadas.

### Capturas y proyecciones

Actualizar `sync/adapters/api.rs`, `sync/snapshot.rs`, `sync/remote.rs`, `sync/adapters/remote_models.rs` y `components/projector.rs`. Añadir `SnapshotRequest`, `clinicalSections`, validación de claves compuestas y recuperación de alcance.

### Núcleo clínico

Crear `src-tauri/src/components/clinical_records/` con dominio, aplicación y adaptadores. Implementar reglas de fechas parciales, estados clínico/verificación, atenciones independientes, notas/antecedentes sin efectos derivados, mediciones con unidades fijas, vacunas e historial por referencias.

### IPC y UI

Registrar comandos específicos en `src-tauri/build.rs`, `src-tauri/src/lib.rs` y `src-tauri/capabilities/default.json`; crear `src/shared/api/clinical.ts`. Añadir `src/features/clinical/` y enlace desde `PatientRecordPage`. Añadir configuración de permisos en `src/features/settings/` y su ruta, sin implementar gestión general de equipo fuera de alcance.

## Orden de dependencias

```text
T01–T02 → C01
T03–T05 → C02
T06–T08 → C03
T09–T16 → C04
T17–T19 → C05
T20–T24 → C06
T25–T28 → C07
T29–T30 → C08
T31–T32 → C09
```

No se renumerarán tareas ni checkpoints tras la aprobación. Cualquier corrección adicional recibirá IDs nuevos.

## Resumen de tareas

### Fase 1 — Fuentes y compatibilidad administrativa

- T01: Alinear alcance y contratos internos.
- T02: Establecer la línea base administrativa `api-v1.3`.
- C01: Revisión de alcance y línea base.

### Fase 2 — Permisos y alcance de sincronización

- T03: Persistir permisos clínicos sin heredar acceso indebido.
- T04: Modelar el alcance clínico de capturas y cursores.
- T05: Añadir modelos remotos clínicos y estados de operación.
- C02: Contratos de acceso y sincronización.

### Fase 3 — Dominio y persistencia clínica

- T06: Crear dominio clínico y errores estables.
- T07: Implementar `0012_clinical_records` y repositorio base.
- T08: Implementar el motor de intenciones clínicas.
- C03: Base clínica local.

### Fase 4 — Casos de uso clínicos offline

- T09: Perfil clínico.
- T10: Condiciones y revisión.
- T11: Alergias y revisión.
- T12: Atenciones y última visita.
- T13: Notas.
- T14: Antecedentes.
- T15: Mediciones y resumen.
- T16: Vacunas.
- C04: Veintitrés acciones clínicas offline.

### Fase 5 — Proyección y recuperación

- T17: Implementar los nueve proyectores clínicos.
- T18: Conciliar provisionales y recibos.
- T19: Completar integración loopback y matriz de sincronización.
- C05: Sincronización clínica completa en entorno sintético.

### Fase 6 — Consultas remotas, IPC y administración online

- T20: Implementar consultas clínicas remotas.
- T21: IPC de perfil, condiciones y alergias.
- T22: IPC de atenciones, notas y antecedentes.
- T23: IPC de mediciones, vacunas e historial; registro completo.
- T24: Administrar permisos clínicos del equipo online.
- C06: Frontera IPC y online.

### Fase 7 — Experiencia de usuario

- T25: Ficha clínica de lectura.
- T26: Editores de perfil, condiciones, alergias, notas y antecedentes.
- T27: Editores de atenciones, mediciones y vacunas.
- T28: Configuración de permisos clínicos.
- C07: Vertical usable antes de activación.

### Fase 8 — Activación y documentación de entrega

- T29: Activar `includeClinical=true` y recuperar instalaciones existentes.
- T30: Documentar componentes, operación y evidencia.
- C08: Activación revisada.

### Fase 9 — Verificación real y cierre

- T31: Ejecutar API/OIDC real de desarrollo.
- T32: Ejecutar aceptación final y cerrar evidencia.
- C09: Aceptación de la especificación.

## Criterios de los checkpoints

### C01 — Alcance y línea base

- Fuentes alineadas, calidad correcta y administración sin regresión.
- `includeClinical=false` confirmado en solicitud y prueba.
- Revisión del usuario antes de modificar acceso y esquema.

### C02 — Contratos de acceso y sincronización

- Permisos, capturas y modelos cubiertos sin activar clínica en producción.
- `pnpm quality` y revisión del usuario.

### C03 — Base clínica local

- Dominio y persistencia aprobados; pruebas de `clinical_records` y calidad.
- Revisión del usuario antes de las reglas funcionales.

### C04 — Veintitrés acciones clínicas offline

- Todas las acciones de paciente con pruebas de dominio/aplicación, permisos, dependencias y reapertura.
- `pnpm quality` y revisión funcional del usuario.

### C05 — Sincronización clínica sintética

- Matrices S01–S09 y P01–P07 en loopback, calidad y revisión del usuario.

### C06 — Frontera IPC y online

- Comandos, permisos y consultas verificados; `pnpm quality`, `pnpm build:desktop` y revisión del usuario.

### C07 — Vertical usable antes de activación

- Recorridos completos con datos sintéticos, pruebas UI, calidad y build.
- Revisión manual Windows y del usuario; producción todavía con `includeClinical=false`.

### C08 — Activación revisada

- Captura clínica en composición y recuperación de instalación anterior verificadas en entorno sintético.
- Calidad, build y revisión del usuario antes de pruebas externas.

### C09 — Aceptación de la especificación

- T31 aprobada o plan abierto si falta entorno; ninguna prueba ignorada cuenta como éxito.
- Usuario revisa resultados y decide el cierre. Sin esa aceptación no se marca especificación ni plan como completados.

## Verificación y trazabilidad

| Especificación | Tareas que la cubren |
|---|---|
| C01–C05: contrato y regresión | T02, T05, T19, T32 |
| P01–P07: permisos y privacidad | T03–T05, T18–T25, T28–T29, T31 |
| F01–F09: reglas clínicas | T09–T17, T20–T27, T31 |
| S01–S09: offline y sincronización | T02, T04, T08, T17–T19, T29, T31 |
| R01–R04: integración real | T31–T32 |

Comandos transversales obligatorios en los checkpoints indicados:

```sh
cargo test --workspace --locked
pnpm quality
pnpm build:desktop
node --test tests/ui/*.test.mjs
git diff --check
```

Las pruebas reales son opt-in y no se ejecutarán sin entorno y login disponibles. Las pruebas de API no acreditan al consumidor; loopback no acredita API real; la evidencia previa de Citas no se hereda.

## Riesgos y mitigaciones

- **Conceder clínica por defaults locales:** migración sin alcance efectivo y denegación hasta respuesta válida.
- **Mezclar cursores administrativos y clínicos:** alcance persistido y captura obligatoria al cambiarlo.
- **Filtrar datos sensibles:** autorización en Rust antes de totales/detalles, DTO específicos y diagnóstico sin payloads.
- **Activar una vertical parcial:** `includeClinical=false` hasta T29 y checkpoints que impiden avanzar sin evidencia.
- **Perder intenciones al recuperar:** vistas separadas, grupos/transacciones atómicas y pruebas de Outbox conservado.
- **Inventar historia offline:** GET `/history` online y estado actual local claramente diferenciado.
- **Confundir prueba sintética con real:** T31/C09 permanecen abiertos si falta entorno.
- **Sobrescribir trabajo previo:** conservar el working tree y los planes históricos; un solo integrador y revisión por checkpoint.

## Supuestos y límites

- La selección de «API v1.3 completa» autoriza planificar la vertical clínica; T01 alineará las fuentes generales antes del código.
- `account` poseerá la administración online de permisos; `identity` solo conservará la autorización efectiva.
- Se usará un único componente `clinical_records`, con módulos internos por sección si hacen falta.
- Las migraciones `0011` y `0012` quedan reservadas al aprobar este plan.
- No se modificará `design-prototype/`; la UI se implementará en el producto React/Tauri con el sistema visual existente.
- No se implementará gestión general de equipo, invitaciones o dispositivos fuera de los permisos clínicos necesarios.
- Solo datos ficticios. Producción, datos reales, cifrado, instaladores y despliegue requieren otro plan.
