# Tareas · P-20261121-01-prototype-keyboard-focus

- **Plan:** [plan.md](plan.md)
- **Updated:** 2026-11-21

## T01 · Mantener el foco dentro del menú estrecho

**Status:** Done

**Descripción.** Mantener el foco dentro del menú mientras esté abierto, bloquear el contenido exterior y evitar que el atajo de búsqueda abra otra superficie sobre el menú.

**Criterios de aceptación**

- [x] En ancho estrecho, el menú recibe el foco al abrir. Tab y Shift+Tab recorren sus controles sin llegar al enlace «Ir al contenido» ni al espacio de trabajo.
- [x] Con el menú abierto, Ctrl+K no apila la búsqueda. Una pulsación de Escape cierra el menú y devuelve el foco al botón de apertura. Con el menú cerrado, Ctrl+K abre la búsqueda.
- [x] Cerrar con el botón, elegir una ruta o ensanchar la ventana deja la navegación y el contenido utilizables.

**Verificación**

- [x] Sintaxis con `node --check design-prototype/app.js` y regresión con `node --test tests/ui/*.test.mjs` (102 pruebas).
- [x] Abrir Agenda a 560 × 700 y recorrer el menú usando solo teclado. Ensanchar la ventana con el menú abierto, comprobar el foco y volver al ancho estrecho.

- **Dependencias.** Ninguna.
- **Archivos previstos.** `design-prototype/app.js`, `design-prototype/index.html` si hace falta ajustar el límite del contenido inactivo.
- **Tamaño.** S.

## T02 · Conservar el foco al recorrer meses y años

**Status:** Done

**Descripción.** Conservar el control activo cuando se vuelve a dibujar el calendario por un cambio de mes o año.

**Criterios de aceptación**

- [x] Al cambiar mes o año con sus selectores o con los botones de mes, el foco queda en el mismo control y permite repetir el cambio.
- [x] Desde la cuadrícula, las flechas y las teclas de cambio de mes siguen navegando entre días. Se puede salir de la cuadrícula con Tab aunque el mes no tenga días válidos.
- [x] «Usar fecha» aplica el día elegido y devuelve el foco al disparador. Escape y «Cancelar» conservan el valor del campo y devuelven el foco al disparador.

**Verificación**

- [x] Sintaxis con `node --check design-prototype/app.js` y regresión con `node --test tests/ui/*.test.mjs` (102 pruebas).
- [x] Probar Nueva cita y el diálogo «Añadir bloqueo» con teclado. Cambiar mes y año de forma consecutiva, cruzar un límite de mes desde la cuadrícula y comprobar aplicación y cancelación.

- **Dependencias.** Ejecutar después de T01 para verificar los cambios sobre el mismo archivo.
- **Archivo previsto.** `design-prototype/app.js`.
- **Tamaño.** S.

## C01 · Revisión de los dos recorridos

- [x] Pasan la revisión de teclado y las pruebas de interfaz.
- [x] Se registran las comprobaciones de navegador y los límites de la evidencia.
- [ ] El usuario revisa los dos recorridos.
