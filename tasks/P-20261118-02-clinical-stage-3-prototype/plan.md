# P-20261118-02-clinical-stage-3-prototype: Completar el prototipo clínico

**Status:** In progress\
**Created:** 2026-11-18\
**Updated:** 2026-11-18\
**Task list:** [todo.md](todo.md)

## Objetivo

Completar los recorridos del alcance vigente en [el prototipo de Nightingale](../../design-prototype/index.html). La médica y la asistente autorizada podrán recorrer el registro clínico de Etapa 3 desde la ficha del paciente. La médica podrá cambiar los permisos del equipo y probar el resultado con la vista de asistente. «Ver todas las pantallas» permitirá abrir casos representativos y «Probar un escenario» permitirá comprobar estados que dependen de datos, acceso o conexión.

El punto de partida son 83 rutas de ejemplo y ocho permisos clínicos simulados. El trabajo añade Etapa 3 al mismo prototipo y verifica la regresión de los recorridos anteriores. El [plan clínico anterior](../P-20261117-02-clinical-design-prototype/plan.md) conserva su aceptación visual pendiente. El [plan de ampliación anterior](../P-20261111-01-prototype-completion/plan.md) conserva sus revisiones y decisiones abiertas. El usuario aprueba este plan antes de cambiar el prototipo y revisa cada bloque antes de abrir el siguiente.

El usuario aprobó el plan el 18 de noviembre de 2026 y pidió comenzar el trabajo.

T01–T03 terminadas. El usuario [aprobó C01](evidence/C01/verification.md) el 18 de noviembre de 2026 y autorizó continuar.

T04–T05 terminadas. El usuario [aprobó C02](evidence/C02/verification.md) el 18 de noviembre de 2026 y autorizó continuar.

T06–T07 terminadas. El usuario [aprobó C03](evidence/C03/verification.md) el 18 de noviembre de 2026 y autorizó representar en C04 la exportación de Nightingale API `117dc680`.

T08–T10 terminadas. El usuario [aprobó C04](evidence/C04/verification.md) el 18 de noviembre de 2026 y autorizó continuar.

T11–T12 terminadas. El usuario [aprobó C05](evidence/C05/verification.md) el 18 de noviembre de 2026 y autorizó continuar.

T13–T14 terminadas. El usuario [aprobó C06](evidence/C06/verification.md) el 18 de noviembre de 2026 y autorizó continuar.

T15–T16 terminadas. El usuario [aprobó C07](evidence/C07/verification.md) el 18 de noviembre de 2026.

T17–T18 entregadas para revisión. [C08](evidence/C08/verification.md) registra los resultados técnicos y los límites de accesibilidad. La aceptación visual del usuario está pendiente.

## Fuentes y límites

- [Plan Maestro](../../docs/master-plan.md), [SRS](../../docs/srs.md), [arquitectura](../../docs/technical-architecture.md) y [decisión de tres proyectos](../../docs/decisions/transactional-sync-three-projects.md), con sus actualizaciones de alcance. El [plan maestro del Hub](../../../nightingale-hub/docs/Master-Plan.md) y su nota en el Plan Maestro asignan los micrositios públicos al repositorio del Hub y su servidor a Nightingale API. El acceso de ejemplo a citas permanece disponible en el prototipo de escritorio.
- [Especificación de escritorio v1.3](../../docs/specifications/desktop-api-v1.3.md), §§7–14 y 16. [OpenAPI](../../docs/contracts/api-v1/openapi.json), [operaciones](../../docs/contracts/api-v1/accepted-operations.schema.json), [capacidades](../../docs/contracts/api-v1/capabilities.json) y [manifiesto](../../docs/contracts/api-v1/manifest.json). Corte del 18 de noviembre, `sourceHead=8b72ccce2dc0c9fa6164f893e0d7a62434e16e80`, con 113 rutas, 176 esquemas, 104 acciones y 37 proyecciones. Los JSON fijan campos y acciones cuando la guía portable o una especificación previa describe otro corte. La aceptación C12 de la API y el consumo de Etapa 3 por el escritorio tienen sus propias revisiones.
- [Plan Maestro de Diseño](../../docs/design-master-plan.md), superficies S03, S06, S11 y S12, reglas de estados, formularios, accesibilidad y validación. S03 abre el registro explícito de una atención, S06 contiene los recorridos por paciente, S11 muestra los conflictos que requieren intervención y S12 contiene permisos y plantillas de cuenta. Se aplican RF-12 a RF-15 y los criterios P05–P10, F10–F16 y S10–S13 de la especificación de escritorio en lo que el prototipo puede simular.
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md), [leyes de UX](../../.agents/laws-of-ux/SKILL.md), [prototipo actual](../../design-prototype/README.md) y las 13 imágenes del encargo. Tomar patrones visuales y de interacción con textos, iconos y datos propios. [Attio](https://attio.com/) · [Linear](https://linear.app/) · [Stripe](https://stripe.com/se) · [Notion](https://www.notion.com/)

Este alcance usa HTML, CSS y JavaScript del prototipo y datos ficticios en memoria. Recargar restablece la muestra. Las cuentas, los adjuntos, la red y sus respuestas son simulados. Quedan fuera la API real, el código de Tauri, Rust, React y SQLite, la migración de datos y los cambios a los contratos. Recetas, órdenes de diagnóstico, facturación y suscripciones requieren su propio alcance. También quedan fuera los diagnósticos automáticos, la interpretación clínica de resultados, la extracción de archivos y las integraciones de laboratorio.

## Arquitectura y estados

| Parte | Producto objetivo | Prototipo |
|---|---|---|
| Ficha y registros | `clinical_records` posee los casos de uso Rust específicos para consultar, registrar, actualizar, versionar y anular. React usa comandos Tauri y DTO explícitos. Pacientes y citas conservan sus ámbitos administrativos. | Mantener el punto de entrada, el identificador del paciente y la separación entre Datos y citas y Registro clínico. Reutilizar listas, formularios, diálogo y guardado simulado existentes cuando representen la acción exacta. |
| Datos y trabajo local | SQLite conserva filas autorizadas, metadatos permitidos e intenciones en Outbox tras reiniciar. La edición local con el último permiso válido usa datos disponibles en el equipo. | Las filas, versiones, permisos e intenciones viven en memoria. La falta de red permite editar datos de ejemplo disponibles. Cubrir también ausencia de datos descargados, sin tratarla como lista vacía. |
| Autorización | `identity` y `account` conservan acceso efectivo de la membresía. La autoridad remota es API. Los permisos tienen tres niveles y se cambian online. | Fijar doce niveles explícitos para la asistente de prueba y permitir cambiarlos como propietaria con conexión simulada. Filtrar navegación, lista, resumen, historial y revisión. Autorizar también al abrir una ruta directa. |
| Aceptación y recuperación | `sync` transmite operaciones versionadas por HTTPS. API decide acceso, resultado idempotente, orden y estado compartido. El consumidor conserva la intención ante conflicto o revocación y descarga el ámbito autorizado con el cursor adecuado. | Separar datos locales, resultado por comprobar y estado aceptado. Mostrar en «Por revisar» solo cuando hay intervención y permiso suficiente. Reintentar la misma intención ante respuesta perdida. Tras revocación, ocultar contenido y accesos sin borrar la propuesta de la simulación. |
| Consultas de conexión | API entrega historias completas, descarga bytes privados con reautorización y calcula series y crecimiento individual. Los bytes, las historias completas y la analítica quedan fuera de captura y delta. | Las vistas online usan resultados ficticios y sus estados de carga, falta de conexión, error, falta de cobertura y revocación. Mostrar metadatos locales disponibles. Probar la descarga solo con un archivo ficticio incluido en el prototipo o generado por él, sin pedir archivos del usuario. |

Los archivos de rutas, navegación y estado del prototipo tienen un responsable de integración por tarea. El catálogo de secciones, permisos, referencias de paciente/cuenta y manejo de borradores se fijan en T01–T02. Las tareas son secuenciales. No se requieren migraciones ni un entorno de API para recorrer el prototipo.

## Recorridos y pantallas que faltan

| Entrada y recorrido | Vistas y variantes necesarias | Tareas |
|---|---|---|
| Ficha → Registro clínico y Configuración → Permisos clínicos | Resumen y navegación por grupos, ficha sin contenido, solo lectura, sin acceso, cambios de permiso y retorno a Equipo. | T01–T02 |
| Ficha → Medicación declarada | Lista, detalle, alta y edición, revisión con fuente separada, anulación con motivo e historial. | T03 |
| Ficha → Planes de cuidados | Lista, detalle, alta y edición, cambio de estado, anulación e historial. Dentro del plan, objetivos con evaluación, acciones con finalización y revisiones con su historial. | T04–T07 |
| Ficha → Informes y resultados | Lista, detalle, alta y edición de informe; corrección e historia; alta, edición y anulación de resultado; metadatos, carga simulada, apertura y anulación de adjunto privado. | T08–T10 |
| Configuración → Plantillas de especialidad y Ficha → Registros de especialidad | Lista de plantillas, detalle, editor de campos tipados, publicación, retiro e historia; captura por plantilla y atención, detalle, edición y anulación de un registro con historia. | T11–T12 |
| Ficha → Odontología | Odontograma permanente y temporal con lista operable, selección de pieza y superficie, alta, detalle, edición, resolución, anulación e historial de hallazgo. Actuaciones previstas o realizadas con fecha e historia. | T13–T14 |
| Ficha → Mediciones → Series y Crecimiento | Tipo o indicador, gráfico, tabla, unidades, fecha, procedencia y estado. Mostrar cobertura y límites de referencia. Los registros locales de toma siguen disponibles cuando la consulta online falla. | T15–T16 |
| Historial, Por revisar y catálogo | Referencias nuevas autorizadas, conflicto y resultado desconocido, escenario de revocación y recuperación. Catálogo navegable con ejemplos reales de la simulación y auditoría de las 83 rutas anteriores. | T17–T18 |

El catálogo sigue los recorridos de personas. Un formulario o confirmación puede abrirse en contexto. Los enlaces nuevos quedan inventariados con sus estados, controles y regreso al origen. Para cerrar la ampliación, una ruta debe abrir el paciente correcto y permitir completar sus acciones previstas con la simulación.

## Decisiones de interfaz

- **Navegación.** Mantener la identidad visible y agrupar secciones clínicas por tarea para que se puedan localizar con doce permisos. Conservar nombres, regreso y foco al cerrar un detalle contextual. Evitar añadir módulos clínicos a la navegación global. Revisar en anchura de escritorio y estrecha, sin desbordamiento de la página.
- **Listas y detalle.** De Attio, tomar filas, filtros y jerarquía de datos. De Linear, tomar el detalle contextual y las acciones secundarias agrupadas. El detalle diferencia datos, fecha, fuente y estado con texto. Usar la estructura simple de Notion para formularios largos y el orden de cifra, unidad y etiqueta de Stripe para mediciones. Las capturas clínicas orientan el odontograma, el gráfico con tabla y la vista previa de campos de plantilla.
- **Identidad visual.** Reutilizar tema claro, azul de acción de Nightingale, Montserrat, Mulish y Phosphor. Respetar escala tipográfica desde 12 px, bordes finos, foco visible, buen contraste y color acompañado de texto o forma. Un propósito y una acción principal por vista. Bordes y separación antes de introducir contenedores nuevos. Agrupar campos relacionados y mantener contexto con patrones conocidos, según proximidad, agrupación y ley de Jakob.
- **Formularios y permisos.** Conservar entrada y foco en errores, confirmar salida con cambios, mostrar resultado tras guardar y exigir motivo donde corresponda. Diferenciar éxito de guardado local, aceptación remota, conflicto y resultado desconocido. Sincronización de rutina silenciosa. Compartir únicamente referencias autorizadas en el historial clínico. La búsqueda global, Hub, Comunicaciones, Indicadores y Diagnóstico carecen de contenido clínico.
- **Datos difíciles.** Comprobar nombres y notas largas, fechas parciales, campos ausentes, filas suficientes para filtros y paginación, acciones deshabilitadas, entradas activas/anuladas, estado vacío, error y carga. Medición, estado de registro y significado clínico conservan funciones distintas.

## Orden y revisiones

| Revisión | Tareas | Evidencia para aprobar |
|---|---|---|
| C01 · Ficha y medicación | T01–T03 | Organización de la ficha, cambio de permiso y recorrido completo de medicación. |
| C02 · Plan y objetivos | T04–T05 | Plan preventivo, estados terminales y evaluación independiente. |
| C03 · Acciones y revisiones de cuidado | T06–T07 | Completar una acción, registrar una revisión y comprobar que el objetivo conserva su evaluación. |
| C04 · Informes y adjuntos | T08–T10 | Recorrido de informe completo con resultado corregido, archivo ficticio y revocación. |
| C05 · Plantillas y registros | T11–T12 | Dos versiones, un registro anterior legible con su versión y un caso de acceso restringido. |
| C06 · Odontología | T13–T14 | Pieza permanente y temporal, selección por teclado e historial de una actuación. |
| C07 · Mediciones, series y crecimiento | T15–T16 | Tabla y gráfico de ejemplo, corrección de toma, conexión no disponible y referencia insuficiente. |
| C08 · Catálogo y verificación final | T17–T18 | Recorridos de regresión, inventario de vistas y estados, evidencia en navegador y aceptación visual. |

## Verificación

**Base del 18 de noviembre.** `design-prototype/` y `tests/ui/` coinciden con `24b4b227ca18b45e01ae7f5bc5c6931ff70db3ba`. Pasaron las 53 pruebas de interfaz, incluida la generación en Node de las 83 rutas únicas. La primera revisión en Edge abrió siete rutas representativas. La comprobación de todo el catálogo en Edge sin ventana se detuvo por fallos del entorno del navegador. La carga visual y los recorridos del catálogo completo siguen pendientes en C08.

- Ejecutar `node --check` en los scripts cambiados, los archivos de prueba enfocados con `node --test` y `node --test tests/ui/*.test.mjs`. El prototipo abre el HTML directo y carece de paso de compilación. El build del escritorio corresponde a otro alcance. Mantener la comprobación de las 83 rutas previas y añadir aserciones para los nuevos recorridos en vez de solo aumentar el conteo. Comprobar el diff del plan y prototipo con `git diff --check`.
- En cada revisión, abrir el HTML en navegador y ejecutar los recorridos indicados con datos ficticios. Verificar tamaño de escritorio a 1280×800, 1024×768 y 800×600 en C08. Probar teclado, orden y retorno de foco, reducción de movimiento y zoom al 200 % en los flujos nuevos. Comprobar una muestra con lector de pantalla y registrar entorno, resultado y límites. Los estados de gráficos y odontograma tienen tablas o listas accesibles. Las comprobaciones de DOM no sustituyen la revisión visual. Respetar la preferencia de revisar sin grabar la pantalla.
- Mantener evidencia por revisión con ruta, escenario, rol, pasos, resultado observado y controles pendientes. La revisión final enlaza esa evidencia, enumera los estados del catálogo y distingue la revisión técnica de la aceptación del usuario.

## Riesgos y decisiones pendientes

| Riesgo o decisión | Tratamiento |
|---|---|
| Hay dos exportaciones de `api-v1.3` con una diferencia en la corrección de informes. | La copia del escritorio `8b72ccce` pide solo `correctionReason`. Para C04 el usuario aprobó la [exportación del repositorio API](../../../nightingale-api/contracts/api-v1/manifest.json) `117dc680`, que también exige `results` con identificadores únicos. La implementación conserva los resultados sin cambios, versiona los editados y anula los vigentes que se omitan de la lista. Se comprobaron las huellas de ambos paquetes. OpenAPI conserva las mismas rutas y modelos de respuesta. La copia contractual del escritorio queda fuera de este plan. |
| La documentación narrativa atribuye la edición de plantillas a la propietaria, mientras la política publicada agrupa esas acciones bajo el permiso clínico de la sección. | C05 representa la política efectiva del corte. Crear, editar y retirar requiere `specialtyTemplates: read_write` y funciona para la asistente cuando tiene ese nivel. Solo lectura muestra los datos y las versiones. |
| La referencia gráfica de crecimiento incluye bandas y percentiles. | `GrowthPoint` publica `value`, `ageMonths`, la referencia de la toma, `zScore` y `limitExplanation` según disponibilidad. T16 usa dichos campos y `referenceVersion` cuando existe. El caso sin referencia muestra el límite comunicado. |
| La ampliación hace difícil localizar una sección o recordar el paciente activo. | C01 comprueba la navegación agrupada, la relación entre ficha y configuración y el regreso al origen. La navegación clínica adicional queda dentro de la ficha. |
| Un cambio de permiso deja datos visibles en enlaces directos, conteos o un conflicto. | T02 fija la regla y T17 verifica filtrado antes de contar, acceso directo y revocación en un detalle abierto sin mostrar datos en otras superficies. |

Para T10, la implementación de `UploadReportAttachment` valida huella y tamaño y crea el archivo privado. El informe vincula el archivo mediante `attachmentId` al crear o editar. La simulación debe distinguir archivo guardado de vínculo confirmado. [Implementación de informes y adjuntos en API](../../../nightingale-api/src/api/diagnostic_results/application/report_cases.py).
