# Nightingale · Prototipo de diseño

Prototipo independiente de la aplicación de escritorio y del recorrido del paciente. Contiene **173 rutas de ejemplo en 14 áreas**. Los editores y detalles también admiten los registros creados durante la visita. No modifica la aplicación Tauri.

Abre [Ver todas las pantallas](index.html#/pantallas) para buscar por nombre o por área. **Probar un escenario** permite revisar carga, datos aún no descargados, errores de lectura o guardado, conflictos, resultados por comprobar, permisos y conexión. Al volver desde una pantalla, el catálogo conserva la búsqueda y devuelve el foco a su enlace.

La ampliación clínica se registra en [P-20261117-02](../tasks/P-20261117-02-clinical-design-prototype/plan.md), con su [evidencia y límites](../tasks/P-20261117-02-clinical-design-prototype/evidence/verification.md). Las capturas de `previews/` y la hoja [ampliacion-contact-sheet.png](previews/ampliacion-contact-sheet.png) documentan el alcance anterior; no representan estas pantallas clínicas.

Ampliación [P-20261111-01](../tasks/P-20261111-01-prototype-completion/plan.md): **T01–T21 terminadas; C01–C07 aprobadas por el usuario; C08 y C09 pendientes de su revisión.** La carga de una ruta no acredita que su recorrido esté terminado; los recorridos se verifican por bloque en la evidencia enlazada.

## Etapa 3 · Ficha, permisos y medicación declarada

La ficha agrupa las secciones en **Datos de referencia** y **Atención y seguimiento**. En [Medicación declarada](index.html#/paciente/p1/clinica/medicacion) puedes registrar lo informado por el paciente, una persona cuidadora, otro profesional o un documento. El periodo admite fechas parciales. Desde el detalle puedes editar, marcar como revisado, consultar versiones y anular por error con un motivo. El filtro de búsqueda se conserva al volver al listado.

La propietaria puede editar los doce permisos de ejemplo desde [Configuración → Permisos clínicos](index.html#/configuracion/permisos-clinicos) con conexión simulada. La asistente puede consultar sus niveles efectivos y probar su acceso desde la ficha de un paciente. [Plan de Etapa 3](../tasks/P-20261118-02-clinical-stage-3-prototype/plan.md).

En [Planes de cuidados](index.html#/paciente/p1/clinica/cuidados) puedes crear un plan preventivo sin condición, editarlo, suspenderlo, reactivarlo, cerrarlo o cancelarlo. Cada plan tiene objetivos narrativos o medibles. Desde el objetivo puedes registrar su evaluación y consultar versiones. El cierre y la cancelación fijan el estado del plan. La anulación por error retira el registro de la lista habitual y conserva sus versiones.

Dentro de **Seguimiento del plan** puedes asignar [acciones](index.html#/paciente/p1/clinica/cuidados/care-1/acciones), vincularlas a un objetivo del mismo plan al crearlas y marcar su finalización. Las [revisiones](index.html#/paciente/p1/clinica/cuidados/care-1/revisiones) guardan el resumen, los hallazgos comunicados y la próxima revisión si se conoce. Completar una acción o registrar una revisión conserva el estado del plan y la evaluación de sus objetivos.

En [Informes diagnósticos](index.html#/paciente/p1/clinica/informes) puedes registrar el tipo, la fuente y las fechas del informe, además de resultados numéricos y textuales. Al [corregir un informe](index.html#/paciente/p1/clinica/informes/report-1/corregir), revisa qué resultados conservar, editar, omitir o añadir. El informe y sus resultados cambian juntos. En [Adjuntos privados](index.html#/paciente/p1/clinica/informes/report-2/adjuntos) puedes guardar un archivo de ejemplo, vincularlo y abrirlo o descargarlo con permiso vigente y conexión simulada. Los escenarios de tamaño o huella discrepante permiten revisar el rechazo sin cargar archivos propios.

En [Configuración → Plantillas de especialidad](index.html#/configuracion/plantillas-especialidad) puedes definir campos de Odontología, consultar la vista previa, publicar versiones y retirar una plantilla. En [Registros de especialidad](index.html#/paciente/p1/clinica/especialidad), cada captura conserva la versión de la plantilla que usó. Al retirar una plantilla desaparece de las capturas nuevas y sus registros anteriores siguen disponibles para quien tenga permiso.

En el [Odontograma](index.html#/paciente/p1/clinica/odontologia) puedes seleccionar piezas de las denticiones permanente y temporal en el esquema FDI o en la lista equivalente. Cada pieza reúne sus hallazgos y superficies. Una actuación nueva queda prevista. Al registrarla como realizada, debes indicar su fecha. Para resolver el hallazgo, usa su propia acción. El hallazgo y la actuación conservan sus versiones.

En Mediciones, **Tomas locales** reúne los registros disponibles en el equipo. [Series](index.html#/paciente/p1/clinica/mediciones/series/weight) muestra el gráfico, la tabla y la versión de cada toma. La presión arterial distingue sistólica y diastólica, incluso cuando solo se registró un componente. **Probar un escenario** permite cambiar el estado de la consulta en línea y volver a las tomas locales.

[Crecimiento de Mateo Silva](index.html#/paciente/p13/clinica/mediciones/crecimiento/weight_for_age) incluye tomas de peso con puntuación z y una edad fuera de la cobertura de la referencia de ejemplo. [Crecimiento de Ana María Rodríguez](index.html#/paciente/p1/clinica/mediciones/crecimiento/weight_for_age) muestra tomas de peso con el motivo por el que falta una referencia. Los otros tres indicadores tienen su propio estado sin datos en este corte. Series y Crecimiento usan el permiso de Mediciones.

## Registro clínico · 2026-11-17

Desde la ficha de un paciente, abre **Registro clínico**. Ana María Rodríguez tiene ejemplos de todas las secciones; Gabriel Rivas permite revisar el estado sin registros. La ficha administrativa conserva sus citas, contactos y responsables. El detalle de una cita distingue **Marcar cita atendida** de **Registrar atención clínica**.

| Vista | Ruta después de `index.html#` |
|---|---|
| Resumen clínico | `/paciente/p1/clinica/resumen` |
| Perfil clínico | `/paciente/p1/clinica/perfil` |
| Condiciones y revisión | `/paciente/p1/clinica/condiciones` |
| Alergias e intolerancias y revisión | `/paciente/p1/clinica/alergias` |
| Atenciones | `/paciente/p1/clinica/atenciones` |
| Notas | `/paciente/p1/clinica/notas` |
| Antecedentes | `/paciente/p1/clinica/antecedentes` |
| Mediciones y series | `/paciente/p1/clinica/mediciones` |
| Vacunas | `/paciente/p1/clinica/vacunas` |
| Historial integrado | `/paciente/p1/clinica/historial` |
| Permisos de la asistente | `/configuracion/permisos-clinicos` |

Las listas permiten buscar y consultar anulados. Cada registro tiene detalle, editor y versiones; la anulación por error exige confirmación y conserva la historia. Las condiciones y alergias distinguen sin registrar, no preguntado, desconocido, ninguna conocida y con registros. Las fechas parciales mantienen su precisión.

Las atenciones pueden existir sin cita; las notas no crean atenciones ni diagnósticos. Las mediciones incluyen peso, temperatura, saturación, frecuencia cardíaca y presión arterial, con unidades y fecha de toma. Corregir conserva el ID de la toma y su valor anterior en versiones. Una vacuna administrada aquí exige una atención válida del mismo paciente; las vacunas declaradas no afirman administración actual.

**Probar un escenario** permite cambiar la cobertura, carga, error de lectura o guardado, acceso retirado, resultado desconocido y conflicto clínico. Para simular permisos, guarda como dueña en **Configuración → Permisos clínicos** y cambia a la vista de asistente. Cada sección distingue sin acceso, solo lectura y edición. Cambiar permisos e historias completas requiere conexión simulada; la edición local permitida funciona en el escenario sin conexión.

Las propuestas en conflicto aparecen en contexto y en **Por revisar**, solo con permiso para esa sección. El resultado desconocido conserva una intención única y ofrece comprobarla antes de repetir. Salir de un formulario con cambios permite seguir editando sin perder el texto.

Cuando el escenario simula un fallo al guardar, **Volver a intentar** envía los mismos campos desde el editor. Si hay un conflicto, **Comparar propuesta** muestra la edición conservada junto al registro vigente. Al retirar un permiso, la ficha, el historial y Por revisar dejan de mostrar los datos, enlaces y conteos correspondientes.

Los registros clínicos se guardan solo en memoria. Recargar restablece los ejemplos. No hay API, persistencia SQLite, consultas remotas, cifrado ni permisos reales. No se activa el consumo clínico del producto. Las historias compartidas y su consulta online son simuladas. Hub, búsqueda global administrativa, mensajes e indicadores no muestran contenido clínico.

Los archivos `clinical.js` y `clinical.css` amplían los archivos compartidos originales. No requieren instalar paquetes. La revisión usa controles HTML nativos, documentados en [dialog](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog), [datetime-local](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/datetime-local) y [aria-current](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-current).

## Abrir

Abre `index.html` en un navegador. Los archivos, las fuentes Montserrat/Mulish y los iconos Phosphor son locales: el prototipo no necesita paquetes ni conexión a servicios.

También puedes servir solo esta carpeta desde la raíz del repositorio:

```powershell
python -m http.server 8766 --bind 127.0.0.1 --directory design-prototype
```

Después abre `http://127.0.0.1:8766/`. Detén el servidor con Ctrl+C cuando termines. Este comando requiere Python disponible en PATH. La revisión C02 utilizó un servidor temporal de archivos con Node local; no añade archivos ni dependencias al prototipo.

El enlace **Ver todas las pantallas**, al pie, abre el índice. Para empezar por él, usa `index.html#/pantallas`. La fecha del ejemplo es el jueves 22 de octubre de 2026, en Caracas.

## Iteración de diseño · 2026-11-11

Por petición del usuario, Semana muestra separadores cada hora y mantiene la escala de 96 px/hora y las duraciones reales. Al abrir una cita aparece un modal sobre la pantalla de origen; cierra con el botón, Escape o clic fuera y conserva búsqueda, foco y desplazamiento. Reprogramación, confirmación y cancelación siguen disponibles según estado y permiso.

**Colores propuestos**, al pie, explica la propuesta pendiente de revisión: azul para Programada, verde para Confirmada/Entregado, ámbar para Ausencia/datos por completar/solicitudes por revisar, rosa tenue para Cancelada, neutros para Atendida y datos habituales. Cada estado mantiene su rótulo. La propuesta usa los mismos roles en etiquetas, calendario y modal; no cambia aún la paleta aprobada en DESIGN.md. Las fichas completas quedan neutras para destacar las que necesitan trabajo.

[Capturas, comprobaciones y límites de esta iteración](../tasks/P-20261111-01-prototype-completion/evidence/design-iteration/verification.md). Esta evidencia sustituye la presentación del detalle lateral de las capturas anteriores; no cierra las tareas pendientes ni acredita correcciones de los otros hallazgos de revisión.

La revisión de tipografía e identidad añade nombres y horarios con más peso, datos de apoyo en gris legible e iconos Phosphor junto a etiquetas de tabla y detalle. Las iniciales usan seis fondos suaves, estables por identificador de persona: no cambian al filtrar, editar el nombre o recargar. Esos colores ayudan a reconocer personas y pueden repetirse; los estados de cita mantienen su propia paleta y rótulos. No se añade persistencia ni un campo de base de datos. [Evidencia de tipografía e identidad](../tasks/P-20261111-01-prototype-completion/evidence/typography-identity/verification.md).

## Recorridos

- Acceso: navegador externo, cuenta, autorización del equipo, preparación, acceso local, sesión vencida, revocación y servicio no disponible; todo mediante simulación.
- Agenda: Día, Semana y Lista de citas; fechas, búsqueda, filtros, carga de más filas y detalle con retorno al contexto anterior. Vacío conocido, filtro vacío y fecha sin cobertura tienen mensajes distintos.
- Citas: crear, comprobar un solapamiento, reprogramar, confirmar, registrar atención/ausencia y cancelar con confirmación.
- Pacientes: buscar, abrir ficha, registrar y editar. El alta distingue documento propio y menor sin documento, guarda borradores y conserva prefijos y ceros de documentos; el teléfono se valida como pareja código/número. El directorio separa contacto, próxima cita, actividad, completitud y estado. La ficha separa próximos encuentros e historial paginado, gestiona responsables (parentesco, función, vigencia, representación y actividad por separado) y permite inactivar sin cancelar citas. También se puede registrar un paciente o un responsable desde el editor de cita conservando sus campos.
- Solicitudes: revisar la petición junto a la cita actual y pasar al editor de horario; la solicitud se resuelve al guardar sin duplicar cambios.
- Lista de espera: añadir y editar entradas con preferencias, ofrecer horarios compatibles y asignar el intervalo con confirmación del personal; el orden no fija prioridad. Sin ofertas ni conversión: los pacientes no son leads.
- Comunicaciones: filtrar por estado, abrir el detalle con la cita relacionada y revisar el contacto cuando hay fallo o resultado desconocido; sin reenvío a ciegas, sin chat libre ni envíos reales.
- Indicadores: informe por periodos operables con unidades, numeradores/denominadores, actualización, definiciones, escala del gráfico y equivalente tabular; distinguen periodo en curso, sin datos y servicio no disponible.
- Por revisar: problemas derivados del estado real (conflicto, edición rechazada, conciliación pendiente, revocación por confirmar, acceso retirado) con decisión del usuario; las recuperaciones automáticas y los resultados por comprobar no crean avisos.
- Búsqueda y ayuda: Ctrl+K con resultados agrupados de pacientes y citas, búsqueda por hora/servicio/fecha y consulta restaurada al volver; ayuda breve por tarea con enlaces; diagnóstico aislado sin secretos.
- Configuración: cuenta, servicios, horarios y bloqueos, políticas de comunicación, personas e invitaciones, y dispositivos con revocación y reautorización.
- Patient Hub: consultar, confirmar, cancelar, solicitar cambio y revisar resultados; distinguen cita modificada, enlace vencido o revocado, resultado por comprobar y servicio no disponible. Las etapas de este recorrido son ejemplos independientes del escritorio; no simulan una integración entre servidores.

Los datos solo viven en memoria. Recargar la página restablece el ejemplo. El editor de cita protege cambios al salir mediante enlaces o Atrás y conserva los campos al registrar un paciente relacionado. Los formularios de configuración validan con errores propios que conservan los datos escritos; los cambios compartidos exigen conexión, rol de administración y, cuando corresponde, confirmación de sujeto y efecto.

**Probar un escenario** permite elegir funcionamiento normal, falta de conexión, servicio no disponible o conflicto, y comparar la vista de la dueña con la del asistente. Es un control del prototipo, fuera de la navegación del producto. La desconexión que permite trabajo local y los reintentos automáticos permanecen en silencio. El enlace «Por revisar» aparece solo con problemas pendientes —derivados del estado real del ejemplo— y cada problema también figura junto al dato afectado. Las variantes de profesionales son datos de revisión; no amplían el alcance de la primera versión ni prueban permisos reales.

El mismo control permite revisar los estados de lectura de Agenda, el permiso de edición de citas y la hora ficticia. El ejemplo usa un margen de ausencia de 15 minutos, conforme al valor inicial del contrato vigente; la ausencia siempre exige una acción del personal. Volver al escenario normal representa una aceptación conocida de los cambios locales del ejemplo: no llama a un servidor. Una cancelación local conserva la ocupación anterior hasta esa aceptación simulada.

## Capturas históricas

Cada ruta se añade después de `index.html#`. La lista completa y actualizada está en el [catálogo del prototipo](index.html#/pantallas).

| Pantalla | Ruta | Captura |
|---|---|---|
| Acceso | `/acceso` | [Ver](previews/acceso.png) |
| Acceso en el navegador | `/acceso/navegador` | C02 |
| Seleccionar consulta | `/acceso/cuentas` | C02 |
| Autorizar equipo | `/acceso/equipo` | C02 |
| Preparación inicial pendiente | `/acceso/preparando` | C02 |
| Acceso local permitido | `/acceso/local` | C02 |
| Sesión remota vencida | `/acceso/sesion-vencida` | C02 |
| Acceso revocado | `/acceso/denegado` | [C02](../tasks/P-20261111-01-prototype-completion/evidence/C02/T03-acceso-revocado.jpg) |
| Conexión necesaria | `/acceso/conexion` | C02 |
| Servicio de acceso no disponible | `/acceso/servicio` | C02 |
| Preparación | `/preparacion` | [Ver](previews/preparacion.png) |
| Resultado de preparación | `/preparacion/lista` | [C02](../tasks/P-20261111-01-prototype-completion/evidence/C02/T03-preparacion-lista.jpg) |
| Agenda del día | `/agenda` | [Ver](previews/agenda.png) |
| Agenda semanal | `/agenda/semana` | [Ver](previews/agenda-semana.png) |
| Lista de citas | `/citas` | [Ver](previews/citas.png) |
| Detalle de cita | `/cita/a1` | [Ver](previews/cita-a1.png) |
| Nueva cita | `/cita/nueva` | [Ver](previews/cita-nueva.png) |
| Reprogramar | `/cita/a1/reprogramar` | [Ver](previews/cita-a1-reprogramar.png) |
| Reprogramar 45 minutos | `/cita/a16/reprogramar` | [C02](../tasks/P-20261111-01-prototype-completion/evidence/C02/C02-reprogramar.jpg) |
| Cita atendida | `/cita/a10` | C02 |
| Cita cancelada | `/cita/a11` | C02 |
| Ausencia registrada | `/cita/a19` | C02 |
| Pacientes | `/pacientes` | [Ver](previews/pacientes.png) |
| Ficha del paciente | `/paciente/p1` | [Ver](previews/paciente-p1.png) |
| Ficha de menor con responsable | `/paciente/p9` | [C03](../tasks/P-20261111-01-prototype-completion/evidence/C03/T06-registro-menor.png) |
| Ficha incompleta · borrador | `/paciente/p10` | [C03](../tasks/P-20261111-01-prototype-completion/evidence/C03/T06-ficha-borrador.png) |
| Pacientes homónimos | `/paciente/p11` | C03 |
| Registrar paciente | `/pacientes/nuevo` | [Ver](previews/pacientes-nuevo.png) |
| Solicitudes | `/solicitudes` | [Ver](previews/solicitudes.png) |
| Revisar solicitud | `/solicitud/r1` | [Ver](previews/solicitud-r1.png) |
| Lista de espera | `/lista-espera` | [C05](../tasks/P-20261111-01-prototype-completion/evidence/C05/T12-espera.png) |
| Comunicaciones | `/comunicaciones` | [C06](../tasks/P-20261111-01-prototype-completion/evidence/C06/T13-comunicaciones.png) |
| Indicadores | `/indicadores` | [C06](../tasks/P-20261111-01-prototype-completion/evidence/C06/T14-indicadores.png) |
| Cuenta | `/configuracion/cuenta` | [Ver](previews/configuracion-cuenta.png) |
| Servicios | `/configuracion/servicios` | [Ver](previews/configuracion-servicios.png) |
| Horarios | `/configuracion/horarios` | [Ver](previews/configuracion-horarios.png) |
| Política de comunicaciones | `/configuracion/comunicaciones` | [C07](../tasks/P-20261111-01-prototype-completion/evidence/C07/T17-politica-comunicaciones.png) |
| Usuarios y permisos | `/configuracion/equipo` | [C07](../tasks/P-20261111-01-prototype-completion/evidence/C07/T15-equipo.png) |
| Dispositivos | `/configuracion/dispositivos` | [C07](../tasks/P-20261111-01-prototype-completion/evidence/C07/T16-dispositivos.png) |
| Por revisar | `/actividad` | [C08](../tasks/P-20261111-01-prototype-completion/evidence/C08/T18-por-revisar.png) |
| Conflicto de horario | `/conflicto/a3` | [Ver](previews/conflicto-a3.png) |
| Diagnóstico | `/diagnostico` | [Ver](previews/diagnostico.png) |
| Hub: cita | `/hub/cita` | [Ver](previews/hub-cita.png) |
| Hub: confirmación | `/hub/confirmada` | [Ver](previews/hub-confirmada.png) |
| Hub: cancelar | `/hub/cancelar` | [Ver](previews/hub-cancelar.png) |
| Hub: cancelada | `/hub/cancelada` | [Ver](previews/hub-cancelada.png) |
| Hub: pedir cambio | `/hub/cambiar` | [Ver](previews/hub-cambiar.png) |
| Hub: solicitud recibida | `/hub/solicitud` | [Ver](previews/hub-solicitud.png) |
| Hub: cita modificada | `/hub/cita-modificada` | [C08](../tasks/P-20261111-01-prototype-completion/evidence/C08/T20-hub-cita-modificada-320.png) |
| Hub: enlace vencido o revocado | `/hub/enlace-vencido` | [Ver](previews/hub-enlace-vencido.png) |
| Hub: resultado por comprobar | `/hub/no-disponible` | [Ver](previews/hub-no-disponible.png) |
| Hub: servicio no disponible | `/hub/servicio` | C08 |

## Criterios visuales

- Tema claro, Montserrat para encabezados y Mulish para lectura/controles, pesos 400/500/600, fondos fríos y azul para acciones y selección.
- Phosphor 2.1.10 regular, con trazados SVG locales y licencia; sin React en el navegador.
- Tablas y separadores finos, navegación compacta y detalle de cita en un modal con desplazamiento propio y fondo no interactivo.
- Texto oscuro explícito en etiquetas neutras. La confirmación combina verde oscuro con un rótulo; el color no lleva solo el significado.
- Fecha y horario anterior junto al nuevo durante la reprogramación. Las acciones que cambian la cita conservan una confirmación explícita cuando corresponde.
- Formularios con etiquetas permanentes, controles nativos, foco visible y reducción de movimiento.

La propuesta se basa en [DESIGN.md](../DESIGN.md), [DESIGN-RULES.md](../DESIGN-RULES.md), [Laws of UX](../.agents/laws-of-ux/SKILL.md) y la revisión del usuario de las referencias Attio/Linear. No copia marcas ni funciones de esos productos.

## Verificación y límites

La revisión histórica del 2026-10-22 comprobó las 34 rutas a 1280×720, 800×600 y 320×720, sin desbordamiento horizontal del documento. Las tablas y la semana pueden tener su propio desplazamiento horizontal. Se inspeccionaron visualmente Agenda, detalle, editor y Hub. `verification.json` conserva esa comprobación histórica; no acredita la ampliación. La ampliación se verifica por bloques en la evidencia C01–C08 del plan y se resume en `verification-2026-11-12.json` (52 rutas, cobertura del despachador, tamaños comprobados, límites y SHA-256 del código final).

La verificación de T01/T02 del 2026-11-11 se registra en el plan y su carpeta `evidence/C01/`: fuentes, rutas, variantes de rol, avisos, retorno y teclado. El usuario aprobó C01 y autorizó T03–T05.

[La verificación C02](../tasks/P-20261111-01-prototype-completion/evidence/C02/verification.md) registra acceso/preparación, Agenda y ciclo de cita. Las 48 rutas cargaron a 1280×800, 1024×768 y 800×600 sin desbordamiento horizontal del documento; esa prueba no verifica todas sus funciones. La semana usa 96 px/hora, días de al menos 160 px y desplazamiento propio. Hay recorridos de creación, reprogramación con duración conservada, responsables, permisos, terminales, conflicto y cambios sin guardar. El usuario aprobó C02 el 2026-11-11.

[La verificación T06](../tasks/P-20261111-01-prototype-completion/evidence/C03/T06-checks.json) registra el directorio y el registro de pacientes: alta de adulto y de menor, borrador con requisitos, pareja telefónica, prefijos y ceros, homónimos, búsqueda vacía local, conflicto de completitud y edición que completa una ficha. El catálogo pasa a 51 rutas con las fichas de ejemplo p9–p11.

[La verificación T07](../tasks/P-20261111-01-prototype-completion/evidence/C03/T07-checks.json) registra la ficha y los responsables: datos de vínculo separados, bloqueo de completitud al inactivar el único responsable vigente, alta desde ficha y desde cita, historial paginado e inactivación de ficha sin cancelar citas.

[La verificación T08](../tasks/P-20261111-01-prototype-completion/evidence/C04/T08-checks.json) registra la cuenta: datos compartidos con dirección hasta ciudad/estado, preferencias locales separadas, solo lectura para la asistente, bloqueo sin conexión y preservación del lugar de las citas históricas.

[La verificación T09](../tasks/P-20261111-01-prototype-completion/evidence/C04/T09-checks.json) registra el catálogo y la oferta: duración base separada del ajuste, activación por niveles con confirmación, límites de dueña y conexión, y citas existentes que conservan servicio y duración.

[La verificación T10](../tasks/P-20261111-01-prototype-completion/evidence/C04/T10-checks.json) registra horarios y bloqueos: reglas con vigencia y tramos, excepciones de cierre/reemplazo, bloqueos con alcance, rechazo de cambios que cruzan citas con lista de afectados, asistente sin motivos globales y Agenda/Semana/Nueva cita sobre ventanas dinámicas.

[La verificación T11](../tasks/P-20261111-01-prototype-completion/evidence/C05/T11-checks.json) registra solicitudes: petición y cita vigente juntas, antigüedad relativa, estados de resuelta/desactualizada/conciliación pendiente, y resolución al guardar el nuevo horario sin duplicar cambios. [La verificación C05](../tasks/P-20261111-01-prototype-completion/evidence/C05/verification.md) registra además la lista de espera revisada por el usuario: sin ofertas, con alta/edición de entradas y asignación directa confirmada por el personal.

[La verificación C06](../tasks/P-20261111-01-prototype-completion/evidence/C06/verification.md) registra comunicaciones (filtros, detalle con cita relacionada, fallo y resultado desconocido sin reenvío ciego, revisión de contacto con retorno) e indicadores (periodos operables, unidades y definiciones, escala y equivalente tabular, estados distintos). [La verificación C07](../tasks/P-20261111-01-prototype-completion/evidence/C07/verification.md) registra equipo e invitaciones, dispositivos con revocación y reautorización, y políticas de comunicación por propósito. [La verificación C08](../tasks/P-20261111-01-prototype-completion/evidence/C08/verification.md) registra el centro Por revisar derivado del estado real, la búsqueda agrupada de pacientes y citas con Ctrl+K, la ayuda por tarea y las nuevas pantallas del Hub (cita modificada, resultado por comprobar separado del servicio no disponible), incluido 320 px.

Se probaron creación, solapamiento con conservación del formulario, reprogramación, aviso de cambios sin guardar, cancelación, búsqueda/registro de pacientes, petición del Hub y escenarios de desconexión/conflicto. Las pruebas verifican el prototipo, no la arquitectura distribuida. No se afirma conformidad completa de accesibilidad; faltan revisión con lector de pantalla y pruebas con usuarios reales.

La [verificación final de Etapa 3](../tasks/P-20261118-02-clinical-stage-3-prototype/evidence/C08/verification.md) registra la carga de las 173 rutas a tres tamaños y con zoom de Edge al 200 %. Incluye recorridos de teclado, recuperación y acceso revocado. Quedan pendientes la revisión visual del usuario y una prueba con lector de pantalla real.

No hay autenticación, SQLite, sincronización, WhatsApp ni servicios externos. No se introducen datos reales. La muestra aplica las bases de identificación, permisos y duración descritas en el contrato vigente, sin acreditar su aplicación en el producto. Incluye citas de 15/30/45/60 minutos. Las políticas pendientes, como la prioridad de espera o los plazos de cancelación, aparecen como ejemplos de revisión.

Referencias de los controles nativos: [diálogo modal](https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/showModal), [campo de fecha](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/date), [fuentes variables](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@font-face/font-weight#setting_a_range_for_a_variable_font), [foco](https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/focus) y [fondo no interactivo del menú](https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/inert). Montserrat y Mulish conservan origen y licencia en `assets/fonts-LICENSE.txt`; [Phosphor 2.1.10](https://github.com/phosphor-icons/react/tree/v2.1.10) en `assets/icons-LICENSE.txt`. Los recursos de Inter se conservan como antecedentes y no se cargan.

Referencias C02: [columnas CSS Grid](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/grid-template-columns), [posición sticky](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/position#sticky_positioning), [scrollTop](https://developer.mozilla.org/en-US/docs/Web/API/Element/scrollTop), [replaceState](https://developer.mozilla.org/en-US/docs/Web/API/History/replaceState) y [hashchange](https://developer.mozilla.org/en-US/docs/Web/API/Window/hashchange_event). `replaceState` permite conservar la ruta del borrador sin provocar un segundo `hashchange`.

## Iteración de controles y calendario — 2026-11-12

Desplegables compartidos con chevrón, lista separada y hover/foco; modal de cita con fecha/hora y acciones como prioridad; calendario de selección de fecha; definición de horarios por días, vigencia y tramos con duración. Se conservan los controles nativos, los valores de los formularios y las reglas de las citas. [Recorrido, capturas, fuentes y límites](../tasks/P-20261111-01-prototype-completion/evidence/controls-calendar/verification.md). La paleta sigue pendiente de revisión del usuario.

## Reglas tipográficas — 2026-11-12

La petición de 45–75 caracteres por línea, escala de tamaños de 4px e interlineado según función queda registrada en DESIGN.md y DESIGN-RULES.md y aplicada al prototipo. Los párrafos usan 58ch tras medir el texto de Mulish; móvil y superficies estrechas permiten líneas más cortas. [Medidas y revisión visual](../tasks/P-20261111-01-prototype-completion/evidence/type-rhythm/verification.md).
