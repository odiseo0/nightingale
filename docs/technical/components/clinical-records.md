# Registro clínico

## Propiedad y alcance actual

`clinical_records` posee el dominio, las vistas aceptadas, las intenciones locales, los proyectores, las consultas y los comandos de las ocho secciones clínicas implementadas para Etapas 1–2. Pacientes conserva la ficha administrativa y Citas no crea ni invalida atenciones.

La implementación actual incluye perfil, condiciones, alergias/intolerancias, atenciones, notas, antecedentes, mediciones y vacunas. Ningún contenido clínico se publica en Hub, mensajes, búsqueda pública, diagnóstico técnico o analítica general.

El bundle del 2026-11-18 publica Etapas 1–3 y el usuario las adoptó como objetivo del escritorio. Etapa 3 añade al objetivo:

- Medicación declarada, diferenciada de prescripción, consumo y adherencia.
- Planes de cuidados con objetivos, acciones y revisiones.
- Informes, resultados y adjuntos privados.
- Plantillas y registros de especialidad, con odontología.
- Series y crecimiento individuales como consultas online.

Esas funciones no están implementadas en este componente. Prescripción, récipes, diagnóstico o decisiones automatizadas, extracción automática e integración con laboratorios siguen fuera. La referencia objetivo es la [especificación de escritorio para API v1.3](../../specifications/desktop-api-v1.3.md).

## Datos y trabajo local actuales

La migración `0012_clinical_records` crea nueve vistas aceptadas y `clinical_local`. Todas las filas tienen ámbito cuenta/usuario/dispositivo. Las vistas no tienen cascadas hacia intenciones; `remove` y `reset` solo retiran vistas. No se añadió ninguna migración para Etapa 3.

Cada mutación autorizada escribe el provisional y `sync_outbox` en una transacción `IMMEDIATE`. La base es una versión aceptada positiva o la última operación local. Hay `NO_CHANGES`, conflicto de versión, hasta ocho dependencias y conservación tras reinicio. Un provisional se retira de la lectura solo con recibo aceptado y vista aceptada en la versión confirmada.

Las fechas históricas conservan `YYYY`, `YYYY-MM` o `YYYY-MM-DD`. `refuted` no equivale a `entered-in-error`; la anulación es terminal. Lista vacía, revisión `none_known` y sección sin descargar no son lo mismo.

El objetivo de Etapa 3 requerirá nuevas vistas para medicación, planes y sus subrecursos, informes/resultados, metadatos de adjuntos, plantillas/registros y odontología. Sus nombres físicos, migración, intenciones y recuperación se fijarán en un plan aprobado; no se deducen del esquema PostgreSQL.

## Permisos actuales y nuevo contrato

`identity` conserva actualmente ocho niveles `none/read/read_write` recibidos en `AccessResponse`. Las instalaciones anteriores tienen alcance `NULL` hasta una respuesta válida; Rust no infiere permisos desde rol o `allowedActions`.

- `none`: sin lectura, escritura, captura, delta, historias ni resultados de esa sección.
- `read`: lectura local y remota; escritura denegada.
- `read_write`: ciclo local y remoto autorizado; API vuelve a validar al aceptar.

El nuevo contrato tiene doce campos: añade `declaredMedications`, `carePlans`, `diagnosticReports` y `specialtyTemplates`. Todos tienen default remoto `read_write` cuando se omiten en un payload compatible, pero el escritorio consumirá el acceso efectivo resuelto y no aplicará defaults por su cuenta. `clinicalAnalytics` no existe; series y crecimiento usan `measurements`.

`account` posee `SetMemberClinicalPermissions`, online-only, con UUID del miembro y versión de membresía. No pasa por Outbox. React no concede permisos. La recuperación de un recibo clínico histórico sin sección se deniega antes de leer su resultado.

## Captura, delta y consultas

Desde T29 la composición actual solicita `includeClinical=true` para el alcance de Etapas 1–2. Un cursor anterior sin ese alcance exige captura nueva. La vista y `baseCursor` se instalan juntas y conservan Outbox, recibos, conflictos e intenciones. Los nueve `entityType` clínicos actuales seleccionan modelos exactos y `ClinicalProjector` escribe solo sus vistas.

El nuevo bundle contiene 37 proyecciones totales: 21 clínicas, de las cuales doce son nuevas. Antes de consumir el nuevo alcance, el plan de consumo deberá actualizar modelos, permisos, proyectores y pruebas y revisar la activación actual. No se afirma compatibilidad completa por mantenerse `modelRevision=api-v1.3`; mientras falte cobertura, la regla objetivo es `includeClinical=false`.

Las capturas no contienen historias por versión, timeline, bytes de adjuntos ni analítica derivada. Etapa 3 solo añade estados vigentes y metadatos permitidos. Las historias, cambios de nacimiento, última visita compartida, resumen remoto, detalles no descargados, series y crecimiento usan GET específicos. Los bytes se descargan por `/report-attachments/{attachment_id}/content` con `diagnosticReports` legible y reautorización; no hay URL pública ni `storageKey`.

HTTP no mantiene el mutex SQLite. El historial local devuelve referencias y cobertura `current_local`; no afirma ser una historia completa ni una curva actualizada sin conexión.

## IPC e interfaz actuales

Los comandos `clinical_*` son específicos, con DTO camelCase, campos desconocidos rechazados y ámbito derivado de la sesión Rust. `src/shared/api/clinical.ts` es el cliente tipado. No existe un comando clínico genérico, SQL ni envoltorio remoto arbitrario.

La ficha está en `src/features/clinical/ClinicalRecordPage.tsx` y los editores en `ClinicalEditorPage.tsx`. La configuración de permisos está en `TeamClinicalSettingsPage.tsx`. Guardar significa persistencia local, no aceptación remota. Los errores conservan el formulario y las secciones revocadas no muestran contenido.

Estas rutas cubren Etapas 1–2. No se crearon comandos o pantallas de Etapa 3 durante la actualización documental.

## Verificación y límites

Los comandos siguientes pertenecen a la evidencia de Etapas 1–2 y del corte anterior:

```sh
cargo test --workspace --locked components::clinical_records
cargo test --workspace --locked clinical_records_integration_tests
node --test tests/ui/*.test.mjs
pnpm quality
pnpm build:desktop
```

No se ejecutaron para acreditar este nuevo bundle durante la actualización exclusivamente documental. Las pruebas y referencias contractuales deberán actualizarse en el plan de consumo; no se modificó código ni fixtures.

Las pruebas actuales usan datos ficticios, SQLite temporal y servidores loopback. Loopback no acredita API/OIDC real. La matriz real clínica pertenece a T31 y sigue pendiente hasta disponer del entorno. C12 de Etapa 3 está pendiente de aceptación en API. Cifrado, claves, bloqueo, copias seguras y datos reales requieren una aprobación independiente.
