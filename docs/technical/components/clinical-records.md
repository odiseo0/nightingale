# Registro clínico

## Propiedad y alcance

`clinical_records` posee el dominio, las vistas aceptadas, las intenciones locales, los proyectores, las consultas y los comandos de las ocho secciones clínicas de API v1.3. Pacientes conserva la ficha administrativa y Citas no crea ni invalida atenciones.

Se incluyen perfil, condiciones, alergias/intolerancias, atenciones, notas, antecedentes, mediciones y vacunas. Quedan fuera prescripción, laboratorio, adjuntos, IMC, percentiles, alertas, codificación y decisiones automatizadas. Ningún contenido clínico se publica en Hub, mensajes, búsqueda pública, diagnóstico o analítica.

## Datos y trabajo local

La migración `0012_clinical_records` crea nueve vistas aceptadas y `clinical_local`. Todas las filas tienen ámbito cuenta/usuario/dispositivo. Las vistas no tienen cascadas hacia intenciones; `remove` y `reset` solo retiran vistas.

Cada mutación autorizada escribe el provisional y `sync_outbox` en una transacción `IMMEDIATE`. La base es una versión aceptada positiva o la última operación local. Hay `NO_CHANGES`, conflicto de versión, hasta ocho dependencias y conservación tras reinicio. Un provisional se retira de la lectura solo con recibo aceptado y vista aceptada en la versión confirmada.

Las fechas históricas conservan `YYYY`, `YYYY-MM` o `YYYY-MM-DD`. `refuted` no equivale a `entered-in-error`; la anulación es terminal. Lista vacía, revisión `none_known` y sección sin descargar no son lo mismo.

## Permisos

`identity` conserva los ocho niveles `none/read/read_write` recibidos en `AccessResponse`. Las instalaciones anteriores tienen alcance `NULL` hasta una respuesta válida; Rust no infiere permisos desde rol o `allowedActions`.

- `none`: sin lectura, escritura, captura, delta, historias ni resultados de esa sección.
- `read`: lectura local y remota; escritura denegada.
- `read_write`: ciclo local y remoto autorizado; API vuelve a validar al aceptar.

`account` posee `SetMemberClinicalPermissions`, online-only, con UUID del miembro y versión de membresía. No pasa por Outbox. React no concede permisos.

## Captura, delta y consultas

Desde T29 la composición normal solicita `includeClinical=true`. Un cursor anterior sin alcance clínico exige captura nueva. La vista y `baseCursor` se instalan juntas y conservan Outbox, recibos, conflictos e intenciones. Los nueve `entityType` seleccionan modelos exactos y `ClinicalProjector` escribe solo sus vistas.

Las capturas no contienen historias por versión ni timeline. Las historias, cambios de nacimiento, última visita compartida, resumen remoto y detalles no descargados usan GET específicos. HTTP no mantiene el mutex SQLite. El historial local devuelve referencias y cobertura `current_local`; no afirma ser una historia completa.

## IPC e interfaz

Los comandos `clinical_*` son específicos, con DTO camelCase, campos desconocidos rechazados y ámbito derivado de la sesión Rust. `src/shared/api/clinical.ts` es el cliente tipado. No existe un comando clínico genérico, SQL ni envoltorio remoto arbitrario.

La ficha está en `src/features/clinical/ClinicalRecordPage.tsx` y los editores en `ClinicalEditorPage.tsx`. La configuración de permisos está en `TeamClinicalSettingsPage.tsx`. Guardar significa persistencia local, no aceptación remota. Los errores conservan el formulario y las secciones revocadas no muestran contenido.

## Verificación y límites

```sh
cargo test --workspace --locked components::clinical_records
cargo test --workspace --locked clinical_records_integration_tests
node --test tests/ui/*.test.mjs
pnpm quality
pnpm build:desktop
```

Las pruebas usan datos ficticios, SQLite temporal y servidores loopback. Loopback no acredita API/OIDC real. La matriz real clínica pertenece a T31 y sigue pendiente hasta disponer del entorno. Cifrado, claves, bloqueo, copias seguras y datos reales requieren una aprobación independiente.
