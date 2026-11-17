# Ampliación clínica del prototipo: evidencia

Fecha: 2026-11-17. Plan: [P-20261117-02](../plan.md). Solo datos ficticios en memoria; no se prueba el producto Rust/Tauri ni Nightingale API.

## Comprobaciones técnicas

- `node --check design-prototype/app.js`: correcto.
- `node --check design-prototype/clinical.js`: correcto.
- `node --test tests/ui/*.test.mjs`: **48 correctas**, 0 fallos, 0 omitidas. Incluye 32 pruebas clínicas y 16 regresiones anteriores.
- El despachador construye las **83 rutas distintas** del catálogo en una VM con objetos DOM mínimos. Es una prueba de generación y rutas; no acredita layout ni eventos nativos del navegador.
- Las pruebas clínicas ejecutan guardado, corrección, anulación y eventos de envío/recuperación con controles simulados. No se presentan como automatización completa de navegador.
- `git diff --check` del alcance: correcto. [Manifiesto y SHA-256 de los archivos](../../../../design-prototype/verification-2026-11-17.json).

## Trazabilidad

| Tarea | Implementación y comprobación |
|---|---|
| T01 | Ficha, pestañas, navegación interna, acceso desde cita y catálogo. Pruebas de identidad y de las 83 rutas. |
| T02 | Perfil único, condiciones/alergias, revisión explícita, fechas parciales y anulación terminal. Pruebas de precisión, versiones, vacío y privacidad. |
| T03 | Atención independiente de cita, nota independiente/vinculada y última visita conocida desde atención válida. Pruebas de independencia y relación por paciente. |
| T04 | Personal/familiar/otro; familiar exige persona relacionada, sin crear condiciones. Pruebas de validación y conservación. |
| T05 | Cinco tipos, resumen, tabla de serie, corrección de la misma toma y presión parcial sin inventar cero. Pruebas de límites y componentes. |
| T06 | Registro administrado/declarado/desconocido; administración aquí exige atención válida del mismo paciente. Pruebas de fecha y relación. |
| T07 | Historial filtrado antes de contar; detalle revalida permiso; versiones y cambios de nacimiento separados de la vista local. Pruebas de historias offline. |
| T08 | Ocho permisos, dueño online y asistente por sección; acceso retirado no hereda permisos. Matriz de lectura/escritura y accesos directos. |
| T09 | Estados de cobertura/error/acceso/resultado desconocido/conflicto; intención única y propuesta conservada; protección de edición. Pruebas de eventos y visita manual de nota. |
| T10 | Catálogo y README actualizados; comprobaciones finales y manifiesto de archivos. Revisión visual parcial con límites expresos. |

## Revisión observada en Brave

El usuario abrió el archivo `design-prototype/index.html` y señaló la ventana de Brave. Desde esa ventana se observaron:

1. Agenda, directorio y ficha administrativa; entrada a Registro clínico.
2. Resumen clínico en ventana estrecha y amplia: identidad, condiciones, alergias, última visita y mediciones.
3. Lista y formulario de condiciones, con estado, verificación, fechas parciales y fuente.
4. Lista y editor de notas. Se escribió una nota ficticia, se intentó cancelar, se observó la confirmación y se eligió Seguir editando: el texto se conservó. Guardar volvió a la lista, que pasó de una a dos notas y mostró confirmación de guardado.
5. Mediciones, unidades y fechas; apertura de la serie tabular de peso con orden por fecha de toma.
6. Historial, referencias por sección y fechas con año, mes o día según el ejemplo.
7. Configuración y pantalla de los ocho permisos de Lucía Torres.

Las capturas de esta visita se muestran en las salidas de la herramienta del chat; no se ha guardado una nueva hoja de vistas ni se ha sustituido evidencia histórica.

Se detectaron y corrigieron dos detalles: pestaña activa sin marca suficiente y nombre de condición junto a la fecha en la misma línea. En la visita final se comprobaron ambas correcciones en Brave: Registro clínico aparece en azul con subrayado y la condición muestra la fecha y la fuente debajo del nombre. Los fallos de localhost previos no acreditan que el prototipo falle al abrir el archivo, que sí se recorrió en Brave.

## Fuentes de controles y UX

- HTML/CSS/JavaScript nativos; Node **24.18.0** para las pruebas. Sin dependencias nuevas.
- [dialog y foco modal](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog): reutilización del modal existente para confirmar salidas y anulaciones.
- [datetime-local](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/datetime-local): fecha/hora local; la interfaz indica Caracas.
- [aria-current](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-current): pestaña y sección activas.
- Jakob: conservar shell, tablas, formularios y controles conocidos. Proximidad: separar nombre, metadatos y acciones. Carga cognitiva: identidad del paciente y navegación de secciones visibles durante la edición.

## Límites y aceptación

- No autenticación, autorización real, API, SQLite, reinicio persistente, sincronización ni entrega de mensajes.
- No recetas, laboratorio, archivos, odontograma, plantillas, IMC, percentiles ni alertas clínicas.
- No acreditación de accesibilidad completa. Teclado completo, lector de pantalla, texto al 200 %, tamaños exactos 800×600/1024×768 y otras plataformas: **no comprobados en esta ampliación**.
- Revisión visual de todas las variantes de las ocho secciones: **no completada**. Las visitas enumeradas arriba y las pruebas técnicas tienen alcances distintos.
- La revisión del usuario de los bloques y la aceptación visual final permanecen pendientes; no se heredan de la petición de implementar.
- No se cerraron C08/C09 del plan anterior ni H01–H07 por esta ampliación.
