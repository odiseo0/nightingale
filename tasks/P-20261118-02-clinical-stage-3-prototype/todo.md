# Tareas · P-20261118-02-clinical-stage-3-prototype

**Plan:** [plan.md](plan.md)\
**Updated:** 2026-11-18

Las tareas se ejecutan en orden, una a la vez. El plan requiere aprobación antes de T01. Cada revisión requiere pruebas aplicables, recorrido manual con datos ficticios y revisión del usuario. Los nombres de archivos nuevos son orientativos y se ajustan al trazar el flujo real con la guía de código mínimo.

**Comprobación común:** `node --test tests/ui/*.test.mjs`, `node --check` para cada script cambiado y `git diff --check`. Para una tarea nueva, añadir la prueba enfocada al archivo clínico existente o dividirlo si mejora la lectura. El comando enfocado inicial es `node --test tests/ui/clinical-prototype.test.mjs`. El HTML abre en navegador sin compilar. La prueba manual de cada tarea cubre el comportamiento indicado, incluido teclado y foco cuando aplique.

## T01 · Organizar la navegación clínica

**Status:** Done\
**Dependencia:** Aprobación del plan.\
**Tamaño:** M.

Agrupar las secciones del paciente y fijar las entradas de la ampliación a partir de las rutas existentes.

- [x] Resumen, Historial y secciones legibles se localizan desde la ficha, con paciente y selección visibles. La sección se puede alcanzar a anchura estrecha.
- [x] Datos y citas, Registro clínico y el detalle de cita conservan sus entradas actuales. Entrar, volver y cerrar conserva el contexto donde corresponda.
- [x] Registrar las 83 rutas de partida y el lugar de entrada, regreso, permiso y estados de cada nuevo recorrido. El catálogo solo enlaza vistas disponibles.

**Verificación enfocada.** Generación de rutas existentes, contexto de paciente, navegación estrecha y filtros de acceso. Aplicar comprobación común.\
**Recorrido manual.** Abrir desde Pacientes y desde Cita, cambiar de sección con teclado y volver a la ficha.\
**Archivos probables.** `design-prototype/app.js`, `design-prototype/clinical.js`, `design-prototype/clinical.css`, `tests/ui/clinical-prototype.test.mjs`.

**Evidencia.** Edge comprobó las entradas desde Pacientes y Cita, Tab y Enter para abrir Medicación y retorno de foco. [Verificación de C01](evidence/C01/verification.md).

## T02 · Ampliar permisos clínicos

**Status:** Done\
**Dependencia:** T01.\
**Tamaño:** M.

Representar los doce permisos del contrato desde Equipo y aplicar acceso efectivo a las entradas de la ficha.

- [x] Mostrar las doce secciones del esquema, con Sin acceso, Solo lectura y Consultar y editar. Mediciones gobierna la analítica y Especialidad gobierna registros y odontología.
- [x] El escenario de propietaria permite guardar con conexión. La asistente ve sus permisos efectivos, y sin conexión se conservan los últimos válidos.
- [x] Sin acceso, la ruta directa y el contexto de ficha ocultan datos, nombres de registros y conteos. Solo lectura permite abrir los datos y oculta o explica las acciones de escritura.

**Verificación enfocada.** Matriz por nivel, ruta directa, vista de asistente y guardado offline. Aplicar comprobación común.\
**Recorrido manual.** Desde Equipo, cambiar los permisos, pasar a asistente y comprobar dos accesos directos y el resultado sin conexión.\
**Archivos probables.** `design-prototype/app.js`, `design-prototype/clinical.js`, `design-prototype/clinical.css`, `tests/ui/clinical-prototype.test.mjs`.

**Evidencia.** La prueba compara los doce campos con OpenAPI. Edge recorrió Equipo, guardó como dueña y comprobó el acceso efectivo de la asistente sin red y la denegación de la ruta directa. [Verificación de C01](evidence/C01/verification.md).

## T03 · Prototipar medicación declarada

**Status:** Done\
**Dependencia:** T02.\
**Tamaño:** M.

Dejar un primer recorrido completo para validar el patrón de pantalla y el modelo de trabajo local.

- [x] Lista, detalle y alta/edición muestran medicamento, fuente y periodo de precisión parcial. Los campos optativos ausentes siguen ausentes.
- [x] Revisar conserva fuente, registra quién revisó en la simulación y deja historial. Anular por error pide motivo, conserva versiones y retira el registro de los vigentes.
- [x] Solo lectura y sin acceso se aplican a lista, detalle y su historia. Un guardado local disponible muestra su resultado y permite volver con el filtro activo.

**Verificación enfocada.** Alta, revisión sin cambio de fuente, anulación e historia con y sin conexión. Aplicar comprobación común.\
**Recorrido manual.** Registrar un relato del paciente con fecha parcial, revisarlo, consultar versiones y volver a la lista.\
**Archivos probables.** `design-prototype/app.js`, `design-prototype/clinical.js`, `design-prototype/clinical.css`, `tests/ui/clinical-prototype.test.mjs`.

**Evidencia.** Pasaron 59 pruebas. Edge comprobó alta, revisión, versiones, anulación y regreso con el filtro activo. [Verificación de C01](evidence/C01/verification.md).

## C01 · Ficha y medicación

- [x] Encontrar Medicación desde la ficha con teclado y regresar desde el detalle. Recorrer alta, revisión y anulación con historia.
- [x] Comprobar permisos nuevos y la vista de asistente, incluido acceso por enlace directo y registro local.
- [x] Registrar pruebas, recorrido y revisión del usuario.

**Estado de revisión.** El usuario aprobó C01 el 18 de noviembre de 2026 y autorizó continuar.

## T04 · Prototipar el plan de cuidados

**Status:** Done\
**Dependencia:** C01.\
**Tamaño:** M.

Crear la lista y el detalle de planes con la edición y las transiciones básicas del plan.

- [x] Lista, detalle y editor permiten un plan preventivo sin condición. Una condición elegida pertenece al paciente.
- [x] Mostrar estados activo, suspendido, cerrado y cancelado. Las transiciones terminales y la anulación tienen sus controles y motivos según contrato.
- [x] Las versiones conservan cambios y motivos. El detalle sigue disponible con lectura cuando corresponde y ofrece entrada a sus futuras sublistas conforme se añadan.

**Verificación enfocada.** Alta preventiva, cambio de estado, terminales y alcance de referencias. Aplicar comprobación común.\
**Recorrido manual.** Crear plan preventivo, suspenderlo, reactivarlo según contrato y revisar un plan terminal.\
**Archivos probables.** `design-prototype/index.html`, `design-prototype/clinical.js`, `design-prototype/clinical-care.js`, `design-prototype/clinical.css`, `tests/ui/clinical-prototype.test.mjs`.

**Evidencia.** Pruebas de alta preventiva, vínculos, cambios de estado, cierre, cancelación, anulación y versiones. Edge recorrió alta, suspensión, reactivación y cierre. [Verificación de C02](evidence/C02/verification.md).

## T05 · Prototipar objetivos de cuidado

**Status:** Done\
**Dependencia:** T04.\
**Tamaño:** M.

Abrir los objetivos dentro del plan y registrar su evaluación como acto propio.

- [x] Listar, abrir, añadir y editar objetivos narrativos o medibles con sus datos, unidad y plazo cuando apliquen.
- [x] Evaluar muestra sus campos y actualiza la historia del objetivo mediante una acción propia. Cualquier medición vinculada pertenece a la ficha y debe ser legible para el rol.
- [x] Anular por error conserva el historial, con controles según acceso y estado del plan.

**Verificación enfocada.** Objetivo narrativo y medible, evaluación y referencias cruzadas. Aplicar comprobación común.\
**Recorrido manual.** Abrir un plan, crear un objetivo, evaluar y consultar su versión anterior.\
**Archivos probables.** `design-prototype/clinical-care.js`, `design-prototype/clinical.css`, `tests/ui/clinical-prototype.test.mjs`.

**Evidencia.** Edge creó y evaluó un objetivo, abrió su historia y comprobó el permiso de Mediciones. Las pruebas cubren también edición, anulación, plazo y alcance del plan. [Verificación de C02](evidence/C02/verification.md).

## C02 · Plan y objetivos

- [x] Crear un plan preventivo, registrar estados y evaluar un objetivo medible.
- [x] Probar el detalle de un plan terminal y la ausencia de acceso a mediciones con el permiso retirado.
- [x] Registrar pruebas, recorrido y revisión del usuario.

**Estado de revisión.** El usuario aprobó C02 el 18 de noviembre de 2026 y autorizó continuar.

## T06 · Prototipar acciones de cuidado

**Status:** Done\
**Dependencia:** C02.\
**Tamaño:** M.

Registrar y completar una acción dentro del plan de cuidados.

- [x] Mostrar lista, detalle, alta y edición con vínculo optativo a un objetivo del mismo plan.
- [x] Completar cambia el estado de la acción y conserva el estado y la evaluación del objetivo.
- [x] Anular con motivo conserva versiones. Solo lectura y estados terminales se respetan.

**Verificación enfocada.** Relación objetivo/plan, finalizar y anular, con aserción de evaluación intacta. Aplicar comprobación común.\
**Recorrido manual.** Crear y completar una acción, comprobar el objetivo y abrir la historia de la acción.\
**Archivos probables.** `design-prototype/clinical-care.js`, `design-prototype/clinical.css`, `tests/ui/clinical-prototype.test.mjs`.

**Evidencia.** Las pruebas cubren vínculo por plan, corrección, finalización, conservación del objetivo, anulación y acceso. Edge recorrió el alta con objetivo y responsable, la finalización y su historial. [Verificación de C03](evidence/C03/verification.md).

## T07 · Prototipar revisiones del plan

**Status:** Done\
**Dependencia:** T06.\
**Tamaño:** S.

Registrar revisiones del cuidado como hechos propios del plan.

- [x] Mostrar lista, detalle y alta de revisión con la fecha y lo comunicado según contrato.
- [x] Anular pide motivo y conserva historial. El prototipo ofrece las acciones publicadas para la revisión.
- [x] Después de registrar una revisión, objetivos, acciones y otras entidades conservan sus datos.

**Verificación enfocada.** Alta, anulación y ausencia de efectos en otros hechos. Aplicar comprobación común.\
**Recorrido manual.** Registrar una revisión tras completar una acción y comparar estados en el detalle del plan.\
**Archivos probables.** `design-prototype/clinical-care.js`, `design-prototype/clinical.css`, `tests/ui/clinical-prototype.test.mjs`.

**Evidencia.** Edge registró y anuló una revisión, comprobó sus dos versiones y volvió al objetivo para confirmar que conservaba su evaluación. [Verificación de C03](evidence/C03/verification.md).

## C03 · Acciones y revisiones de cuidado

- [x] Completar una acción y registrar una revisión del mismo plan.
- [x] Verificar que la evaluación y el estado del objetivo se conservan, y que las historias muestran la versión correcta.
- [x] Registrar pruebas, recorrido y revisión del usuario.

**Estado de revisión.** El usuario aprobó C03 y el ajuste de contrato para C04 el 18 de noviembre de 2026.

## T08 · Prototipar el informe diagnóstico

**Status:** Done\
**Dependencia:** C03.\
**Tamaño:** M.

Crear la entrada de informes del paciente con lista, detalle y editor.

- [x] Mostrar tipo, fuente, estado preliminar o final y fechas con precisión admitida. Permitir el vínculo a una atención solo cuando corresponda.
- [x] Guardar y volver a la lista con el informe visible. Distinguir edición del informe y acceso a su historia.
- [x] Aplicar permiso de la sección a configuración de acciones, filas, detalle directo y resumen.

**Verificación enfocada.** Clases de informe, fechas parciales, consulta de historia y lectura. Aplicar comprobación común.\
**Recorrido manual.** Capturar un informe de ejemplo, editar un dato y volver al listado con el filtro previo.\
**Archivos probables.** `design-prototype/index.html`, `design-prototype/clinical.js`, `design-prototype/clinical-reports.js`, `design-prototype/clinical.css`, `tests/ui/clinical-prototype.test.mjs`.

**Evidencia.** Las pruebas cubren fuente, fechas, vínculo dentro de la ficha, versiones y acceso. Edge recorrió el alta y la edición con filtro conservado. [Verificación de C04](evidence/C04/verification.md).

## T09 · Prototipar resultados y corrección

**Status:** Done\
**Dependencia:** T08.\
**Tamaño:** M.

Representar los resultados vigentes del informe y la corrección registrada en el corte de API.

- [x] Dar de alta, editar y anular resultados numéricos o textuales. Un numérico exige unidad. Las referencias proceden del informe recibido y la interfaz conserva los valores ausentes.
- [x] Corregir el informe exige motivo y una lista completa de resultados según `117dc680`. La pantalla muestra cuáles quedan, cuáles cambian y cuáles se anulan. La aceptación actualiza informe y resultados juntos.
- [x] Editar un resultado por separado conserva su identidad. La corrección conserva versiones y resultados sin cambios, y muestra sus datos sin inferir normalidad.

**Verificación enfocada.** Tipos, unidad, motivo, versiones de informe y de resultado, conteo de resultados vigentes. Aplicar comprobación común.\
**Recorrido manual.** Registrar dos resultados distintos, editar uno y registrar una corrección de informe. Revisar la versión y el estado de ambos resultados.\
**Archivos probables.** `design-prototype/clinical-reports.js`, `design-prototype/clinical.css`, `tests/ui/clinical-prototype.test.mjs`.

**Evidencia.** Las pruebas cubren resultados y referencias, corrección conjunta y una sola intención ante resultado desconocido. Edge comprobó los cuatro efectos en una corrección y el motivo en el historial. [Verificación de C04](evidence/C04/verification.md).

## T10 · Prototipar adjuntos privados

**Status:** Done\
**Dependencia:** T09.\
**Tamaño:** M.

Simular carga, metadatos y acceso privado a un archivo de ejemplo asociado al informe.

- [x] Mostrar metadatos y acción de adjuntar con validaciones simuladas del contrato, incluido un caso de rechazo por tipo, tamaño o integridad según la capacidad fijada. Guardar localmente la intención del ejemplo.
- [x] Abrir o descargar el archivo ficticio requiere conexión y lectura vigente. Sin permiso, faltando conexión o si falla la consulta, mostrar el estado pertinente y conservar el informe autorizado.
- [x] Anular adjunto con motivo conserva la evidencia permitida en el ejemplo. El flujo usa un archivo ficticio generado o incluido, y carece de URL pública, claves de almacenamiento y extracción automática.

**Verificación enfocada.** Intención local, metadatos, acceso simulado, revocación y anulación. Aplicar comprobación común.\
**Recorrido manual.** Adjuntar el ejemplo, abrirlo como asistente con lectura y volver a intentar tras retirar acceso.\
**Archivos probables.** `design-prototype/clinical-reports.js`, `design-prototype/clinical.css`, `tests/ui/clinical-prototype.test.mjs`.

**Evidencia.** Edge rechazó un tamaño discrepante, guardó y vinculó el ejemplo, verificó la descarga en una carpeta temporal y volvió a solicitar el contenido tras perder conexión o permiso. [Verificación de C04](evidence/C04/verification.md).

## C04 · Informes y adjuntos

- [x] Editar un resultado, corregir el informe con motivo y comprobar los resultados vigentes y la historia.
- [x] Abrir el adjunto ficticio con lectura y devolver un estado explícito tras revocar permiso o desconectar.
- [x] Registrar pruebas, recorrido y revisión del usuario.

**Estado de revisión.** El usuario aprobó C04 el 18 de noviembre de 2026 y autorizó continuar.

## T11 · Prototipar plantillas de especialidad

**Status:** Done\
**Dependencia:** C04.\
**Tamaño:** M.

Administrar el catálogo de plantillas de cuenta desde Configuración.

- [x] Lista, detalle y editor muestran odontología y sus campos admitidos, orden, obligatoriedad y opciones válidas. Vista previa muestra el formulario resultante.
- [x] Publicar crea una versión nueva. Retirar conserva acceso autorizado a versiones previas e impide usarla para capturas nuevas.
- [x] Verificar la capacidad efectiva para crear, actualizar y retirar en el corte de API. Documentar en C05 la diferencia con el texto de propietaria y mostrar el caso de asistente según su acceso verificado.

**Verificación enfocada.** Campos tipados, retiro, historial y permiso efectivo de cuenta. Aplicar comprobación común.\
**Recorrido manual.** Publicar una segunda versión, revisar la primera y comparar la navegación y acciones con el rol de asistente.\
**Archivos probables.** `design-prototype/index.html`, `design-prototype/app.js`, `design-prototype/clinical-specialty.js`, `design-prototype/clinical.css`, `tests/ui/clinical-prototype.test.mjs`.

**Evidencia.** Edge comprobó vista previa, publicación y retiro como asistente con escritura, y lectura sin edición. [Verificación de C05](evidence/C05/verification.md).

## T12 · Prototipar registros de especialidad

**Status:** Done\
**Dependencia:** T11.\
**Tamaño:** M.

Capturar un registro con su plantilla y mantener su versión al consultar o editar.

- [x] Elegir plantilla elegible y atención cuando el contrato la exige. El formulario valida campos por tipo y pertenencia de las referencias.
- [x] Detalle, edición e historia usan la versión fijada al capturar. Una plantilla actualizada o retirada deja íntegros los campos y valores previos.
- [x] Anular pide motivo. Los registros e historias se restringen por el permiso de su sección y por paciente.

**Verificación enfocada.** Captura y edición versionadas, validación tipada y revocación. Aplicar comprobación común.\
**Recorrido manual.** Abrir un registro antiguo tras publicar o retirar su plantilla y comparar campos con una captura nueva.\
**Archivos probables.** `design-prototype/clinical.js`, `design-prototype/clinical-specialty.js`, `design-prototype/clinical.css`, `tests/ui/clinical-prototype.test.mjs`.

**Evidencia.** Edge comparó la edición y la historia de un registro v1 con una captura nueva v2. El registro anterior conservó su versión tras el retiro y se denegó el acceso después de retirar el permiso. [Verificación de C05](evidence/C05/verification.md).

## C05 · Plantillas y registros

- [x] Publicar dos versiones y abrir un registro vinculado a la primera.
- [x] Revisar la decisión de capacidad de edición de plantilla y la vista de asistente con el permiso correspondiente.
- [x] Registrar pruebas, recorrido y revisión del usuario.

**Estado de revisión.** El usuario aprobó C05 el 18 de noviembre de 2026 y autorizó continuar.

## T13 · Prototipar el odontograma

**Status:** Done\
**Dependencia:** C05.\
**Tamaño:** M.

Consultar y registrar hallazgos por pieza con selección accesible.

- [x] Mostrar denticiones permanente y temporal, piezas FDI válidas y estado con texto, forma y color. Ofrecer lista equivalente y selección con teclado.
- [x] El detalle mantiene pieza y superficie. Alta y edición validan los tipos admitidos y muestran fecha, nota y estado según contrato.
- [x] Resolver y anular por error son acciones distintas y conservan historia. Retroceder conserva selección y foco cuando procede.

**Verificación enfocada.** Piezas válidas, selección, superficie, resolución y filtro por permiso. Aplicar comprobación común.\
**Recorrido manual.** Seleccionar con teclado una pieza de cada dentición, abrir su detalle y resolver un hallazgo.\
**Evidencia.** [C06](evidence/C06/verification.md).

## T14 · Prototipar actuaciones odontológicas

**Status:** Done\
**Dependencia:** T13.\
**Tamaño:** S.

Registrar las actuaciones del hallazgo y su historia desde el detalle de la pieza.

- [x] Lista, detalle y alta/edición muestran tipo y estado prevista o realizada. Realizada exige fecha y cada actuación pertenece al hallazgo abierto.
- [x] Anular pide motivo y conserva versiones. Editar la actuación mantiene su relación.
- [x] Completar una actuación mantiene el estado del hallazgo salvo que el usuario lo resuelva explícitamente.

**Verificación enfocada.** Fecha requerida, relación hallazgo/actuación, anulación e historia. Aplicar comprobación común.\
**Recorrido manual.** Pasar una actuación de prevista a realizada, comprobar fecha, volver a la pieza y consultar la versión anterior.\
**Evidencia.** [C06](evidence/C06/verification.md).

## C06 · Odontología

- [x] Seleccionar piezas de ambas denticiones por teclado y usar la lista equivalente.
- [x] Resolver un hallazgo y documentar una actuación con fecha. Comprobar detalle e historia.
- [x] Registrar las pruebas y el recorrido en la [verificación de C06](evidence/C06/verification.md).
- [x] El usuario aprobó C06 el 18 de noviembre de 2026.

## T15 · Prototipar series individuales

**Status:** Done\
**Dependencia:** C06.\
**Tamaño:** M.

Añadir la consulta online de series junto a las mediciones locales ya disponibles.

- [x] Selector por tipo, gráfico y tabla muestran valor, unidad, toma y procedencia. Presión arterial presenta los componentes según disponibilidad.
- [x] Una corrección cambia el punto vigente de la misma toma. El orden de los puntos sigue la fecha de toma, con valores ausentes representados de forma explícita.
- [x] Carga, error o falta de red afectan la consulta de la serie. Las tomas locales autorizadas siguen accesibles desde Mediciones.

**Verificación enfocada.** Orden, corrección sin duplicado, componentes de presión y falta de conexión. Aplicar comprobación común.\
**Recorrido manual.** Abrir la serie, corregir una toma, volver al gráfico y pasar a un escenario sin red.\
**Evidencia.** [C07](evidence/C07/verification.md).

## T16 · Prototipar crecimiento individual

**Status:** Done\
**Dependencia:** T15.\
**Tamaño:** M.

Añadir la consulta online de crecimiento con la cobertura exacta de los datos ficticios.

- [x] Mostrar los cuatro indicadores del esquema y, cuando estén disponibles, fecha, edad, valor, unidad, versión de referencia y puntuación z. Mantener tabla accesible junto al gráfico.
- [x] Mostrar el límite recibido por punto o indicador. Los casos sin datos, sin referencia y sin conexión tienen estados propios. No extrapolar ni añadir percentiles o bandas ausentes del esquema.
- [x] Un cambio de toma o nacimiento se refleja al consultar de nuevo con la respuesta correspondiente. Usar el permiso de Mediciones para abrir la vista.

**Verificación enfocada.** Cuatro indicadores, versión, límite, acceso y consulta posterior a una corrección. Aplicar comprobación común.\
**Recorrido manual.** Probar un caso con referencia y otro con límite, cambiar de indicador y comprobar el estado sin conexión.\
**Evidencia.** [C07](evidence/C07/verification.md).

## C07 · Mediciones, series y crecimiento

- [x] Confirmar la concordancia de gráfico y tabla, una toma corregida y un indicador con límite de referencia.
- [x] Probar falta de red y acceso retirado. Comprobar el regreso a Mediciones y sus tomas locales autorizadas.
- [x] Registrar las pruebas y el recorrido en la [verificación de C07](evidence/C07/verification.md).
- [x] El usuario aprobó C07 el 18 de noviembre de 2026.

## T17 · Verificar recuperación clínica transversal

**Status:** Done\
**Dependencia:** C07.\
**Tamaño:** M.

Conectar y comprobar los recorridos de intervención de Etapa 3, historial y salida del contexto clínico.

- [x] Una operación con resultado desconocido permite comprobar o reintentar la misma intención. Un conflicto muestra propuesta y estado compartido cuando el usuario tiene permiso.
- [x] Revocar acceso oculta datos, referencias y conteos de la sección incluso si el detalle o Por revisar estaban abiertos. Conserva la intención para una eventual revisión autorizada.
- [x] Comprobar ausencia de contenido clínico en búsqueda global, Hub, comunicaciones, indicadores y diagnóstico. Las acciones clínicas respetan la protección de formularios con cambios.

**Verificación enfocada.** Escenarios de respuesta perdida, conflicto, revocación en ruta abierta y límites de privacidad. Aplicar comprobación común.\
**Recorrido manual.** Conservar un borrador ante un error, revisar una propuesta autorizada y volver tras cambiar a un rol sin acceso.\
**Evidencia.** [C08](evidence/C08/verification.md).

## T18 · Cerrar el catálogo con evidencia

**Status:** Done\
**Dependencia:** T17.\
**Tamaño:** M.

Entregar el índice completo y registrar la revisión de las pantallas nuevas y anteriores.

- [x] El catálogo enlaza ejemplos válidos para todos los recorridos y permite llegar a estados alternativos mediante controles de escenario. El README describe entradas, estados y límites.
- [x] Revisar las 83 rutas previas y los nuevos recorridos según el inventario. Registrar navegador, tamaños, teclado, foco, zoom y el alcance de la comprobación de accesibilidad. La prueba con lector de pantalla real queda pendiente.
- [x] Corregir desbordamientos encontrados durante la revisión y entregar los resultados por bloque para la aceptación visual de C08.

**Verificación enfocada.** Rutas únicas y representativas, escenas esperadas, regresiones y sintaxis de scripts. Aplicar comprobación común.\
**Recorrido manual.** Recorrer desde el índice al menos un ejemplo de cada bloque y cada variante transversal, con los tamaños y controles del plan.\
**Archivos probables.** `design-prototype/app.js`, `design-prototype/README.md`, `tests/ui/clinical-prototype.test.mjs`, `evidence/C08/verification.md`.

## C08 · Catálogo y verificación final

- [x] Validar catálogo y regresiones. Registrar los recorridos, tamaños, teclado, foco, zoom, árbol de accesibilidad y el límite de la prueba con lector de pantalla.
- [x] Registrar las pruebas y la verificación técnica en la [evidencia de C08](evidence/C08/verification.md).
- [ ] Registrar la aceptación visual del usuario.

