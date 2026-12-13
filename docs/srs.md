# Especificación de Requisitos de Software (SRS): Nightingale

> **Patient Hub, alcance del 2026-11-14:** la especificación del proyecto se reúne en [patient-hub-docs/](../patient-hub-docs/README.md). Su [plan maestro](../patient-hub-docs/Master-Plan.md) añade las presentaciones públicas de médicos y centros desde la primera versión, conserva consulta, confirmación, cancelación y solicitud de reprogramación y asigna todo su servidor a Nightingale API. Las restricciones anteriores de este documento sobre esa presentación pública y el servidor propio del Hub quedan sustituidas para el Hub; no se amplía por ello la gestión interna del escritorio ni se permite al paciente reservar o marcar ausencia.

> **Registro clínico y vademecum, alcance del 2026-11-22:** la [especificación de escritorio para API v1.3](specifications/desktop-api-v1.3.md) incorpora las Etapas clínicas 1–3 con permisos por sección y operación local para los estados sincronizables. Añade el vademecum venezolano global como consulta autenticada, online y de solo lectura, sin paciente, permiso clínico, almacenamiento offline o sincronización. Mantiene fuera diagnósticos o decisiones automatizadas, prescripción, extracción automática e integración con laboratorios; consultar una monografía no genera esos efectos. Esta alineación no declara Etapa 3 o vademecum implementados en el escritorio.

> Documento centrado en la visión, el alcance y las funciones esperadas del producto. Las decisiones técnicas y de implementación quedan fuera de esta versión.

## 1. Identificación del producto

**Nombre del producto:** Nightingale  
**Descripción:** Aplicación para que médicos y especialistas independientes gestionen citas médicas, se comuniquen con sus pacientes y reduzcan el ausentismo.\
**Versión del documento:** 0.5\
**Fecha:** 21/10/2026

**Revisión documental del 2026-10-23:** permisos vigentes al aceptar, solicitudes separadas de la cita y ofertas con asignación por personal. El usuario aprueba estos dos últimos criterios y podrá revisarlos antes o durante la implementación. Se conservan las rutas del escritorio.

El segmento inicial incluye al profesional y a sus asistentes autorizados. La gestión de clínicas con varios médicos o sedes queda para una evolución posterior, conforme al plan maestro §4.1.

La [decisión de tres proyectos y API transaccional](decisions/transactional-sync-three-projects.md) del 2026-10-21 separa Nightingale (escritorio), Nightingale Patient Hub y Nightingale API. Conserva la operación local y sustituye el acceso directo a la base cloud por aceptación remota mediante API. No declara funciones implementadas.

## 2. Problema que queremos resolver

Las clínicas y los especialistas gestionan buena parte de sus citas mediante procesos manuales y canales separados. Esto dificulta mantener actualizada la agenda, confirmar la asistencia de los pacientes y ocupar a tiempo los horarios liberados por cancelaciones.

El problema afecta principalmente a:

- **Personal administrativo:** dedica tiempo a registrar cambios, enviar recordatorios y contactar pacientes manualmente.
- **Personal médico:** pierde capacidad de atención cuando una cita queda vacía o la agenda no refleja la disponibilidad real.
- **Pacientes:** pueden olvidar sus citas, recibir información incompleta o tener dificultades para confirmar, cancelar o reprogramar.

Cuando el problema no se resuelve, se producen ausencias sin aviso, consultorios vacíos, pacientes perdidos, retrasos, trabajo administrativo repetitivo y una experiencia deficiente para todas las partes.

## 3. Visión del producto

Nightingale será un producto confiable y sencillo que realizará el trabajo tedioso relacionado con la gestión de citas. Permitirá que el personal administrativo y médico dedique más tiempo a la atención humana de los pacientes.

El producto centralizará las citas, los datos básicos de los pacientes, los cambios de estado y las comunicaciones asociadas. Su Patient Hub permitirá que el paciente consulte y gestione su propia cita mediante una experiencia sencilla, sin necesidad de entrar al panel interno de la clínica ni instalar una aplicación.

Las clínicas y los especialistas tendrán mayor seguridad sobre la disponibilidad de sus agendas, la intención de asistencia de sus pacientes y la posibilidad de recuperar horarios cancelados.

**Propuesta de valor:** Nightingale ayuda a clínicas y especialistas a gestionar sus citas de forma confiable, disminuir ausencias y recuperar horarios disponibles mediante un motor de agenda, un Patient Hub y recordatorios automatizados.

## 4. Objetivos del producto

1. Centralizar la creación y gestión de citas médicas.
2. Facilitar que los pacientes consulten, confirmen, cancelen o soliciten la reprogramación de sus citas.
3. Reducir las ausencias mediante recordatorios y seguimiento de citas sin confirmar.
4. Recuperar horarios cancelados mediante una lista de espera.
5. Mostrar indicadores básicos sobre citas, confirmaciones, cancelaciones, asistencia y ausencias.

El registro clínico de las Etapas 1–3 forma parte del objetivo aprobado, incluida la analítica individual con límites explícitos; la prescripción y la gestión de récipes podrán evaluarse en versiones posteriores.

## 5. Usuarios y participantes

| Usuario o participante | Necesidad principal | Acciones esperadas |
|---|---|---|
| Paciente | Recordar y gestionar su cita fácilmente | Consultar los datos de su cita, confirmar, cancelar o solicitar una reprogramación desde el Patient Hub |
| Recepcionista o personal administrativo | Mantener la agenda actualizada y reducir el trabajo manual | Registrar citas, modificar estados, reprogramar, cancelar, enviar o supervisar recordatorios y gestionar la lista de espera |
| Médico o especialista | Conocer su agenda y la situación de sus pacientes citados | Consultar citas y pacientes programados, además de revisar su estado de asistencia |
| Administrador del servicio | Supervisar la operación | Consultar indicadores, configurar reglas operativas y administrar los accesos del personal |

## 6. Alcance del producto

Las listas de este documento definen el alcance esperado; no indican funciones implementadas. Los planes de `tasks/` registran el trabajo y sus comprobaciones. La base de desarrollo actual se limita al escritorio; los servicios web tendrán planes posteriores.

### 6.1 Funciones incluidas en la primera versión

- Registro y administración de los datos básicos de pacientes.
- Registro clínico de las Etapas 1–3 con permisos independientes por sección: datos de referencia, atenciones, notas, mediciones, vacunas, antecedentes, medicación declarada, cuidados, informes/resultados, especialidades y odontología.
- Adjuntos clínicos privados y analítica individual de series y crecimiento como consultas online autorizadas.
- Consulta online del vademecum venezolano global para personal autorizado, con avisos, fuentes, procedencia y revisión visibles; sin almacenamiento offline ni efectos clínicos automáticos.
- Consulta del profesional, su especialidad, servicios y horarios previamente configurados.
- Creación, consulta, confirmación, cancelación y reprogramación de citas.
- Control de disponibilidad y prevención de conflictos de horario.
- Recordatorios y notificaciones automáticas mediante WhatsApp.
- Patient Hub básico accesible desde un enlace seguro para gestionar citas existentes.
- Lista de espera y recuperación de horarios cancelados.
- Registro de asistencia y ausencias.
- Panel de indicadores básicos.

### 6.2 Funciones no incluidas en la primera versión

- Administración avanzada de múltiples clínicas, sedes o redes hospitalarias.
- Autogestión completa de médicos y de la estructura organizativa de la clínica.
- Diagnósticos o recomendaciones médicas automatizadas.
- Check-In y gestión de filas presenciales.
- Pagos, seguros y autorizaciones.
- Integraciones con sistemas clínicos o administrativos existentes, salvo el canal de mensajería necesario para los recordatorios.
- Predicción de ausencias mediante inteligencia artificial.
- Gestión de récipes o prescripciones médicas.

## 7. Funcionamiento esperado

### 7.1 Para la clínica o el especialista

El personal autorizado podrá registrar una cita asociando al paciente con un médico o especialista, un servicio, una fecha y un horario disponible. Podrá consultar la agenda, cambiar la cita, reprogramarla o cancelarla cuando sea necesario.

El escritorio permitirá consultar la agenda almacenada de hoy y mañana y realizar cambios locales permitidos sin Internet. Los cambios se conservarán al cerrar y reabrir la aplicación y se compartirán cuando vuelva la conexión. La disponibilidad local no garantiza conocer los cambios de otros equipos que todavía no se recibieron.

Antes de la consulta, Nightingale enviará los recordatorios definidos por el servicio y actualizará la cita según la respuesta del paciente. El personal podrá identificar las citas confirmadas, canceladas y pendientes de respuesta, así como registrar si el paciente asistió o se ausentó.

### 7.2 Para el paciente

El paciente no utilizará el panel interno del sistema. Recibirá una notificación por WhatsApp con la información administrativa necesaria y un acceso seguro al Patient Hub.

Desde ese acceso podrá:

- Consultar la fecha, hora, especialista, servicio y lugar de la cita.
- Confirmar su asistencia.
- Cancelar la cita.
- Solicitar una reprogramación para que el profesional o su asistente la revise.
- Consultar el estado actualizado de su cita.

El escritorio también consultará el servicio del Patient Hub para sus acciones y solicitudes; no mantendrá otra autoridad sobre ellas. Sin conexión podrá mostrar la última información recibida, con su antigüedad, sin afirmar que una acción remota se completó. El resto de las funciones locales continuará disponible.

El paciente no tendrá que instalar una aplicación. El acceso inicial será mediante un enlace seguro asociado con una cita existente, con vencimiento y revocación. La duración y la verificación adicional del enlace quedan pendientes. El Patient Hub no permitirá crear citas nuevas, consultar la agenda general ni reservar otro horario. Una solicitud de reprogramación no modificará la cita hasta que el personal la revise y defina el cambio, conforme al plan maestro §17.

### 7.3 Ante una cancelación o posible ausencia

Cuando un paciente cancele, el horario volverá a estar disponible. Nightingale identificará a los pacientes compatibles que estén en lista de espera y les ofrecerá la posibilidad de ocuparlo.

Si un paciente no responde a los recordatorios dentro del tiempo establecido, la cita aparecerá como pendiente de confirmación y el personal administrativo recibirá una alerta para decidir si realiza seguimiento.

La ausencia no se registrará de forma automática por falta de respuesta: deberá confirmarse después de la hora prevista de la cita.

## 8. Requisitos funcionales principales

| ID | El sistema deberá... | Prioridad |
|---|---|---|
| RF-01 | Permitir al personal autorizado registrar una cita para un paciente en un horario disponible. | Alta |
| RF-02 | Permitir consultar la agenda por fecha, médico o especialista, servicio y estado de la cita. | Alta |
| RF-03 | Impedir que un mismo horario o recurso sea reservado simultáneamente por más de una cita. | Alta |
| RF-04 | Permitir confirmar, cancelar y reprogramar una cita, conservando un registro de sus cambios. | Alta |
| RF-05 | Enviar recordatorios de cita al paciente y registrar si fueron enviados, entregados y respondidos. | Alta |
| RF-06 | Proporcionar al paciente un acceso seguro al Patient Hub para consultar y gestionar únicamente sus propias citas. | Alta |
| RF-07 | Identificar las citas pendientes de confirmación y alertar al personal administrativo. | Alta |
| RF-08 | Liberar un horario cuando una cita sea cancelada o reprogramada. | Alta |
| RF-09 | Mantener una lista de espera y ofrecer horarios liberados a pacientes compatibles. | Alta |
| RF-10 | Permitir registrar una cita como atendida, cancelada, reprogramada o ausencia sin aviso. | Alta |
| RF-11 | Mostrar indicadores básicos de citas, confirmaciones, cancelaciones, ausencias y horarios recuperados. | Media |
| RF-12 | Restringir las acciones y la información disponible según el tipo de usuario. | Alta |
| RF-13 | Consultar la agenda local de hoy y mañana y guardar operaciones permitidas sin Internet, conservándolas tras reiniciar. Los datos deben haberse recibido o creado antes. | Alta |
| RF-14 | Compartir cambios pendientes al recuperar conexión, sin duplicarlos ni perder intenciones ante conflictos. | Alta |
| RF-15 | Conservar los últimos permisos válidos sin conexión; exigir conexión para cambiarlos y revisar su vigencia al reconectar. | Alta |
| RF-16 | Usar el servicio del Patient Hub como único propietario de sus capacidades y distinguir sus resultados recibidos de una vista local desactualizada. | Alta |

## 9. Reglas del servicio

- **Reservas:** solo el profesional o su asistente autorizado podrán crear una cita. Toda cita deberá asociarse con un paciente, un servicio, un profesional y un horario disponible. El Patient Hub solo gestionará citas existentes.
- **Disponibilidad:** un horario estará disponible cuando forme parte de la agenda habilitada y no esté reservado, bloqueado o afectado por una ausencia del profesional.
- **Confirmaciones:** el sistema solicitará confirmación mediante recordatorios configurables. La falta de respuesta no cancelará automáticamente la cita.
- **Cancelaciones:** el paciente podrá cancelar desde el Patient Hub dentro del plazo definido por la clínica. Después de ese plazo, la solicitud podrá requerir intervención del personal.
- **Reprogramaciones:** una cita solo podrá trasladarse a un horario disponible. El sistema conservará el historial del cambio y liberará el horario anterior.
- **Lista de espera:** solo se ofrecerán horarios compatibles con el servicio solicitado. La respuesta del paciente expresa interés; el personal autorizado solicita la reserva y API verifica la oferta y la disponibilidad al asignar. La respuesta no crea una cita ni garantiza el horario. La prioridad y los plazos siguen pendientes.
- **Ausencias:** una cita se marcará como ausencia cuando haya pasado la hora y el margen de espera definido, y el personal confirme que el paciente no asistió.
- **Permisos sin conexión:** no se modificarán roles, membresías o permisos offline. Los cambios pendientes identificarán la versión de permisos utilizada. Al aceptar, API aplicará los permisos vigentes: si falta permiso, rechazará sin efecto y el escritorio conservará la intención para revisión. Las fechas y versiones sirven como evidencia; no conceden autorización anterior, conforme a D06 del repositorio de API.
- **Privacidad:** el paciente solo podrá consultar sus propias citas. Cada integrante del personal verá únicamente la información necesaria para su función.
- **Mensajes:** los recordatorios no deberán incluir diagnósticos, resultados médicos ni otra información clínica sensible.

Los plazos exactos para recordatorios, cancelaciones, márgenes de espera y ofertas de la lista de espera deberán ser configurables y se definirán durante la validación operativa.

P05 y P06, aprobados por el usuario el 2026-10-23, separan la solicitud del estado de cita y el interés por una oferta de su reserva. Pedir reprogramación conserva estado, horario y confirmación hasta una operación autorizada que los cambie; el personal autoriza asignar una oferta. No se amplían las acciones del Hub. El usuario podrá cambiar estos criterios antes o durante la implementación; el ciclo de solicitudes y el canal, prioridad y plazos de ofertas siguen pendientes.

## 10. Información que gestionará el producto

- Identificación y datos de contacto básicos de los pacientes.
- Profesional, especialidad y servicios disponibles.
- Horarios, bloqueos y disponibilidad.
- Citas y su historial de cambios.
- Confirmaciones, cancelaciones, reprogramaciones, asistencias y ausencias.
- Posiciones y solicitudes de la lista de espera.
- Comunicaciones enviadas y respuestas recibidas.
- Productos y monografías del vademecum global solo durante consultas online autorizadas; no forman parte del estado clínico local del paciente.
- Usuarios internos, funciones y permisos.

**Información que no deberá almacenarse:** información financiera completa, contenido fuera del registro clínico contratado y de la administración de citas, o bytes de adjuntos dentro de snapshot/delta. Los informes, resultados y adjuntos privados contratados sí forman parte del objetivo; sus bytes se descargan por la ruta autorizada.

## 11. Expectativas de calidad

- **Facilidad de uso:** las acciones frecuentes deberán ser claras y requerir pocos pasos tanto para el personal como para el paciente.
- **Confiabilidad:** una cita confirmada o modificada deberá mostrar el mismo estado en la agenda, el Patient Hub y las comunicaciones posteriores.
- **Disponibilidad:** el personal deberá acceder al sistema durante la operación de la consulta y el paciente deberá poder gestionar su cita cuando reciba el recordatorio.
- **Velocidad:** la consulta de agenda y las acciones habituales deberán responder sin interrumpir el trabajo de recepción. El tiempo objetivo deberá definirse antes de las pruebas de aceptación.
- **Seguridad y privacidad:** el acceso deberá estar limitado por funciones; las acciones relevantes deberán quedar registradas y los enlaces para pacientes deberán ser seguros y limitados a sus propias citas.
- **Accesibilidad:** el Patient Hub deberá funcionar correctamente desde teléfonos móviles sin exigir la instalación de una aplicación.
- **Continuidad:** el escritorio no exigirá una conexión a servicios web o a PostgreSQL para operar sobre los datos locales. Ante una interrupción de conexión o del servicio de mensajería, no deberán duplicarse citas ni perderse cambios guardados. Los mensajes pendientes deberán quedar identificados para su reintento o seguimiento manual.

## 12. Integraciones necesarias

| Sistema o servicio | Finalidad | Primera versión |
|---|---|---|
| WhatsApp | Enviar recordatorios, enlaces al Patient Hub y recibir respuestas relacionadas con la cita | Sí |
| Sistema actual de la clínica | Importar o sincronizar agendas y pacientes | No |
| Correo electrónico o SMS | Canal alternativo de notificaciones | No |
| Pagos | Cobrar o registrar pagos asociados con una cita | No |
| Seguros o autorizaciones | Verificar requisitos administrativos | No |

WhatsApp será la única integración externa considerada indispensable en la primera versión. Las demás podrán evaluarse posteriormente.

## 13. Límites y condicionantes

**Reparto de responsabilidades:**

- Nightingale ejecuta la operación administrativa en Rust y conserva datos en SQLite. Sincroniza operaciones mediante Nightingale API; no accede directamente a la base cloud.
- Nightingale Patient Hub tiene su interfaz web en un repositorio propio; Nightingale API posee todos sus accesos, reglas del paciente, solicitudes, contratos HTTP y almacenamiento de servidor. El escritorio consume esas capacidades mediante Nightingale API y conserva solo una vista local derivada, sin un segundo backend o almacén del Hub.
- Nightingale API autoriza y acepta las operaciones compartidas. Sus módulos y workers ejecutan recordatorios, integración con n8n y analítica con los equipos apagados y fuera de las transacciones de sincronización. No conocen cambios que aún solo existen en un dispositivo desconectado.
- Los tres proyectos tendrán repositorios separados. La API remota no sustituye los casos de uso locales ni exige conexión para guardar operaciones locales permitidas. Una operación guardada localmente puede seguir pendiente de aceptación compartida.

**Restricciones conocidas:**

- El producto inicial combinará gestión de citas y el registro clínico contratado, sin sustituir un sistema hospitalario completo.
- Deberá ser utilizable desde teléfonos y equipos con conectividad irregular.
- Los pacientes no deberán instalar una aplicación.
- Los mensajes deberán evitar información clínica sensible.
- La primera versión no dependerá de integraciones con los sistemas actuales de las clínicas.

**Supuestos que deben validarse:**

- WhatsApp es un canal adecuado para la mayoría de los pacientes del segmento inicial.
- Las clínicas y los especialistas aceptarán registrar y mantener sus citas directamente en Nightingale durante la primera versión.
- Los pacientes utilizarán enlaces seguros para responder a recordatorios y gestionar sus citas.
- Una lista de espera puede administrarse con criterios simples de compatibilidad y prioridad.

**Dependencias externas:**

- Disponibilidad y condiciones del servicio oficial de WhatsApp utilizado para las comunicaciones.
- Calidad y actualidad de los números telefónicos registrados por la clínica.
- Definición de las políticas de cancelación, reprogramación y lista de espera de cada servicio.

## 14. Criterios de éxito

Los valores iniciales y las metas numéricas deberán establecerse con datos reales del primer servicio que utilice Nightingale.

| Indicador | Situación inicial | Resultado esperado |
|---|---|---|
| Porcentaje de ausencias sin aviso | Por medir | Reducción respecto a la línea base |
| Porcentaje de citas confirmadas antes de la consulta | Por medir | Aumento respecto a la línea base |
| Horarios cancelados ocupados desde la lista de espera | Por medir | Recuperación medible de horarios |
| Tiempo administrativo dedicado a recordatorios y cambios | Por medir | Reducción respecto al proceso manual |
| Mensajes con respuesta registrada | Por medir | Seguimiento confiable de las respuestas |
| Satisfacción del personal y de los pacientes | Por medir | Mejora comprobable durante el piloto |

## 15. Prioridades de la primera versión

### Es indispensable

- Registro básico de pacientes y consulta de profesionales, servicios y horarios.
- Motor de agenda con creación, confirmación, cancelación y reprogramación de citas.
- Recordatorios mediante WhatsApp y seguimiento de respuestas.
- Patient Hub básico para consultar y gestionar la cita.
- Control de estados, asistencia y ausencias.
- Lista de espera y recuperación de horarios.
- Indicadores operativos básicos.

### Es importante, pero puede esperar

- Seguimiento periódico de pacientes.
- Analíticas avanzadas y comparación histórica.
- Canales alternativos como SMS o correo electrónico.
- Configuración avanzada de múltiples clínicas y sedes.
- Gestión de récipes, después de definir su propósito y sus requisitos.

### No forma parte del producto inicial

- Diagnósticos o recomendaciones médicas automatizadas.
- Inteligencia artificial para predecir ausencias.
- Check-In y filas presenciales.
- Pagos, seguros y autorizaciones.
- Integraciones con sistemas clínicos o administrativos existentes.

## 16. Preguntas pendientes

Las preguntas sobre el segmento inicial, la creación de citas por el paciente y el tipo de acceso al Patient Hub quedan resueltas en §§1, 7.2 y 9, conforme al plan maestro. Quedan pendientes:

1. ¿Cuánto durarán los enlaces del Patient Hub y qué acciones exigirán una verificación adicional?
2. ¿Cuántos recordatorios se enviarán y con cuánta anticipación?
3. ¿Hasta qué momento podrá el paciente cancelar o solicitar un cambio sin seguimiento adicional del personal?
4. ¿Qué criterio determinará el orden de los pacientes en la lista de espera?
5. ¿Cuánto tiempo debe pasar antes de marcar una cita como ausencia?
6. ¿Qué datos mínimos del paciente serán obligatorios?
7. ¿Qué información exacta podrá consultar el médico o especialista?
8. ¿Qué significa “gestión de récipes” dentro de la visión futura del producto?
9. ¿Cómo revisa el personal autorizado una intención rechazada por falta de permiso y cómo se coordina una revocación concurrente con la aceptación? La regla de permisos vigentes al aceptar ya está confirmada por D06.
10. ¿Cómo se concreta el ciclo completo de solicitudes del Hub y su coordinación con los cambios de citas aceptados por Nightingale API, sin perder intenciones ante fallos parciales?

## 17. Resumen ejecutivo

> **Nightingale** será una solución dirigida inicialmente a médicos y especialistas independientes y sus asistentes. Permitirá centralizar las citas, automatizar recordatorios y facilitar que los pacientes gestionen citas existentes mediante un Patient Hub sencillo. Su primera versión incluirá el registro básico y clínico autorizado de pacientes, el motor de agenda, las confirmaciones, cancelaciones y reprogramaciones, las notificaciones por WhatsApp, la lista de espera y los indicadores operativos. Excluirá los diagnósticos automatizados, la prescripción, los pagos, las autorizaciones y las integraciones con sistemas clínicos existentes. El producto será considerado exitoso cuando reduzca las ausencias y el trabajo administrativo, aumente las confirmaciones y permita recuperar de forma medible los horarios cancelados.
