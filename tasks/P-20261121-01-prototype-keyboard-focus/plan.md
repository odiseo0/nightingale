# P-20261121-01-prototype-keyboard-focus · Foco de teclado en el prototipo

- **Status:** In progress
- **Created:** 2026-11-21
- **Updated:** 2026-11-21
- **Task list:** [todo.md](todo.md)

## Objetivo

Aplicar Modern Web Guidance a dos controles compartidos del prototipo principal. El menú estrecho debe mantener el foco mientras está abierto y devolverlo al cerrar. El calendario debe permitir cambiar de mes o año varias veces sin tener que volver al selector con Tab.

## Fuentes

- [Plan Maestro de Diseño, §27 y §30](../../docs/design-master-plan.md#27-accesibilidad-e-interacción-inclusiva) para la interacción con teclado, el retorno del foco y la verificación.
- [Menú y gestión de foco en el prototipo](../../design-prototype/app.js#L951), [selector de fecha](../../design-prototype/app.js#L826) y [muestra de verificación previa](../P-20261118-02-clinical-stage-3-prototype/evidence/C08/verification.md#tamaños-zoom-y-accesibilidad).
- [Modern Web Guidance sobre paneles de navegación](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/navigation-drawer), [guía de diálogos](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/dialog) y [ejemplo de selector de fecha de W3C](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/examples/datepicker-dialog/).

## Revisión del 2026-11-21

Edge 158 en Windows, sin ventana ni capturas, a 560 × 700 píxeles CSS.

- **Menú.** Al abrir, el foco llega a «Cerrar navegación», pero «Ir al contenido» acepta foco mientras el menú está abierto. Ctrl+K abre la búsqueda sobre el menú. La primera pulsación de Escape cierra el menú y deja la búsqueda abierta.
- **Calendario.** En Nueva cita, al cambiar el mes, el foco salta al primer día del mes. El botón «Cancelar» devuelve el foco al control que abrió el calendario.
- **Tablas.** La tabla de Series tiene título, encabezados y un contenedor con nombre que admite foco. En Agenda y Pacientes, las tablas de la muestra caben en el contenedor de 513 px. Esta muestra no permite concluir cómo funcionan con todos los tamaños y datos. [Guía de tablas adaptables](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-atoms/responsive-table)
- **Regresión.** Pasan las 102 pruebas de `node --test tests/ui/*.test.mjs`.

## Arquitectura

- El código compartido del [prototipo principal](../../design-prototype/index.html) controla ambos recorridos. Su interfaz pública es el HTML que abre el navegador. El menú, la fecha elegida y el borrador se manejan en memoria con los datos ficticios del prototipo. Recargar restablece el ejemplo.
- Ambos recorridos funcionan con archivos locales. Los casos de uso Rust, SQLite, el contrato HTTPS y las dependencias de nube quedan fuera de este cambio de interacción. Referencias de arquitectura en el [Plan Maestro](../../docs/master-plan.md#44-regla-de-operación-offline) y la [decisión de los tres proyectos](../../docs/decisions/transactional-sync-three-projects.md).
- Conservar el panel lateral en ancho amplio. En ancho estrecho, aplicar la modalidad a todo el contenido exterior y coordinar Escape con los atajos. Conservar el diálogo nativo de búsqueda.
- Conservar la entrada de fecha nativa, la selección mediante el calendario y la confirmación explícita con «Usar fecha». Al actualizar mes o año, conservar el foco en el control que inició el cambio. Cuando el cambio se origine en la cuadrícula, mantener la navegación dentro de los días.

## Tareas

El usuario aprobó la implementación el 2026-11-21.

- [x] T01 · Mantener el foco dentro del menú estrecho.
- [x] T02 · Conservar el foco al recorrer meses y años.

### C01 · Revisión de los dos recorridos

- [x] Repetir ambos recorridos, las comprobaciones de sintaxis y la suite de interfaz.
- [x] Registrar navegador, ancho, resultado y cualquier comprobación pendiente. Probar la fecha en Nueva cita y en el diálogo «Añadir bloqueo».
- [ ] Obtener la revisión del usuario.

## Verificación de la implementación

Edge 158 en Windows, mediante automatización de teclado sin ventana, grabación ni capturas.

- **T01, Agenda a 560 × 700.** Tab y Shift+Tab mantuvieron el foco dentro del menú. «Ir al contenido» quedó inactivo. Ctrl+K abrió la búsqueda con el menú cerrado. Escape, el botón de cierre y la selección de la ruta actual devolvieron el foco al botón del menú. Al elegir Pacientes, el foco llegó al título. Al ensanchar a 800 × 700, el foco pasó al enlace activo de navegación. Volver a 560 permitió abrir el menú de nuevo. Al salir de una cita con cambios, el aviso quedó como única superficie activa y conservó el borrador al seguir editando.
- **T02, Nueva cita a 560 × 700 y «Añadir bloqueo» a 800 × 700.** Alt+Flecha abajo, Flecha abajo y Enter cambiaron mes y año dos veces seguidas en los selectores nativos. Los botones de mes conservaron el foco. Las flechas y Re Pág cruzaron el límite del mes en la cuadrícula. Con un intervalo de prueba que dejaba el mes siguiente sin días válidos, el foco pasó a «Mes» y Tab llegó a «Año». Escape y «Cancelar» conservaron el valor. «Usar fecha» aplicó el día elegido y devolvió el foco al disparador en ambos recorridos. En «Añadir bloqueo», Escape cerró el calendario y conservó el diálogo.
- **Regresión.** Pasaron `node --check design-prototype/app.js`, las 102 pruebas de `node --test tests/ui/*.test.mjs` y `git diff --check`.
- **Pendiente.** Revisión C01 del usuario y comprobación con lector de pantalla. La automatización de esta entrega usó Edge en Windows.

## Orden, riesgos y límites

Ejecutar T01 y luego T02. Ambas tareas usan `app.js`. El riesgo principal es que Escape cierre una superficie distinta de la activa o que una actualización de la cuadrícula pierda el foco o confirme una fecha antes de tiempo. Las comprobaciones de navegador deben incluir teclado, cierre, retorno de foco y valor del campo. La revisión inicial cubrió Edge y queda pendiente la comprobación con lector de pantalla.
