# Prompt de ejecución: Etapa clínica 1

Ejecuta el plan aprobado `tasks/P-20261116-01-api-v1-3/plan.md` desde T01 hasta T11 y detente antes de T12. Este hito completa el núcleo local de la Etapa clínica 1; no cierra C04 ni la integración completa de la vertical.

## Lectura obligatoria

- `AGENTS.md` y `tasks/README.md`.
- `docs/specifications/desktop-api-v1.3.md`.
- `docs/contracts/api-v1/nightingale-api.md` y sus artefactos.
- `tasks/P-20261116-01-api-v1-3/{plan,todo}.md`.
- `docs/decisions/desktop-core-engine.md`.
- Guías técnicas y código actual de identidad, sincronización y pacientes.

El plan ya está aprobado: no lo reescribas ni lo sustituyas. Conserva el working tree y no edites los JSON generados.

## Secuencia

1. T01–T02: fuentes y línea base administrativa `api-v1.3`.
2. C01: presenta evidencia y espera mi aceptación.
3. T03–T05: permisos, capturas/cursores y modelos remotos.
4. C02: presenta evidencia y espera mi aceptación.
5. T06–T08: dominio, `0012_clinical_records`, persistencia e intenciones.
6. C03: presenta evidencia y espera mi aceptación.
7. T09: perfil clínico.
8. T10: condiciones y revisión.
9. T11: alergias/intolerancias y revisión.

## Resultado requerido

- Permisos `clinicalProfile`, `conditions` y `allergies` con `none/read/read_write`.
- Datos con ámbito cuenta/usuario/dispositivo.
- Escritura provisional y Outbox en una transacción SQLite.
- `SetPatientSexAtBirth`.
- Crear, editar y anular condiciones y alergias.
- `SetPatientClinicalSectionReview` para `conditions` y `allergies`.
- Fechas parciales sin inventar mes o día.
- `refuted` distinto de `entered-in-error`.
- Revisiones `not_recorded`, `not_asked`, `unknown`, `none_known` y `has_entries`.
- Dependencias, versiones, ediciones sucesivas, conflictos y trabajo conservado tras reinicio.

## Límites

- No inicies T12 ni funciones de Etapa 2.
- No cierres C04: exige las 23 acciones de ambas etapas.
- Mantén `includeClinical=false`.
- No implementes proyecciones, IPC o UI de Etapa 2.
- No ejecutes T29 ni T31.
- No añadas dependencias ni cambies `design-prototype`.
- No uses datos reales ni declares integración real de extremo a extremo.
- No marques el plan o la especificación completa como finalizados.

## Trabajo y verificación

Ejecuta una tarea a la vez y actualiza `todo.md` con estados, pruebas, evidencia y límites. Antes de código, traza el flujo y aplica `$minimal-code`; para frameworks, usa `$docs-first-framework-code` y la documentación de la versión instalada.

No concedas permisos clínicos por defecto a instalaciones antiguas: deben esperar una respuesta válida de `AccessResponse`. Conserva intenciones ante errores, conflictos, rechazos, `remove/reset` y recuperación.

En los checkpoints ejecuta las pruebas enfocadas y las comprobaciones aplicables:

```sh
cargo test --workspace --locked
pnpm quality
pnpm build:desktop
node --test tests/ui/*.test.mjs
git diff --check
```

Usa solo datos ficticios. Una prueba ignorada o no ejecutada no cuenta como éxito.

## Parada

Después de T11, presenta funciones completadas, pruebas y resultados, archivos modificados, evidencia offline/Outbox/permisos/reinicio, limitaciones y pendientes. Confirma que T12 no comenzó, `includeClinical` sigue en `false` y C04 permanece abierto. Detente para mi revisión.
