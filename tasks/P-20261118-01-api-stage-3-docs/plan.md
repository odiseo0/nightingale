# P-20261118-01-api-stage-3-docs: Actualizar contrato y documentación de Etapa 3

**Status:** Completed
**Created:** 2026-11-18
**Task list:** [todo.md](todo.md)
**Especificación afectada:** [Escritorio para Nightingale API v1.3](../../docs/specifications/desktop-api-v1.3.md)

## Contexto y resultado

El usuario aportó `docs-for-desktop/`, copia de `nightingale-api@117dc6803fed57c760bdf04822fe48849e37cf21`, y aprobó adoptar las Etapas clínicas 1–3 como objetivo documentado del escritorio. El manifiesto de los artefactos conserva `sourceHead=8b72ccce2dc0c9fa6164f893e0d7a62434e16e80`, `contractVersion=1` y `modelRevision=api-v1.3`.

La comparación estructural entre la copia vigente y la aportada confirmó:

| Dato | Corte 2026-11-16 | Corte 2026-11-18 |
|---|---:|---:|
| Rutas OpenAPI | 78 | 113 |
| Esquemas HTTP | 127 | 176 |
| Acciones por lote | 66 | 104 |
| Secciones de `ClinicalPermissions` | 8 | 12 |
| Proyecciones de sincronización | 25 | 37 |
| Acciones online-only | 11 | 11 |

No se retiraron rutas, acciones ni esquemas de la copia anterior. Las cinco huellas del nuevo manifiesto coinciden con sus archivos. `nightingale-api.md` y `examples.json` son idénticos entre ambos paquetes; la guía portable sigue describiendo Etapas 1 y 2 y no debe usarse como catálogo completo del nuevo corte.

El resultado será un bundle contractual íntegro y verificado, una especificación de escritorio revisada para Etapas 1–3 y fuentes generales/componentes que distingan con precisión:

1. Lo que Nightingale API publica en este corte.
2. Lo que el escritorio ya implementa para Etapas 1 y 2.
3. Lo que Etapa 3 exige diseñar, implementar y verificar después mediante planes aprobados.

## Alcance

### Incluido

- Sustituir completa la copia `docs/contracts/` desde `docs-for-desktop/contracts/`, sin editar sus artefactos.
- Revisar `docs/specifications/desktop-api-v1.3.md` con el delta, permisos, acciones, proyecciones, reglas offline/online, adjuntos, analítica individual y criterios de aceptación de Etapa 3.
- Alinear `AGENTS.md`, `README.md` y las fuentes vigentes de producto, arquitectura, diseño y componentes.
- Registrar las advertencias de las guías narrativas de origen y los límites de evidencia.
- Ejecutar comprobaciones estructurales, documentales y las pruebas estándar del repositorio.

### Excluido

- Implementar Etapa 3 en Rust, SQLite, IPC o React; crear migraciones, proyectores, modelos de dominio o pantallas.
- Modificar cualquier código, incluidas las pruebas Rust y sus fixtures, por instrucción expresa del usuario al aprobar el plan.
- Cambiar `includeClinical` en el código o afirmar compatibilidad del consumidor actual con las nuevas entidades.
- Modificar `design-prototype/`, planes históricos o el plan en curso `P-20261116-01-api-v1-3`.
- Editar `docs-for-desktop/`, el repositorio de API o los JSON generados para corregir su narrativa.
- Copiar la especificación física PostgreSQL u otras fuentes internas de API como si fueran documentación editable del escritorio.
- Convertir prescripción/récipes, documentos clínicos, suscripciones, facturación o endpoints del Hub en capacidades actuales: el paquete los identifica como especificaciones futuras sin contrato publicado.
- Acreditar API/OIDC real, C12 de Etapa 3, S3 real, dataset OMS completo, FHIR general, datos reales, despliegue o producción.

## Arquitectura y reglas del plan

| Tema | Decisión y límite |
|---|---|
| Propietario | Este plan pertenece a documentación y copia de consumo del escritorio. Nightingale API conserva la fuente y la autoridad del contrato remoto. |
| Casos nativos | No cambian. La especificación asignará el objetivo funcional a `clinical_records`, permisos a `identity`/`account` y transporte/recuperación a `sync`, sin crear componentes nuevos por documentación. |
| SQLite | No se modifica ninguna tabla ni migración. Las vistas e intenciones locales de Etapa 3 quedan como objetivo por planificar, nunca como datos existentes. |
| Offline | El trabajo local existente no cambia. Medicación, planes, informes/resultados, plantillas/registros y odontología se documentarán como sincronizables solo tras implementar su consumidor. Historias completas, bytes de adjuntos y analítica individual son consultas online. |
| Contrato HTTPS | El bundle fija 113 rutas, 104 acciones y 37 proyecciones. No se deduce SQL ni se otorgan credenciales PostgreSQL al escritorio. |
| Adjuntos | La sincronización puede incluir metadatos permitidos; los bytes se descargan por `/report-attachments/{attachment_id}/content` con autorización vigente, sin URL pública ni `storageKey`. |
| Analítica | `/analytics/series` y `/analytics/growth` son online y usan `measurements`. No existe `clinicalAnalytics` en el contrato generado ni se crea una decimotercera sección. |
| Recuperación | Cambios de permisos/época exigen captura nueva; datos y cursor se aplican atómicamente y las intenciones se conservan. Este plan solo documenta y comprueba artefactos, no ejecuta recuperación remota. |
| Dependencias compartidas | El bundle íntegro y la especificación revisada deben quedar fijados antes de cualquier plan posterior de consumidor. No hay tareas paralelas ni migraciones que reservar en este plan. |

### Brecha que debe quedar visible

La implementación actual del escritorio fue construida contra el corte anterior: ocho permisos y nueve proyecciones clínicas, con `includeClinical=true` activado para ese alcance. El nuevo corte añade cuatro permisos y doce proyecciones. Por tanto, no se afirmará que el cliente actual puede consumir el nuevo bundle completo. La especificación objetivo mantendrá `includeClinical=false` hasta que modelos, permisos, proyectores y pruebas cubran el alcance clínico seleccionado; cambiar el comportamiento actual requiere otro plan.

### Advertencias de la fuente narrativa

La documentación actualizada usará los JSON como autoridad para formas y recuentos y registrará estas diferencias sin corregir localmente las copias de origen:

- La guía portable conserva 78 rutas, 127 esquemas, 66 acciones, ocho permisos y Etapas 1–2.
- `docs-for-desktop/docs/api-v1.md` conserva texto de diseño anterior con una futura `api-v1.4`, `clinicalAnalytics` y `LinkReportAttachment`; esas formas no están publicadas en este bundle.
- Las plantillas están bajo `/v1/accounts/{account_id}/specialty-templates`, no bajo la ruta de paciente sugerida por una tabla narrativa anterior.
- C12 está pendiente de aceptación del usuario y las pruebas del servidor no acreditan Rust/SQLite.

## Tareas y checkpoints

### T01 · Importar el bundle contractual completo

Copiar `docs-for-desktop/contracts/README.md`, `examples.json` y todo `api-v1/` a `docs/contracts/`. Conservar los artefactos y ejemplos byte por byte; adaptar únicamente el enlace relativo de la guía Rust en el índice README para que funcione desde este repositorio. Verificar que el destino contractual coincide con el origen, que las cinco huellas son válidas y que no se mezclan cortes.

### T02 · Validar el bundle sin modificar código

Comprobar programáticamente huellas, referencias JSON, recuentos, permisos, proyecciones y delta frente al corte anterior. No modificar pruebas Rust ni fixtures: sus referencias al corte anterior quedan como trabajo pendiente para el futuro plan de consumo. No ejecutar `pnpm quality` ni pruebas Rust como control de esta entrega documental, porque las aserciones históricas deben permanecer intactas por instrucción del usuario.

**C01:** bundle íntegro, huellas y comprobaciones estructurales revisados por el usuario antes de reescribir la especificación.

### T03 · Revisar la especificación del escritorio para Etapas 1–3

Actualizar `docs/specifications/desktop-api-v1.3.md` como borrador 0.2 del 2026-11-18:

- Fijar commit del paquete, `sourceHead`, huella y recuentos nuevos; conservar el delta anterior como histórico claramente etiquetado.
- Documentar las 35 rutas, 38 acciones y doce proyecciones añadidas por bloque funcional, usando OpenAPI/capacidades como autoridad.
- Ampliar permisos a doce secciones y conservar los nombres contractuales camelCase/snake_case según el modelo correspondiente.
- Incorporar reglas de medicación declarada, cuidados, informes/resultados/adjuntos, plantillas/registros, odontología, series y crecimiento.
- Distinguir estado actual, objetivo local-first, consultas online, privacidad y activación segura de `includeClinical`.
- Añadir vistas/intenciones objetivo y criterios de aceptación con IDs nuevos, sin renumerar los usados por el plan en curso de Etapas 1–2.

**C02:** alcance y especificación revisados por el usuario antes de alinear las fuentes generales.

### T04 · Alinear las fuentes vigentes del producto

Actualizar:

- `AGENTS.md`, `README.md`, `docs/README.md` y `docs/specifications/nightingale-api.md` con corte, origen, recuentos, advertencias y Etapas 1–3.
- `docs/master-plan.md`, `docs/srs.md`, `docs/technical-architecture.md` y `docs/design-master-plan.md` con el objetivo ampliado y las exclusiones corregidas.
- Mantener fuera prescripción, decisiones/diagnósticos automatizados, integraciones con laboratorios, exposición clínica en Hub/mensajes/búsqueda pública/analítica general y funciones sin contrato.
- Explicar que informes/resultados y adjuntos privados sí pertenecen al objetivo, y que la analítica individual contratada no equivale a diagnóstico ni a analítica poblacional.

**C03:** fuentes generales coherentes y revisadas por el usuario antes de cerrar las guías de implementación actual.

### T05 · Alinear guías de componentes y verificar la entrega

Actualizar `docs/technical/components/{clinical-records,identity,account,sync}.md`, `docs/operations/development.md` y, si hace falta para su referencia contractual, `docs/decisions/desktop-core-engine.md`:

- Separar comportamiento implementado para Etapas 1–2 de objetivo pendiente para Etapa 3.
- Registrar la futura ampliación de ocho a doce permisos y de nueve a 21 proyecciones clínicas (37 totales), sin afirmar que ya existe.
- Documentar historias/adjuntos/analítica online, reautorización y necesidad de actualizar modelos antes de usar el nuevo alcance.
- Conservar comandos, migraciones y pruebas actuales como evidencia del corte anterior, no del nuevo.

Ejecutar validación de huellas/conteos/referencias JSON, enlaces Markdown relativos de archivos editados, búsqueda de referencias obsoletas en fuentes vigentes y `git diff --check`. Revisar `git status` y eliminar solo residuos creados por estas comprobaciones. No ejecutar controles que exijan actualizar código o fixtures históricos.

**C04:** entrega documental completa revisada por el usuario; los planes de implementación posteriores quedan fuera hasta nueva aprobación.

## Verificación y evidencia

- Comparación SHA-256 origen/destino y validación de las cinco huellas del manifiesto.
- Comprobación programática de 113 rutas, 176 esquemas, 104 acciones, doce permisos, 37 proyecciones y ausencia de retiradas frente al corte previo registrado en el plan.
- Revisión de enlaces relativos, `git diff --check` y diff manual para impedir afirmaciones de implementación o disponibilidad no acreditadas.

No se ejecutarán llamadas reales, pruebas S3, validación OMS ni aceptación C12. Si una comprobación estándar falla por una causa ajena se registrará sin atribuirla al cambio; si falla por este cambio, la entrega no se dará por completa.

## Riesgos y controles

- **Misma revisión, contenido distinto:** fijar también commit, `sourceHead` y huellas; no confiar solo en `api-v1.3`.
- **Guía narrativa desactualizada:** JSON como autoridad y advertencia explícita en las fuentes del escritorio.
- **Confundir objetivo con implementación:** etiquetas de estado por capa y revisión de las guías de componentes.
- **Activación clínica incompatible:** no tocar código ni prometer el nuevo alcance; exigir un plan posterior de modelos/proyectores antes de `includeClinical=true` con este bundle.
- **Ampliación accidental:** mantener documentos futuros y Hub fuera del contrato actual.
